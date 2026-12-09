-- Pengerasan hasil perbandingan draf Fase 1 agent lain dengan skema MyDuit
-- yang sudah live. Nama tabel/kolom TIDAK diganti: akun, arah+tipe utang,
-- dari_id/ke_id, budget.bulan/batas, dan potongan adalah kontrak impor/UI.
-- Migrasi ini lokal/draf: jangan apply ke proyek nyata sebelum tes + izin Boss.

alter table public.sync_ops add column if not exists tipe text;

-- Bulan budget harus bulan kalender nyata, bukan 00/13.
alter table public.budget drop constraint if exists budget_bulan_check;
alter table public.budget add constraint budget_bulan_valid
  check (bulan ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

-- Indeks kursor pull dan FK/join yang belum ada.
create index if not exists akun_user_updated_idx on public.akun (user_id, updated_at, id);
create index if not exists kategori_user_updated_idx on public.kategori (user_id, updated_at, id);
create index if not exists utang_user_updated_idx on public.utang (user_id, updated_at, id);
create index if not exists transaksi_user_updated_idx on public.transaksi (user_id, updated_at, id);
create index if not exists pembayaran_user_updated_idx on public.pembayaran_utang (user_id, updated_at, id);
create index if not exists budget_user_updated_idx on public.budget (user_id, updated_at, id);
create index if not exists transaksi_akun_idx on public.transaksi (akun_id) where akun_id is not null;
create index if not exists transaksi_dari_idx on public.transaksi (dari_id) where dari_id is not null;
create index if not exists transaksi_ke_idx on public.transaksi (ke_id) where ke_id is not null;
create index if not exists transaksi_kategori_idx on public.transaksi (kategori_id) where kategori_id is not null;
create index if not exists transaksi_utang_idx on public.transaksi (utang_id) where utang_id is not null;
create index if not exists pembayaran_transaksi_idx on public.pembayaran_utang (transaksi_id) where transaksi_id is not null;
create index if not exists budget_kategori_idx on public.budget (kategori_id);

-- FK biasa hanya membuktikan baris tujuan ADA. Karena FK melewati RLS,
-- klien bisa menautkan barisnya ke akun/kategori/utang pengguna lain.
-- FK komposit (id,user_id) menutup celah itu di level database.
create unique index if not exists akun_id_user_uidx on public.akun (id, user_id);
create unique index if not exists kategori_id_user_uidx on public.kategori (id, user_id);
create unique index if not exists utang_id_user_uidx on public.utang (id, user_id);
create unique index if not exists transaksi_id_user_uidx on public.transaksi (id, user_id);
create unique index if not exists pembayaran_id_user_uidx on public.pembayaran_utang (id, user_id);

do $$
declare r record;
begin
  for r in
    select conname, conrelid::regclass as tabel
    from pg_constraint
    where contype = 'f'
      and conrelid in ('public.transaksi'::regclass, 'public.pembayaran_utang'::regclass, 'public.budget'::regclass)
  loop
    execute format('alter table %s drop constraint %I', r.tabel, r.conname);
  end loop;
end $$;

alter table public.transaksi
  add constraint transaksi_akun_user_fk foreign key (akun_id, user_id) references public.akun (id, user_id),
  add constraint transaksi_dari_user_fk foreign key (dari_id, user_id) references public.akun (id, user_id),
  add constraint transaksi_ke_user_fk foreign key (ke_id, user_id) references public.akun (id, user_id),
  add constraint transaksi_kategori_user_fk foreign key (kategori_id, user_id) references public.kategori (id, user_id),
  add constraint transaksi_utang_user_fk foreign key (utang_id, user_id) references public.utang (id, user_id),
  add constraint transaksi_pembayaran_user_fk foreign key (pembayaran_utang_id, user_id)
    references public.pembayaran_utang (id, user_id) deferrable initially deferred;

alter table public.pembayaran_utang
  add constraint pembayaran_utang_user_fk foreign key (utang_id, user_id) references public.utang (id, user_id),
  add constraint pembayaran_transaksi_user_fk foreign key (transaksi_id, user_id)
    references public.transaksi (id, user_id) deferrable initially deferred,
  add constraint pembayaran_akun_user_fk foreign key (akun_id, user_id) references public.akun (id, user_id);

alter table public.budget
  add constraint budget_kategori_user_fk foreign key (kategori_id, user_id) references public.kategori (id, user_id);

-- Ledger hanya ditulis RPC security definer. Klien cukup membaca hasil opnya.
drop policy if exists sync_ops_insert on public.sync_ops;
drop policy if exists sync_ops_update on public.sync_ops;
drop policy if exists sync_ops_delete on public.sync_ops;
revoke insert, update, delete on public.sync_ops from authenticated;
revoke all on public.profil, public.akun, public.kategori, public.utang,
  public.transaksi, public.pembayaran_utang, public.budget, public.sync_ops from anon;

create or replace function public._delta_transaksi(p_jenis text, p_jumlah bigint)
returns bigint language sql immutable as $$
  select case when p_jenis = 'pemasukan' then p_jumlah else -p_jumlah end
$$;

-- Op transaksi: ledger dicatat DULU (bukan cek-lalu-eksekusi) agar op sama
-- yang datang bersamaan tidak dieksekusi dua kali. Saldo cache dijaga pada
-- tambah/edit/hapus; pindah saldo wajib lewat RPC khusus.
create or replace function public.terapkan_op_transaksi(
  p_op_id uuid, p_id uuid, p_base_version int, p_data jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_old public.transaksi%rowtype;
  v_jenis text := p_data->>'jenis';
  v_jumlah bigint := (p_data->>'jumlah')::bigint;
  v_akun uuid := nullif(p_data->>'akun_id','')::uuid;
  v_kategori uuid := nullif(p_data->>'kategori_id','')::uuid;
  v_deleted boolean := coalesce((p_data->>'deleted')::boolean, false);
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op_transaksi')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;

  if v_jenis not in ('pemasukan','pengeluaran') or v_jumlah is null or v_jumlah <= 0 or v_akun is null then
    v_hasil := '{"status":"tidak_valid"}'::jsonb;
  elsif not exists (select 1 from akun where id = v_akun and user_id = v_uid and deleted_at is null)
     or (v_kategori is not null and not exists (
       select 1 from kategori where id = v_kategori and user_id = v_uid and deleted_at is null)) then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif p_base_version = 0 then
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), case when v_deleted then now() end)
      on conflict (id) do nothing;
    get diagnostics v_baris = row_count;
    if v_baris = 1 then
      if not v_deleted then
        update akun set saldo_cache = saldo_cache + public._delta_transaksi(v_jenis, v_jumlah),
          version = version + 1, updated_at = now() where id = v_akun and user_id = v_uid;
      end if;
      v_hasil := '{"status":"ok","version":1}'::jsonb;
    else
      v_hasil := '{"status":"konflik"}'::jsonb;
    end if;
  else
    select * into v_old from transaksi
      where id = p_id and user_id = v_uid and version = p_base_version for update;
    if not found then
      v_hasil := '{"status":"konflik"}'::jsonb;
    else
      -- Kunci akun lama+baru urutan tetap untuk mencegah deadlock.
      perform 1 from akun where id in (v_old.akun_id, v_akun) and user_id = v_uid order by id for update;
      if v_old.deleted_at is null and v_old.akun_id is not null then
        update akun set saldo_cache = saldo_cache - public._delta_transaksi(v_old.jenis, v_old.jumlah),
          version = version + 1, updated_at = now() where id = v_old.akun_id and user_id = v_uid;
      end if;
      update transaksi set jenis = v_jenis, jumlah = v_jumlah, akun_id = v_akun,
        kategori_id = v_kategori, tanggal = (p_data->>'tanggal')::date,
        jam = coalesce(nullif(p_data->>'jam','')::time, jam),
        catatan = coalesce(p_data->>'catatan', catatan),
        deleted_at = case when v_deleted then now() else null end,
        version = version + 1, updated_at = now()
        where id = p_id;
      if not v_deleted then
        update akun set saldo_cache = saldo_cache + public._delta_transaksi(v_jenis, v_jumlah),
          version = version + 1, updated_at = now() where id = v_akun and user_id = v_uid;
      end if;
      v_hasil := jsonb_build_object('status','ok','version',p_base_version+1);
    end if;
  end if;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

-- Bayar utang: tambah base_version opsional tanpa memutus adapter lama.
-- ID transaksi yang sudah ada = konflik, cache TIDAK disentuh.
drop function if exists public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date);
create function public.bayar_utang(
  p_pembayaran_id uuid, p_transaksi_id uuid, p_utang_id uuid,
  p_akun_id uuid, p_kategori_id uuid,
  p_jumlah bigint, p_kredit bigint, p_tanggal date,
  p_base_version int default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_utang public.utang%rowtype;
  v_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_jumlah <= 0 or p_kredit < p_jumlah then raise exception 'nominal tidak valid'; end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id and user_id = v_uid) then
    return jsonb_build_object('status','duplikat');
  end if;
  if exists (select 1 from transaksi where id = p_transaksi_id) then
    return jsonb_build_object('status','konflik');
  end if;
  select * into v_utang from utang
    where id = p_utang_id and user_id = v_uid and deleted_at is null for update;
  if not found then raise exception 'utang tidak ditemukan'; end if;
  if p_base_version is not null and v_utang.version <> p_base_version then
    return jsonb_build_object('status','konflik','version_server',v_utang.version);
  end if;
  if p_kredit > v_utang.sisa_cache then raise exception 'kredit melebihi sisa'; end if;
  perform 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null for update;
  if not found then raise exception 'akun tidak ditemukan'; end if;
  if p_kategori_id is not null and not exists (
    select 1 from kategori where id = p_kategori_id and user_id = v_uid and deleted_at is null) then
    raise exception 'kategori tidak ditemukan';
  end if;
  v_sisa := v_utang.sisa_cache - p_kredit;
  insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,utang_id,pembayaran_utang_id,tanggal,catatan)
    values (p_transaksi_id, v_uid,
      case when v_utang.arah='piutang' then 'pemasukan' else 'pengeluaran' end,
      p_jumlah, p_akun_id, p_kategori_id, p_utang_id, p_pembayaran_id, p_tanggal,
      case when v_utang.arah='piutang' then 'Terima piutang ' else 'Bayar utang ' end || v_utang.nama_pihak);
  insert into pembayaran_utang (id,user_id,utang_id,transaksi_id,akun_id,jumlah,kredit,potongan,tanggal)
    values (p_pembayaran_id, v_uid, p_utang_id, p_transaksi_id, p_akun_id,
      p_jumlah, p_kredit, p_kredit - p_jumlah, p_tanggal);
  update utang set sisa_cache = v_sisa, version = version + 1, updated_at = now(),
    status = case when v_sisa = 0 then 'Lunas' else status end
    where id = p_utang_id;
  update akun set saldo_cache = saldo_cache + case when v_utang.arah='piutang' then p_jumlah else -p_jumlah end,
    version = version + 1, updated_at = now() where id = p_akun_id and user_id = v_uid;
  return jsonb_build_object('status','ok','sisa',v_sisa);
end $$;

create or replace function public.pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_dari_id uuid, p_ke_id uuid,
  p_jumlah bigint, p_tanggal date, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_jumlah <= 0 or p_dari_id = p_ke_id then raise exception 'pindah saldo tidak valid'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return case when v_hasil->>'status' = 'ok'
      then v_hasil || '{"status":"duplikat"}'::jsonb else coalesce(v_hasil,'{"status":"duplikat"}'::jsonb) end;
  end if;
  perform 1 from akun where id in (p_dari_id, p_ke_id)
    and user_id = v_uid and deleted_at is null order by id for update;
  get diagnostics v_baris = row_count;
  if v_baris <> 2 then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif exists (select 1 from transaksi where id = p_transaksi_id) then
    v_hasil := '{"status":"konflik"}'::jsonb;
  else
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,dari_id,ke_id,tanggal,catatan)
      values (p_transaksi_id, v_uid, 'pindah', p_jumlah, null, p_dari_id, p_ke_id, p_tanggal, '');
    update akun set saldo_cache = saldo_cache - p_jumlah, version = version + 1, updated_at = now()
      where id = p_dari_id and user_id = v_uid;
    update akun set saldo_cache = saldo_cache + p_jumlah, version = version + 1, updated_at = now()
      where id = p_ke_id and user_id = v_uid;
    v_hasil := jsonb_build_object('status','ok','transaksi_id',p_transaksi_id);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

-- Rebuild sisa aman: semua utang pemanggil, termasuk tanpa pembayaran.
create or replace function public.rebuild_sisa_utang()
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  update utang u set
    sisa_cache = greatest(0, u.total - coalesce(p.kredit,0)),
    status = case when u.total - coalesce(p.kredit,0) <= 0 then 'Lunas' else 'Belum Lunas' end,
    version = u.version + 1, updated_at = now()
  from (
    select u2.id, sum(p2.kredit) filter (where p2.deleted_at is null) as kredit
    from utang u2 left join pembayaran_utang p2
      on p2.utang_id = u2.id and p2.user_id = u2.user_id
    where u2.user_id = v_uid
    group by u2.id
  ) p
  where u.id = p.id and u.user_id = v_uid and u.deleted_at is null;
end $$;

-- Saldo TIDAK di-rebuild otomatis: saldo awal historis Boss belum tentu
-- tercatat sebagai transaksi. Fungsi ini hanya melaporkan delta transaksi
-- vs cache agar selisih bisa ditinjau per akun sebelum cutover.
create or replace function public.rekonsiliasi_saldo()
returns table (akun_id uuid, nama text, saldo_cache bigint, delta_transaksi bigint, selisih bigint)
language sql stable security definer set search_path = public as $$
  select a.id, a.nama, a.saldo_cache, coalesce(d.delta,0), a.saldo_cache - coalesce(d.delta,0)
  from akun a
  left join (
    select akun, sum(delta) as delta from (
      select akun_id as akun, sum(public._delta_transaksi(jenis,jumlah)) as delta
      from transaksi where user_id = auth.uid() and deleted_at is null and akun_id is not null
      group by akun_id
      union all
      select dari_id, -sum(jumlah) from transaksi
      where user_id = auth.uid() and deleted_at is null and jenis='pindah' group by dari_id
      union all
      select ke_id, sum(jumlah) from transaksi
      where user_id = auth.uid() and deleted_at is null and jenis='pindah' group by ke_id
    ) s group by akun
  ) d on d.akun = a.id
  where a.user_id = auth.uid() and a.deleted_at is null
$$;

revoke all on function public._delta_transaksi(text,bigint) from public, anon;
revoke all on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) from public, anon;
revoke all on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int) from public, anon;
revoke all on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text) from public, anon;
revoke all on function public.rebuild_sisa_utang() from public, anon;
revoke all on function public.rekonsiliasi_saldo() from public, anon;
revoke all on function public.rekonsiliasi_utang() from public, anon;
grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;
grant execute on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int) to authenticated;
grant execute on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text) to authenticated;
grant execute on function public.rebuild_sisa_utang() to authenticated;
grant execute on function public.rekonsiliasi_saldo() to authenticated;
grant execute on function public.rekonsiliasi_utang() to authenticated;
