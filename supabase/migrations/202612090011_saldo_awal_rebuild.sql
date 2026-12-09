-- F-02 (audit migrasi): saldo impor dibangun ulang server, bukan disalin.
-- Sebelumnya impor_baris menyalin saldo_cache dari backup, jadi cache bisa
-- cocok dengan backup walau transaksi penyusunnya tidak cocok. Kini akun
-- punya saldo_awal eksplisit dan saldo_cache selalu dapat dibangun ulang:
--   saldo_cache = saldo_awal + delta transaksi aktif
-- (pemasukan +, pengeluaran -, pindah -asal/+tujuan; pembayaran utang
-- sudah terwakili transaksi pasangannya). Koreksi saldo menggeser
-- saldo_awal sebesar deltanya agar rebuild tidak membatalkan koreksi.

alter table public.akun add column if not exists saldo_awal bigint not null default 0;

-- Backfill baris lama: saldo_awal turunan dari cache saat ini dikurangi
-- delta transaksi, supaya rebuild pertama tidak mengubah saldo siapa pun.
update public.akun a set saldo_awal = a.saldo_cache - coalesce(d.delta, 0)
from (
  select a2.id, (
    select coalesce(sum(case
      when t.jenis = 'pindah' and t.dari_id = a2.id then -t.jumlah
      when t.jenis = 'pindah' and t.ke_id = a2.id then t.jumlah
      when t.akun_id = a2.id then public._delta_transaksi(t.jenis, t.jumlah)
      else 0 end), 0)
    from public.transaksi t
    where t.user_id = a2.user_id and t.deleted_at is null
      and (t.akun_id = a2.id or t.dari_id = a2.id or t.ke_id = a2.id)
  ) as delta
  from public.akun a2
) d
where d.id = a.id;

-- Akun baru lewat op umum hanya mengirim saldo_cache (saldo pembuka);
-- catat nilai yang sama sebagai saldo_awal di server.
create or replace function public._saldo_awal_dari_cache()
returns trigger language plpgsql as $$
begin
  if new.saldo_awal = 0 and new.saldo_cache <> 0 then
    new.saldo_awal := new.saldo_cache;
  end if;
  return new;
end $$;
drop trigger if exists akun_saldo_awal on public.akun;
create trigger akun_saldo_awal before insert on public.akun
  for each row execute function public._saldo_awal_dari_cache();
revoke all on function public._saldo_awal_dari_cache() from public, anon;

-- Rebuild semua akun pemanggil; kembalikan hasil per akun untuk
-- diverifikasi klien terhadap saldo backup (selisih memblokir selesai).
create or replace function public.rebuild_saldo_cache()
returns table (akun_id uuid, nama text, saldo_cache bigint)
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'PERLU_LOGIN'; end if;
  return query
  update public.akun a set
    saldo_cache = a.saldo_awal + coalesce(d.delta, 0),
    version = a.version + 1, updated_at = now()
  from (
    select a2.id, (
      select coalesce(sum(case
        when t.jenis = 'pindah' and t.dari_id = a2.id then -t.jumlah
        when t.jenis = 'pindah' and t.ke_id = a2.id then t.jumlah
        when t.akun_id = a2.id then public._delta_transaksi(t.jenis, t.jumlah)
        else 0 end), 0)
      from public.transaksi t
      where t.user_id = a2.user_id and t.deleted_at is null
        and (t.akun_id = a2.id or t.dari_id = a2.id or t.ke_id = a2.id)
    ) as delta
    from public.akun a2 where a2.user_id = v_uid
  ) d
  where d.id = a.id and a.user_id = v_uid and a.deleted_at is null
  returning a.id, a.nama, a.saldo_cache;
end $$;
revoke all on function public.rebuild_saldo_cache() from public, anon;
grant execute on function public.rebuild_saldo_cache() to authenticated;

-- Rekonsiliasi kini terhadap saldo_awal + delta: selisih bukan nol
-- berarti cache drift dari transaksi (bukan lagi saldo awal historis).
drop function if exists public.rekonsiliasi_saldo();
create function public.rekonsiliasi_saldo()
returns table (akun_id uuid, nama text, saldo_cache bigint,
               saldo_awal bigint, delta_transaksi bigint, selisih bigint)
language sql stable security definer set search_path = public as $$
  select a.id, a.nama, a.saldo_cache, a.saldo_awal, coalesce(d.delta, 0),
         a.saldo_cache - a.saldo_awal - coalesce(d.delta, 0)
  from public.akun a
  left join (
    select akun, sum(delta) as delta from (
      select akun_id as akun, sum(public._delta_transaksi(jenis, jumlah)) as delta
      from public.transaksi
      where user_id = auth.uid() and deleted_at is null and akun_id is not null
      group by akun_id
      union all
      select dari_id, -sum(jumlah) from public.transaksi
      where user_id = auth.uid() and deleted_at is null and jenis = 'pindah'
      group by dari_id
      union all
      select ke_id, sum(jumlah) from public.transaksi
      where user_id = auth.uid() and deleted_at is null and jenis = 'pindah'
      group by ke_id
    ) s group by akun
  ) d on d.akun = a.id
  where a.user_id = auth.uid() and a.deleted_at is null
$$;
revoke all on function public.rekonsiliasi_saldo() from public, anon;
grant execute on function public.rekonsiliasi_saldo() to authenticated;

-- koreksi_saldo (0007) + geser saldo_awal sebesar delta koreksi.
create or replace function public.koreksi_saldo(
  p_op_id uuid, p_akun_id uuid, p_saldo_baru bigint,
  p_nama text default null, p_tipe text default null,
  p_base_version int default null, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_delta bigint;
  v_akun public.akun%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'koreksi_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_akun from akun
    where id = p_akun_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif p_base_version is not null and v_akun.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_akun.version);
  else
    v_delta := p_saldo_baru - v_akun.saldo_cache;
    update akun set saldo_cache = p_saldo_baru,
      saldo_awal = saldo_awal + v_delta,
      nama = coalesce(nullif(p_nama,''), nama),
      tipe = coalesce(nullif(p_tipe,''), tipe),
      version = version + 1, updated_at = now()
      where id = p_akun_id;
    if v_delta <> 0 then
      insert into mutasi_log (id, user_id, akun_id, aksi, delta)
        values (p_op_id, v_uid, p_akun_id, 'koreksi saldo', v_delta)
        on conflict (id) do nothing;
    end if;
    v_hasil := jsonb_build_object('status','ok','version',v_akun.version + 1,
      'delta', v_delta);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) from public, anon;
grant execute on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) to authenticated;

-- impor_baris (0010): cabang akun menerima saldo_awal dan MENGABAIKAN
-- saldo_cache payload; cache mulai dari saldo_awal lalu rebuild sesudah
-- transaksi masuk. Cabang lain sama persis dengan 0010.
create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  if v_uid is null then raise exception 'PERLU_LOGIN'; end if;
  if p_baris is null or jsonb_typeof(p_baris) <> 'array' then
    raise exception 'p_baris harus array JSON';
  end if;
  if jsonb_array_length(p_baris) > 10000 then
    raise exception 'p_baris melebihi 10000 baris per panggilan';
  end if;

  if p_tabel = 'akun' then
    insert into public.akun (id, user_id, nama, tipe, saldo_awal, saldo_cache, deleted_at)
    select id, v_uid, nama, coalesce(tipe, 'Lainnya'),
      coalesce(saldo_awal, 0), coalesce(saldo_awal, 0), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, tipe text, saldo_awal bigint, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'kategori' then
    insert into public.kategori (id, user_id, nama, jenis, deleted_at)
    select id, v_uid, nama, jenis, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'utang' then
    insert into public.utang (id, user_id, nama_pihak, arah, tipe, total,
      sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, status, deleted_at)
    select id, v_uid, nama_pihak, coalesce(arah, 'utang'), coalesce(tipe, 'Utang'),
      total, sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo,
      coalesce(status, 'Belum Lunas'), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama_pihak text, arah text, tipe text, total bigint,
      sisa_cache bigint, cicilan_per_bulan bigint, tgl_jatuh_tempo date,
      status text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'transaksi' then
    insert into public.transaksi (id, user_id, jenis, jumlah, akun_id, dari_id,
      ke_id, kategori_id, utang_id, pembayaran_utang_id, tanggal, jam,
      catatan, ref_struk, deleted_at)
    select id, v_uid, jenis, jumlah, akun_id, dari_id, ke_id, kategori_id,
      utang_id, pembayaran_utang_id, tanggal, coalesce(jam, '00:00'::time),
      coalesce(catatan, ''), nullif(left(trim(coalesce(ref_struk, '')), 40), ''),
      deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, jenis text, jumlah bigint, akun_id uuid, dari_id uuid,
      ke_id uuid, kategori_id uuid, utang_id uuid, pembayaran_utang_id uuid,
      tanggal date, jam time, catatan text, ref_struk text,
      deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'budget' then
    insert into public.budget (id, user_id, kategori_id, bulan, batas, deleted_at)
    select id, v_uid, kategori_id, bulan, batas, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, kategori_id uuid, bulan text, batas bigint,
      deleted_at timestamptz)
    on conflict do nothing;
  else
    raise exception 'tabel impor tidak dikenal: %', p_tabel;
  end if;

  get diagnostics v_n = row_count;
  return jsonb_build_object('status', 'ok', 'dimasukkan', v_n);
end $$;
revoke all on function public.impor_baris(text, jsonb) from public, anon;
grant execute on function public.impor_baris(text, jsonb) to authenticated;
