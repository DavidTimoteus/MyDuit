-- HASIL GENERATE — JANGAN EDIT TANGAN.
-- Gabungan migrasi 0004-0046 MyDuit, satu transaksi.
-- Paste utuh ke Supabase SQL Editor lalu Run SEKALI.
-- Gagal di tengah = rollback semua (tidak setengah jadi).
-- Sesudahnya buktikan: npm run test:platform
-- Regenerate: node scripts/gabung-migrasi-supabase.mjs

begin;
-- ===== 202612090004_op_umum_tarik.sql =====
-- Lanjutan lokal draf Fase 1: op umum tabel non-transaksi, kursor tarik,
-- dan pengetatan direct CRUD tanpa memutus jalur impor yang sudah live.
-- Belum di-apply ke Supabase nyata.

-- Hapus fisik bukan jalur normal. Soft-delete lewat update deleted_at/RPC.
do $$
declare t text;
begin
  foreach t in array array['profil','akun','kategori','utang','transaksi','pembayaran_utang','budget'] loop
    execute format('drop policy if exists %I_delete on public.%I', t, t);
    execute format('revoke delete on public.%I from authenticated', t);
  end loop;
end $$;

-- Klien tidak boleh mengubah cache/version/user lewat PATCH langsung.
-- Kolom update yang tersisa adalah kolom aman + tautan impor transaksi.
revoke update on public.profil, public.akun, public.kategori, public.utang,
  public.transaksi, public.pembayaran_utang, public.budget from authenticated;
grant update (nama, mata_uang, updated_at) on public.profil to authenticated;
grant update (nama, tipe, deleted_at, updated_at) on public.akun to authenticated;
grant update (nama, jenis, deleted_at, updated_at) on public.kategori to authenticated;
grant update (nama_pihak, arah, tipe, cicilan_per_bulan, tgl_jatuh_tempo, status, deleted_at, updated_at)
  on public.utang to authenticated;
grant update (pembayaran_utang_id, deleted_at, updated_at) on public.transaksi to authenticated;
grant update (deleted_at, updated_at) on public.pembayaran_utang to authenticated;
grant update (kategori_id, bulan, batas, deleted_at, updated_at) on public.budget to authenticated;

-- Version/updated_at dijaga database. RPC yang sudah menaikkan version
-- tidak dinaikkan dua kali; PATCH langsung yang tidak menyentuh version
-- tetap tercatat sebagai perubahan baru untuk konflik + kursor pull.
create or replace function public._jaga_version()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.created_at := now();
    new.updated_at := now();
  else
    if new.version = old.version then
      new.version := old.version + 1;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profil','akun','kategori','utang','transaksi','pembayaran_utang','budget'] loop
    execute format('drop trigger if exists %I_jaga_version on public.%I', t, t);
    execute format(
      'create trigger %I_jaga_version before insert or update on public.%I
       for each row execute function public._jaga_version()', t, t);
  end loop;
end $$;

-- Op umum untuk akun/kategori/utang/budget. Ledger dicatat dulu, payload
-- di-allowlist per tabel, user_id/version/cache tidak dipercaya dari klien.
create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi not in ('insert','update','delete') then
    raise exception 'op tidak diizinkan';
  end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

-- Kursor tarik per tabel: (updated_at,id) stabil, hanya baris pemanggil,
-- termasuk soft-delete agar perangkat lain tahu baris sudah dihapus.
create or replace function public.tarik_perubahan(
  p_tabel text, p_sejak timestamptz default null,
  p_id_terakhir uuid default null, p_batas int default 500
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_baris jsonb;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','transaksi','pembayaran_utang','budget') then
    raise exception 'tabel tidak diizinkan';
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at, x.id), ''[]''::jsonb)
       from (select * from public.%I
              where user_id = $1
                and ($2 is null or (updated_at, id) > ($2, coalesce($3, ''00000000-0000-0000-0000-000000000000''::uuid)))
              order by updated_at, id limit $4) x',
    p_tabel)
  into v_baris using v_uid, p_sejak, p_id_terakhir, greatest(1, least(coalesce(p_batas,500), 1000));
  return jsonb_build_object('tabel', p_tabel, 'baris', v_baris);
end $$;

revoke all on function public._jaga_version() from public, anon;
revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
revoke all on function public.tarik_perubahan(text,timestamptz,uuid,int) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;
grant execute on function public.tarik_perubahan(text,timestamptz,uuid,int) to authenticated;

-- ===== 202612090005_koreksi_hapus_khusus.sql =====
-- RPC khusus yang belum ada di 0001-0004: koreksi saldo akun (update umum
-- akun sengaja menolak saldo_cache), hapus pindah saldo (op transaksi
-- menolak jenis 'pindah'), dan hapus pembayaran utang (sisa utang harus
-- pulih, bukan hanya saldo akun). Semua idempoten via sync_ops, cek versi,
-- dan hanya menyentuh baris milik auth.uid().

create or replace function public.koreksi_saldo(
  p_op_id uuid, p_akun_id uuid, p_saldo_baru bigint,
  p_nama text default null, p_tipe text default null,
  p_base_version int default null, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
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
    update akun set saldo_cache = p_saldo_baru,
      nama = coalesce(nullif(p_nama,''), nama),
      tipe = coalesce(nullif(p_tipe,''), tipe),
      version = version + 1, updated_at = now()
      where id = p_akun_id;
    v_hasil := jsonb_build_object('status','ok','version',v_akun.version + 1,
      'delta', p_saldo_baru - v_akun.saldo_cache);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

create or replace function public.hapus_pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid and jenis = 'pindah' for update;
  if not found then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    perform 1 from akun where id in (v_tx.dari_id, v_tx.ke_id)
      and user_id = v_uid order by id for update;
    update akun set saldo_cache = saldo_cache + v_tx.jumlah,
      version = version + 1, updated_at = now() where id = v_tx.dari_id and user_id = v_uid;
    update akun set saldo_cache = saldo_cache - v_tx.jumlah,
      version = version + 1, updated_at = now() where id = v_tx.ke_id and user_id = v_uid;
    update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
      where id = p_transaksi_id;
    v_hasil := jsonb_build_object('status','ok','version',v_tx.version + 1);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

create or replace function public.hapus_pembayaran_utang(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
  v_bayar public.pembayaran_utang%rowtype;
  v_utang public.utang%rowtype;
  v_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pembayaran_utang')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid and pembayaran_utang_id is not null for update;
  if not found then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    select * into v_bayar from pembayaran_utang
      where id = v_tx.pembayaran_utang_id and user_id = v_uid for update;
    select * into v_utang from utang
      where id = v_tx.utang_id and user_id = v_uid for update;
    if v_bayar.id is null or v_utang.id is null then
      v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
    else
      v_sisa := least(v_utang.total, v_utang.sisa_cache + v_bayar.kredit);
      perform 1 from akun where id = v_tx.akun_id and user_id = v_uid for update;
      update akun set saldo_cache = saldo_cache
          + case when v_utang.arah = 'piutang' then -v_bayar.jumlah else v_bayar.jumlah end,
        version = version + 1, updated_at = now()
        where id = v_tx.akun_id and user_id = v_uid;
      update utang set sisa_cache = v_sisa,
        status = case when v_sisa = 0 then 'Lunas' else 'Belum Lunas' end,
        version = version + 1, updated_at = now() where id = v_utang.id;
      update pembayaran_utang set deleted_at = now(), version = version + 1, updated_at = now()
        where id = v_bayar.id;
      update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
        where id = p_transaksi_id;
      v_hasil := jsonb_build_object('status','ok','sisa',v_sisa);
    end if;
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) from public, anon;
revoke all on function public.hapus_pindah_saldo(uuid,uuid,int,text) from public, anon;
revoke all on function public.hapus_pembayaran_utang(uuid,uuid,int,text) from public, anon;
grant execute on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) to authenticated;
grant execute on function public.hapus_pindah_saldo(uuid,uuid,int,text) to authenticated;
grant execute on function public.hapus_pembayaran_utang(uuid,uuid,int,text) to authenticated;

-- ===== 202612090006_ref_struk.sql =====
-- ref_struk: nomor referensi struk (No. Pesanan/Invoice) untuk
-- anti-duplikat OCR, setara field refStruk Firestore. Indeks parsial
-- per pengguna untuk pencarian duplikat; sengaja BUKAN unik karena UI
-- hanya memperingatkan duplikat (pengguna boleh tetap menyimpan) dan
-- backup lama bisa berisi ref yang sama.
alter table public.transaksi
  add column if not exists ref_struk text
  check (ref_struk is null or (char_length(ref_struk) between 1 and 40));
create index if not exists transaksi_user_ref_struk_idx
  on public.transaksi (user_id, ref_struk)
  where ref_struk is not null and deleted_at is null;

-- RPC transaksi versi 0003, kini menulis ref_struk (dinormalisasi
-- trim + maks 40 di server; klien tidak dipercaya).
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
  v_ref_struk text := nullif(btrim(left(coalesce(p_data->>'ref_struk',''), 40)), '');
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
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,ref_struk,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), v_ref_struk, case when v_deleted then now() end)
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
        catatan = coalesce(p_data->>'catatan', catatan), ref_struk = v_ref_struk,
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

grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;

-- ===== 202612090007_mutasi_log.sql =====
-- Riwayat koreksi saldo (append-only) untuk mode Supabase: sebelumnya
-- koreksi_saldo hanya mengubah saldo_cache tanpa jejak, dan menu Budget
-- menampilkan riwayat kosong. Log ditulis server di dalam RPC yang sama
-- (id = op_id, idempoten), klien hanya boleh membaca baris miliknya.

create table public.mutasi_log (
  id uuid primary key, user_id uuid not null,
  akun_id uuid not null,
  transaksi_id uuid,
  aksi text not null check (char_length(btrim(aksi)) between 1 and 60),
  delta bigint not null check (delta <> 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1,
  constraint mutasi_log_akun_user_fk foreign key (akun_id, user_id)
    references public.akun (id, user_id),
  constraint mutasi_log_transaksi_user_fk foreign key (transaksi_id, user_id)
    references public.transaksi (id, user_id)
);
create unique index mutasi_log_id_user_uidx on public.mutasi_log (id, user_id);
create index mutasi_log_user_created_idx on public.mutasi_log (user_id, created_at desc);

alter table public.mutasi_log enable row level security;
alter table public.mutasi_log force row level security;
create policy mutasi_log_select on public.mutasi_log
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.mutasi_log from public, anon, authenticated;
grant select on table public.mutasi_log to authenticated;

-- koreksi_saldo: sama seperti 0005, ditambah satu baris log per koreksi
-- berdelta bukan nol. Retry op yang sama berhenti di sync_ops sebelum
-- menulis apa pun, jadi log tidak dobel.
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

-- tarik_perubahan: sama seperti 0004, mutasi_log ikut ditarik per-UID.
create or replace function public.tarik_perubahan(
  p_tabel text, p_sejak timestamptz default null,
  p_id_terakhir uuid default null, p_batas int default 500
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_baris jsonb;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','transaksi','pembayaran_utang','budget','mutasi_log') then
    raise exception 'tabel tidak diizinkan';
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at, x.id), ''[]''::jsonb)
       from (select * from public.%I
              where user_id = $1
                and ($2 is null or (updated_at, id) > ($2, coalesce($3, ''00000000-0000-0000-0000-000000000000''::uuid)))
              order by updated_at, id limit $4) x',
    p_tabel)
  into v_baris using v_uid, p_sejak, p_id_terakhir, greatest(1, least(coalesce(p_batas,500), 1000));
  return jsonb_build_object('tabel', p_tabel, 'baris', v_baris);
end $$;

revoke all on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) from public, anon;
revoke all on function public.tarik_perubahan(text,timestamptz,uuid,int) from public, anon;
grant execute on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) to authenticated;
grant execute on function public.tarik_perubahan(text,timestamptz,uuid,int) to authenticated;

-- ===== 202612090008_hapus_semua_data.sql =====
-- Hapus total data milik pemanggil (mode Supabase). Sebelumnya zona bahaya
-- di UI dimatikan di mode Supabase karena belum ada jalur server.
-- Keamanan: security definer dengan search_path tetap, hanya baris
-- auth.uid(), konfirmasi teks persis, anon/public dicabut. Akun auth dan
-- profil TIDAK dihapus (setara hapusSemuaData Firestore: login tetap ada);
-- hapus akun login butuh jalur admin terpisah, bukan dari klien.
-- Urutan hapus mengikuti FK komposit (anak sebelum induk).

create or replace function public.hapus_semua_data(p_konfirmasi text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_per jsonb := '{}'::jsonb;
  v_n int;
  v_total int := 0;
  v_tabel text;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_konfirmasi is distinct from 'HAPUS SEMUA' then
    raise exception 'konfirmasi tidak cocok';
  end if;
  -- FK transaksi <-> pembayaran_utang sirkular: putus tautan dulu.
  update public.transaksi set pembayaran_utang_id = null
    where user_id = v_uid and pembayaran_utang_id is not null;
  foreach v_tabel in array array[
    'mutasi_log','pembayaran_utang','transaksi','budget',
    'utang','kategori','akun','sync_ops'
  ] loop
    execute format('delete from public.%I where user_id = $1', v_tabel) using v_uid;
    get diagnostics v_n = row_count;
    v_per := v_per || jsonb_build_object(v_tabel, v_n);
    v_total := v_total + v_n;
  end loop;
  return jsonb_build_object('status', 'ok', 'total', v_total, 'per_tabel', v_per);
end $$;

revoke all on function public.hapus_semua_data(text) from public, anon;
grant execute on function public.hapus_semua_data(text) to authenticated;

-- ===== 202612090009_mata_uang_profil.sql =====
-- Basis mata uang profil: penanda "sudah ditetapkan" supaya default
-- mata_uang='IDR' tidak mengunci onboarding akun kosong (setara
-- meta/mataUang Firestore). Klien membaca/menulis lewat PostgREST;
-- RLS profil (0001) membatasi ke baris pemilik, grant kolom di bawah
-- membatasi kolom yang boleh diubah klien (least privilege).
alter table public.profil
  add column if not exists mata_uang_ditetapkan boolean not null default false;

revoke update on public.profil from authenticated;
grant update (nama, mata_uang, mata_uang_ditetapkan, updated_at)
  on public.profil to authenticated;

-- ===== 202612090010_tutup_insert_langsung.sql =====
-- F-03 (audit migrasi): tutup insert langsung ke tabel data.
-- Sebelumnya klien bisa POST /rest/v1/<tabel> melewati outbox/RPC,
-- sehingga integritas sync/idempotensi hilang. Impor backup dan
-- pembuatan profil kini lewat RPC security definer di bawah;
-- semua mutasi normal sudah lewat terapkan_op*/bayar_utang/dll.
-- RPC memaksa user_id = auth.uid() dan version = 1, mengabaikan
-- user_id/version/created_at dari payload (least privilege, OWASP).

create or replace function public.pastikan_profil(p_nama text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'PERLU_LOGIN'; end if;
  insert into public.profil (user_id, nama)
  values (v_uid, left(coalesce(p_nama, ''), 200))
  on conflict (user_id) do nothing;
  return jsonb_build_object('status', 'ok');
end $$;

-- Impor baris backup per tabel (whitelist). ID deterministik dari
-- klien + on conflict do nothing membuat impor ulang idempoten.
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
    insert into public.akun (id, user_id, nama, tipe, saldo_cache, deleted_at)
    select id, v_uid, nama, coalesce(tipe, 'Lainnya'), coalesce(saldo_cache, 0), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, tipe text, saldo_cache bigint, deleted_at timestamptz)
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

revoke all on function public.pastikan_profil(text) from public, anon;
revoke all on function public.impor_baris(text, jsonb) from public, anon;
grant execute on function public.pastikan_profil(text) to authenticated;
grant execute on function public.impor_baris(text, jsonb) to authenticated;

-- Tutup jalur insert langsung: cabut privilege + hapus policy insert.
-- Select dan update kolom aman (0004/0009) tetap; tulis lewat RPC.
revoke insert on public.profil, public.akun, public.kategori, public.utang,
  public.transaksi, public.pembayaran_utang, public.budget from authenticated;
drop policy if exists profil_insert on public.profil;
drop policy if exists akun_insert on public.akun;
drop policy if exists kategori_insert on public.kategori;
drop policy if exists utang_insert on public.utang;
drop policy if exists transaksi_insert on public.transaksi;
drop policy if exists pembayaran_utang_insert on public.pembayaran_utang;
drop policy if exists budget_insert on public.budget;

-- ===== 202612090011_saldo_awal_rebuild.sql =====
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

-- ===== 202612090012_larang_edit_multi_tabel.sql =====
-- F-07: larang edit/hapus baris multi-tabel lewat op transaksi umum.
-- Transaksi pembayaran utang dan pindah saldo menyentuh tabel lain
-- (pembayaran_utang, sisa_cache utang, saldo dua akun); mengeditnya lewat
-- terapkan_op_transaksi merusak cache diam-diam. Server mengembalikan
-- konflik agar klien memunculkan pop-up, bukan menerapkan sebagian.
-- Isi fungsi sama dengan migrasi 0006 (ref_struk) + guard di cabang update.
-- trim + maks 40 di server; klien tidak dipercaya).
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
  v_ref_struk text := nullif(btrim(left(coalesce(p_data->>'ref_struk',''), 40)), '');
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
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,ref_struk,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), v_ref_struk, case when v_deleted then now() end)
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
    elsif v_old.pembayaran_utang_id is not null or v_old.jenis = 'pindah' then
      -- Baris multi-tabel: edit/hapus hanya lewat RPC khusus
      -- (hapus_pembayaran_utang / hapus_pindah_saldo), bukan op umum.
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
        catatan = coalesce(p_data->>'catatan', catatan), ref_struk = v_ref_struk,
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

grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;

-- ===== 202612090013_status_utang_turunan.sql =====
-- F-07 lanjutan: status utang adalah turunan sisa_cache, bukan input.
-- Sebelumnya payload op/impor/PATCH bisa menyimpan status 'Lunas' dengan
-- sisa > 0 (atau nilai bebas apa pun: tidak ada check constraint), dan
-- baris lokal klien mempertahankan status lama saat total dinaikkan.
-- Trigger menurunkan status di semua jalur tulis (op umum, impor_baris,
-- bayar/hapus pembayaran, rebuild sisa); constraint jadi backstop.

create or replace function public._status_utang_turunan()
returns trigger language plpgsql as $$
begin
  new.status := case when new.sisa_cache = 0 then 'Lunas' else 'Belum Lunas' end;
  return new;
end $$;
drop trigger if exists utang_status_turunan on public.utang;
create trigger utang_status_turunan before insert or update on public.utang
  for each row execute function public._status_utang_turunan();
revoke all on function public._status_utang_turunan() from public, anon;

-- Perbaiki baris lama yang tidak konsisten saja (version naik lewat
-- trigger _jaga_version, jadi perangkat lain menarik koreksinya).
update public.utang
set status = case when sisa_cache = 0 then 'Lunas' else 'Belum Lunas' end
where status <> case when sisa_cache = 0 then 'Lunas' else 'Belum Lunas' end;

alter table public.utang
  add constraint utang_status_turunan
  check (status in ('Lunas', 'Belum Lunas')
     and (status = 'Lunas') = (sisa_cache = 0));

-- Status tidak lagi kolom PATCH langsung klien (least privilege).
revoke update (status) on public.utang from authenticated;

-- ===== 202612090014_penanda_migrasi.sql =====
-- F-04 lanjutan: penanda migrasi yang bisa dibuktikan dari luar.
-- Migrasi 0012 (guard multi-tabel) dan 0013 (trigger status utang) tidak
-- menambah RPC/kolom/tabel, jadi uji platform anon tidak bisa membedakan
-- "sudah diterapkan" dari "belum". RPC ini memeriksa katalog sungguhan:
-- isi fungsi terapkan_op_transaksi, trigger, dan constraint 0013.
-- Hanya authenticated (anon ditolak = penanda RPC ada, pola uji-platform);
-- tidak mengembalikan data pengguna apa pun (OWASP: least privilege).

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 14,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090015_tutup_update_langsung.sql =====
-- F-03 lanjutan (OWASP least privilege): UPDATE langsung via PostgREST
-- masih terbuka per kolom sejak 0004 (nama/tipe/deleted_at akun, arah/tipe
-- utang, batas budget, deleted_at pembayaran, tautan transaksi). Itu
-- melewati version/konflik outbox dan cache saldo/sisa: soft-delete atau
-- ubah baris tanpa op membuat perangkat lain tidak pernah melihatnya.
-- Semua mutasi sah sudah lewat RPC (terapkan_op*, bayar/pindah/koreksi/
-- hapus khusus, impor_baris); satu-satunya PATCH klien tersisa adalah
-- tautan transaksi->pembayaran saat impor dan profil.mata_uang.
-- Tautan impor pindah ke RPC tervalidasi, UPDATE tabel data dicabut,
-- profil hanya mata_uang/mata_uang_ditetapkan/updated_at.

create or replace function public.tautkan_pembayaran_impor(
  p_transaksi_id uuid, p_pembayaran_id uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_tx public.transaksi%rowtype;
  v_bayar public.pembayaran_utang%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid for update;
  if not found then raise exception 'transaksi tidak ditemukan'; end if;
  select * into v_bayar from pembayaran_utang
    where id = p_pembayaran_id and user_id = v_uid for update;
  if not found then raise exception 'pembayaran tidak ditemukan'; end if;
  -- Pasangan harus konsisten dua arah; tautan lama yang beda tidak ditimpa.
  if v_bayar.transaksi_id is not null and v_bayar.transaksi_id <> p_transaksi_id then
    raise exception 'pembayaran sudah tertaut transaksi lain';
  end if;
  if v_tx.pembayaran_utang_id is not null
     and v_tx.pembayaran_utang_id <> p_pembayaran_id then
    raise exception 'transaksi sudah tertaut pembayaran lain';
  end if;
  if exists (select 1 from transaksi
             where pembayaran_utang_id = p_pembayaran_id
               and id <> p_transaksi_id) then
    raise exception 'pembayaran sudah tertaut transaksi lain';
  end if;
  update transaksi set pembayaran_utang_id = p_pembayaran_id
    where id = p_transaksi_id and user_id = v_uid;
  update pembayaran_utang set transaksi_id = p_transaksi_id
    where id = p_pembayaran_id and user_id = v_uid and transaksi_id is null;
  return jsonb_build_object('status', 'ok');
end $$;

revoke all on function public.tautkan_pembayaran_impor(uuid, uuid) from public, anon;
grant execute on function public.tautkan_pembayaran_impor(uuid, uuid) to authenticated;

revoke update on public.akun, public.kategori, public.utang,
  public.transaksi, public.pembayaran_utang, public.budget from authenticated;
drop policy if exists akun_update on public.akun;
drop policy if exists kategori_update on public.kategori;
drop policy if exists utang_update on public.utang;
drop policy if exists transaksi_update on public.transaksi;
drop policy if exists pembayaran_utang_update on public.pembayaran_utang;
drop policy if exists budget_update on public.budget;

-- Profil: nama ditulis pastikan_profil (RPC), klien hanya basis mata uang.
revoke update on public.profil from authenticated;
grant update (mata_uang, mata_uang_ditetapkan, updated_at)
  on public.profil to authenticated;

-- Penanda naik ke 15: buktikan UPDATE langsung tertutup dari katalog grant.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 15,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090016_rebuild_tanpa_bump_palsu.sql =====
-- F-06 lanjutan: rebuild cache tidak boleh menaikkan version baris yang
-- nilainya tidak berubah. Sebelumnya rebuild_saldo_cache (dipanggil tiap
-- impor) dan rebuild_sisa_utang meng-update SEMUA baris pemanggil, jadi
-- version naik walau saldo/sisa sama — op perangkat lain yang membawa
-- base_version lama lalu konflik palsu tanpa perubahan nyata, dan pull
-- menyeret semua baris. Kini hanya baris drift yang di-update (version
-- naik tepat sekali); hasil rebuild saldo tetap mengembalikan semua akun
-- aktif untuk verifikasi impor (F-02).

create or replace function public.rebuild_saldo_cache()
returns table (akun_id uuid, nama text, saldo_cache bigint)
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'PERLU_LOGIN'; end if;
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
    and a.saldo_cache is distinct from a.saldo_awal + coalesce(d.delta, 0);
  return query
    select a.id, a.nama, a.saldo_cache from public.akun a
    where a.user_id = v_uid and a.deleted_at is null
    order by a.id;
end $$;
revoke all on function public.rebuild_saldo_cache() from public, anon;
grant execute on function public.rebuild_saldo_cache() to authenticated;

create or replace function public.rebuild_sisa_utang()
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  update public.utang u set
    sisa_cache = greatest(0, u.total - coalesce(p.kredit, 0)),
    status = case when u.total - coalesce(p.kredit, 0) <= 0
      then 'Lunas' else 'Belum Lunas' end,
    version = u.version + 1, updated_at = now()
  from (
    select u2.id, sum(p2.kredit) filter (where p2.deleted_at is null) as kredit
    from public.utang u2 left join public.pembayaran_utang p2
      on p2.utang_id = u2.id and p2.user_id = u2.user_id
    where u2.user_id = v_uid
    group by u2.id
  ) p
  where u.id = p.id and u.user_id = v_uid and u.deleted_at is null
    and (u.sisa_cache is distinct from greatest(0, u.total - coalesce(p.kredit, 0))
      or u.status is distinct from case
        when u.total - coalesce(p.kredit, 0) <= 0 then 'Lunas'
        else 'Belum Lunas' end);
end $$;
revoke all on function public.rebuild_sisa_utang() from public, anon;
grant execute on function public.rebuild_sisa_utang() to authenticated;

-- Penanda naik ke 16: buktikan kedua rebuild memakai guard distinct-from.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 16,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090017_kunci_basis_mata_uang.sql =====
-- F-03 lanjutan (OWASP validasi input + least privilege): PATCH profil
-- mata_uang/mata_uang_ditetapkan masih terbuka per kolom sejak 0015,
-- tetapi server belum menegakkan aturan klien bahwa basis mata uang
-- terkunci sesudah ditetapkan. Tanpa guard ini, PATCH langsung bisa
-- mengganti basis sesudah data ada (semua nominal berubah arti),
-- melepas penanda ditetapkan, atau menulis kode tidak valid.
-- Trigger menegakkan: format ^[A-Z]{3}$, basis terkunci tidak bisa
-- diganti/dilepas, tulis ulang nilai sama tetap idempoten, dan basis
-- non-IDR otomatis terkunci (setara putuskanBasisProfil di klien:
-- non-IDR tanpa penanda hanya bisa hasil pilihan lama).
-- Trigger (bukan check constraint) supaya baris lama yang kotor tidak
-- menggagalkan apply gabungan; klien sudah menangani basis tidak valid.

create or replace function public._kunci_basis_mata_uang()
returns trigger language plpgsql as $$
begin
  if new.mata_uang !~ '^[A-Z]{3}$' then
    raise exception 'kode mata uang tidak valid';
  end if;
  if tg_op = 'UPDATE' and old.mata_uang_ditetapkan then
    if new.mata_uang <> old.mata_uang then
      raise exception 'basis mata uang sudah terkunci';
    end if;
    if not new.mata_uang_ditetapkan then
      raise exception 'basis mata uang sudah terkunci';
    end if;
  end if;
  if new.mata_uang <> 'IDR' then
    new.mata_uang_ditetapkan := true;
  end if;
  return new;
end $$;
revoke all on function public._kunci_basis_mata_uang() from public, anon;

drop trigger if exists profil_kunci_basis on public.profil;
create trigger profil_kunci_basis
  before insert or update on public.profil
  for each row execute function public._kunci_basis_mata_uang();

-- Penanda naik ke 17: buktikan trigger kunci basis ada di katalog.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 17,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090018_cabut_grant_berbahaya.sql =====
-- F-03 lanjutan (OWASP least privilege): default privileges Supabase
-- memberi anon/authenticated SELECT/INSERT/UPDATE/DELETE/TRUNCATE/
-- REFERENCES/TRIGGER pada tabel public baru. Migrasi 0003-0015 menutup
-- insert/update/delete, tetapi TRUNCATE/REFERENCES/TRIGGER authenticated
-- (dan anon pada tabel sesudah 0003) belum pernah dicabut. PostgREST
-- memang tidak mengekspos TRUNCATE, tetapi hak itu tidak dibutuhkan
-- klien sama sekali dan berbahaya bila ada jalur SQL lain. Cabut
-- semuanya; klien hanya SELECT (RLS) + RPC + PATCH kolom profil.
-- Default privileges juga diperketat agar tabel berikutnya tidak
-- mewarisi grant berbahaya dari peran pembuat migrasi ini.

revoke truncate, references, trigger on public.profil, public.akun,
  public.kategori, public.utang, public.transaksi,
  public.pembayaran_utang, public.budget, public.sync_ops,
  public.mutasi_log, public.ringkasan_bulanan
  from public, anon, authenticated;
revoke all on public.mutasi_log, public.ringkasan_bulanan from anon;
alter default privileges in schema public
  revoke truncate, references, trigger on tables from public, anon, authenticated;

-- Penanda naik ke 18: buktikan grant berbahaya tertutup dari katalog.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 18,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090019_tutup_fungsi_internal.sql =====
-- F-03 lanjutan (OWASP least privilege): fungsi internal/trigger
-- (_delta_transaksi, _jaga_version, _saldo_awal_dari_cache,
-- _status_utang_turunan, _kunci_basis_mata_uang) selama ini hanya
-- dicabut dari public/anon. Default privileges Supabase memberi
-- EXECUTE eksplisit ke authenticated pada fungsi public baru, jadi
-- klien login masih bisa memanggilnya langsung lewat PostgREST RPC.
-- Cabut dari authenticated juga; trigger tetap menyala dan RPC
-- security definer tetap memakainya sebagai pemilik fungsi.
-- Default privileges diperketat sekalian: tabel/fungsi berikutnya
-- tidak lagi mewarisi hak tulis/execute klien — migrasi yang
-- membutuhkannya wajib grant eksplisit.

revoke all on function public._delta_transaksi(text, bigint) from public, anon, authenticated;
revoke all on function public._jaga_version() from public, anon, authenticated;
revoke all on function public._saldo_awal_dari_cache() from public, anon, authenticated;
revoke all on function public._status_utang_turunan() from public, anon, authenticated;
revoke all on function public._kunci_basis_mata_uang() from public, anon, authenticated;

alter default privileges in schema public
  revoke select, insert, update, delete, truncate, references, trigger
  on tables from public, anon, authenticated;
alter default privileges in schema public
  revoke execute on functions from public, anon, authenticated;

-- Penanda naik ke 19: buktikan fungsi internal tertutup dari katalog.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 19,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090020_tutup_delete_langsung.sql =====
-- F-03 lanjutan (OWASP least privilege): INSERT (0010) dan UPDATE
-- (0015) langsung sudah ditutup, tetapi DELETE fisik belum dicabut.
-- Klien login masih bisa menghapus baris sendiri lewat PostgREST,
-- melewati soft-delete RPC: tombstone sync hilang, saldo_cache/
-- sisa_cache tidak dibangun ulang, dan perangkat lain tidak pernah
-- tahu baris itu hilang. Hapus resmi hanya lewat RPC (op delete =
-- deleted_at, hapus_semua_data); RPC security definer tetap jalan
-- sebagai pemilik fungsi sesudah pencabutan ini.

revoke delete on public.profil, public.akun, public.kategori,
  public.utang, public.transaksi, public.pembayaran_utang,
  public.budget, public.sync_ops, public.mutasi_log
  from public, anon, authenticated;

-- Penanda naik ke 20: buktikan DELETE langsung tertutup dari katalog grant.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 20,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090021_guard_kategori_terpakai.sql =====
-- F-06/F-07 lanjutan (integritas referensi dua perangkat): guard hapus
-- kategori selama ini hanya cek lokal klien (cekPemakaianKategori).
-- Perangkat A offline menghapus kategori yang di perangkat B baru saja
-- dipakai transaksi/budget: op hapus tiba belakangan dan soft-delete
-- tetap diterapkan server, referensi menggantung tanpa konflik.
-- Budget insert/update juga bisa menunjuk kategori yang sudah
-- soft-delete (FK komposit hanya membuktikan kepemilikan, bukan aktif).
-- Migrasi ini menegakkan keduanya di terapkan_op: hapus kategori
-- terpakai = konflik manual, budget berkategori tidak aktif =
-- tidak_ditemukan. Impor backup tidak lewat op ini, jadi riwayat lama
-- yang menunjuk kategori terhapus tetap bisa diimpor.
-- Isi terapkan_op sama dengan migrasi 0004 + guard di bawah.

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi not in ('insert','update','delete') then
    raise exception 'op tidak diizinkan';
  end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;


  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

-- Penanda naik ke 21: buktikan guard kategori ada di katalog.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 21,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090022_guard_baris_aktif.sql =====
-- F-06/F-07 lanjutan: op update/delete terapkan_op tidak memeriksa
-- deleted_at, jadi baris yang sudah soft-delete masih bisa di-rename,
-- dihapus ulang (version naik palsu), atau total utangnya diubah bila
-- base_version cocok. Migrasi ini hanya mengizinkan update/delete pada
-- baris aktif; baris terhapus = konflik manual. Guard kategori 0021
-- dipertahankan. Isi fungsi sama dengan 0021 + guard di bawah.

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi not in ('insert','update','delete') then
    raise exception 'op tidak diizinkan';
  end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;


  -- guard_baris_aktif_0022: update/delete hanya baris aktif.
  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version and deleted_at is null for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4 and t.deleted_at is null',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

-- Penanda naik ke 22: buktikan guard kategori + baris aktif ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 22,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090023_guard_transaksi_aktif.sql =====
-- F-06/F-07 lanjutan: guard baris aktif 0022 menutup op umum
-- (akun/kategori/utang/budget), tetapi op transaksi masih bisa
-- mengedit baris yang sudah soft-delete bila base_version cocok:
-- deleted_at dibersihkan (transaksi hidup lagi) dan delta saldo
-- ditambah ulang, atau hapus ulang menaikkan version palsu.
-- Tidak ada alur undo sah di klien. Migrasi ini menolak keduanya
-- sebagai konflik manual. Isi fungsi sama dengan 0012 + guard.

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
  v_ref_struk text := nullif(btrim(left(coalesce(p_data->>'ref_struk',''), 40)), '');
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
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,ref_struk,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), v_ref_struk, case when v_deleted then now() end)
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
    elsif v_old.deleted_at is not null then
      -- guard_transaksi_aktif_0023: transaksi terhapus tidak bisa
      -- diedit (menghidupkan lagi + saldo dobel) atau dihapus ulang.
      v_hasil := '{"status":"konflik","alasan":"transaksi_sudah_terhapus"}'::jsonb;
    elsif v_old.pembayaran_utang_id is not null or v_old.jenis = 'pindah' then
      -- Baris multi-tabel: edit/hapus hanya lewat RPC khusus
      -- (hapus_pembayaran_utang / hapus_pindah_saldo), bukan op umum.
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
        catatan = coalesce(p_data->>'catatan', catatan), ref_struk = v_ref_struk,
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

revoke all on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;

-- Penanda naik ke 23: buktikan guard kategori + baris aktif + transaksi aktif ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 23,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090024_guard_pembayaran_aktif.sql =====
-- F-06/F-07 lanjutan: hapus_pembayaran_utang (0005) hanya memeriksa
-- transaksi pasangan aktif. Bila baris pembayaran sudah soft-delete
-- tetapi transaksinya masih aktif (impor/backup tidak konsisten),
-- hapus khusus memulihkan sisa utang + saldo akun untuk kedua kalinya.
-- Migrasi ini menolaknya sebagai konflik manual tanpa menyentuh cache.
-- Isi fungsi sama dengan 0005 + guard.

create or replace function public.hapus_pembayaran_utang(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
  v_bayar public.pembayaran_utang%rowtype;
  v_utang public.utang%rowtype;
  v_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pembayaran_utang')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid and pembayaran_utang_id is not null for update;
  if not found then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    select * into v_bayar from pembayaran_utang
      where id = v_tx.pembayaran_utang_id and user_id = v_uid for update;
    select * into v_utang from utang
      where id = v_tx.utang_id and user_id = v_uid for update;
    if v_bayar.id is null or v_utang.id is null then
      v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
    elsif v_bayar.deleted_at is not null then
      -- guard_pembayaran_aktif_0024: pembayaran sudah terhapus (impor
      -- tidak konsisten, transaksi pasangan masih aktif) tidak boleh
      -- memulihkan sisa utang + saldo akun untuk kedua kalinya.
      v_hasil := '{"status":"konflik","alasan":"pembayaran_sudah_terhapus"}'::jsonb;
    else
      v_sisa := least(v_utang.total, v_utang.sisa_cache + v_bayar.kredit);
      perform 1 from akun where id = v_tx.akun_id and user_id = v_uid for update;
      update akun set saldo_cache = saldo_cache
          + case when v_utang.arah = 'piutang' then -v_bayar.jumlah else v_bayar.jumlah end,
        version = version + 1, updated_at = now()
        where id = v_tx.akun_id and user_id = v_uid;
      update utang set sisa_cache = v_sisa,
        status = case when v_sisa = 0 then 'Lunas' else 'Belum Lunas' end,
        version = version + 1, updated_at = now() where id = v_utang.id;
      update pembayaran_utang set deleted_at = now(), version = version + 1, updated_at = now()
        where id = v_bayar.id;
      update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
        where id = p_transaksi_id;
      v_hasil := jsonb_build_object('status','ok','sisa',v_sisa);
    end if;
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.hapus_pembayaran_utang(uuid,uuid,int,text) from public, anon;
grant execute on function public.hapus_pembayaran_utang(uuid,uuid,int,text) to authenticated;

-- Penanda naik ke 24: buktikan guard kategori + baris + transaksi + pembayaran aktif ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 24,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090025_guard_utang_tertaut.sql =====
-- F-06/F-07 lanjutan: guard multi-tabel 0012 hanya menolak op umum
-- pada transaksi dengan pembayaran_utang_id / jenis pindah. Transaksi
-- impor yang bertaut utang_id tetapi tautan pembayarannya belum/tidak
-- terbentuk masih bisa diedit/dihapus op umum tanpa menyesuaikan
-- sisa_cache utang, sehingga sisa drift diam-diam. Migrasi ini
-- menolaknya sebagai konflik manual. Isi fungsi sama dengan 0023 + guard.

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
  v_ref_struk text := nullif(btrim(left(coalesce(p_data->>'ref_struk',''), 40)), '');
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
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,ref_struk,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), v_ref_struk, case when v_deleted then now() end)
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
    elsif v_old.deleted_at is not null then
      -- guard_transaksi_aktif_0023: transaksi terhapus tidak bisa
      -- diedit (menghidupkan lagi + saldo dobel) atau dihapus ulang.
      v_hasil := '{"status":"konflik","alasan":"transaksi_sudah_terhapus"}'::jsonb;
    elsif v_old.pembayaran_utang_id is not null or v_old.jenis = 'pindah' then
      -- Baris multi-tabel: edit/hapus hanya lewat RPC khusus
      -- (hapus_pembayaran_utang / hapus_pindah_saldo), bukan op umum.
      v_hasil := '{"status":"konflik"}'::jsonb;
    elsif v_old.utang_id is not null then
      -- guard_utang_tertaut_0025: transaksi tertaut utang tanpa tautan
      -- pembayaran (impor belum tertaut) tidak boleh diedit/dihapus op
      -- umum; sisa utang tidak disesuaikan sehingga drift diam-diam.
      v_hasil := '{"status":"konflik","alasan":"transaksi_tertaut_utang"}'::jsonb;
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
        catatan = coalesce(p_data->>'catatan', catatan), ref_struk = v_ref_struk,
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

revoke all on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;

-- Penanda naik ke 25: buktikan guard kategori + baris + transaksi + pembayaran + utang tertaut ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 25,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090026_guard_total_utang.sql =====
-- F-06/F-07 lanjutan: edit total utang lewat terapkan_op meng-clamp
-- sisa_cache ke greatest(0, ...) sehingga total di bawah yang sudah
-- terbayar diam-diam menjadi Lunas dan kelebihan bayar hilang dari
-- turunan terbayar. Total <= 0 juga meledak sebagai exception check
-- constraint (op racun yang di-retry terus). Migrasi ini menolak
-- keduanya; total sama dengan terbayar tetap boleh (lunas sah).
-- Isi terapkan_op sama dengan 0022 + guard di cabang total utang.

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi not in ('insert','update','delete') then
    raise exception 'op tidak diizinkan';
  end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;


  -- guard_baris_aktif_0022: update/delete hanya baris aktif.
  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version and deleted_at is null for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        elsif (p_payload->>'total')::bigint is null or (p_payload->>'total')::bigint <= 0 then
          -- guard_total_utang_0026: total tidak valid = tidak_valid,
          -- bukan exception check-constraint yang meracuni antrean op.
          v_hasil := '{"status":"tidak_valid","alasan":"total_tidak_valid"}'::jsonb;
        elsif (p_payload->>'total')::bigint < (v_old_total - v_old_sisa) then
          -- guard_total_utang_0026: total di bawah yang sudah terbayar
          -- akan meng-clamp sisa ke 0/Lunas dan menyembunyikan kelebihan
          -- bayar; jadikan konflik manual. Total = terbayar tetap lunas.
          v_hasil := '{"status":"konflik","alasan":"total_di_bawah_terbayar"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4 and t.deleted_at is null',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

-- Penanda naik ke 26: buktikan guard kategori + baris + transaksi + pembayaran + utang tertaut + total utang ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 26,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090027_guard_op_racun.sql =====
-- F-06/F-07 lanjutan: bayar_utang (0003) dan pindah_saldo melempar
-- exception untuk kegagalan deterministik (kredit melebihi sisa sesudah
-- perangkat lain membayar, utang/akun/kategori terhapus atau milik
-- orang lain, nominal tidak valid). Di outbox, exception menghentikan
-- antrean di op itu selamanya dan pull ikut tertahan (op racun).
-- Migrasi ini mengembalikan status konflik/tidak_valid/tidak_ditemukan
-- supaya op pindah ke konflik manual (pop-up Boss), cache tidak disentuh.
-- Exception hanya untuk tidak login. Isi fungsi sama dengan 0003 + guard.

create or replace function public.bayar_utang(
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
  -- guard_op_racun_0027: semua kegagalan deterministik = status, bukan exception.
  if p_jumlah is null or p_kredit is null or p_tanggal is null
     or p_jumlah <= 0 or p_kredit < p_jumlah then
    return jsonb_build_object('status','tidak_valid','alasan','nominal_tidak_valid');
  end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id and user_id = v_uid) then
    return jsonb_build_object('status','duplikat');
  end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id)
     or exists (select 1 from transaksi where id = p_transaksi_id) then
    return jsonb_build_object('status','konflik','alasan','id_sudah_dipakai');
  end if;
  select * into v_utang from utang
    where id = p_utang_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    return jsonb_build_object('status','tidak_ditemukan','alasan','utang_tidak_aktif');
  end if;
  if p_base_version is not null and v_utang.version <> p_base_version then
    return jsonb_build_object('status','konflik','version_server',v_utang.version);
  end if;
  if p_kredit > v_utang.sisa_cache then
    return jsonb_build_object('status','konflik','alasan','kredit_melebihi_sisa','sisa_server',v_utang.sisa_cache);
  end if;
  perform 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    return jsonb_build_object('status','tidak_ditemukan','alasan','akun_tidak_aktif');
  end if;
  if p_kategori_id is not null and not exists (
    select 1 from kategori where id = p_kategori_id and user_id = v_uid and deleted_at is null) then
    return jsonb_build_object('status','tidak_ditemukan','alasan','kategori_tidak_aktif');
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

revoke all on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int) from public, anon;
grant execute on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int) to authenticated;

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
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return case when v_hasil->>'status' = 'ok'
      then v_hasil || '{"status":"duplikat"}'::jsonb else coalesce(v_hasil,'{"status":"duplikat"}'::jsonb) end;
  end if;
  -- guard_op_racun_0027: nominal/akun sama = tidak_valid tercatat di ledger.
  if p_jumlah is null or p_tanggal is null or p_jumlah <= 0
     or p_dari_id is null or p_ke_id is null or p_dari_id = p_ke_id then
    v_hasil := '{"status":"tidak_valid","alasan":"pindah_tidak_valid"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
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

revoke all on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text) from public, anon;
grant execute on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text) to authenticated;

-- Penanda naik ke 27: buktikan guard sebelumnya + op racun bayar/pindah ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 27,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090028_guard_hapus_khusus.sql =====
-- F-06/F-07 lanjutan: RPC khusus koreksi/hapus (0005/0011/0024) belum
-- memeriksa baris pasangannya masih aktif. Hapus pindah saldo ke akun
-- yang sudah terhapus mengubah saldo akun tak terlihat; akun yang hilang
-- membuat pemulihan saldo hilang diam-diam tetapi transaksi tetap
-- terhapus. Hapus pembayaran serupa untuk utang/akun terhapus, dan
-- tautan pembayaran yang tidak cocok dengan transaksinya memulihkan
-- sisa/saldo ke baris yang salah. Koreksi saldo null melempar exception
-- not-null (op racun outbox). Semua kini konflik/tidak_valid tercatat,
-- cache dan transaksi tidak disentuh. Isi fungsi sama + guard.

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
  -- guard_hapus_khusus_0028: saldo null = tidak_valid, bukan exception.
  if p_saldo_baru is null then
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_valid"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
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

create or replace function public.hapus_pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid and jenis = 'pindah' for update;
  if not found then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    -- guard_hapus_khusus_0028: kedua akun pasangan wajib aktif milik
    -- pengguna; akun terhapus/hilang = konflik, saldo tidak disentuh.
    perform 1 from akun where id in (v_tx.dari_id, v_tx.ke_id)
      and user_id = v_uid and deleted_at is null order by id for update;
    get diagnostics v_baris = row_count;
    if v_baris <> 2 then
      v_hasil := '{"status":"konflik","alasan":"akun_tidak_aktif"}'::jsonb;
    else
      update akun set saldo_cache = saldo_cache + v_tx.jumlah,
        version = version + 1, updated_at = now() where id = v_tx.dari_id and user_id = v_uid;
      update akun set saldo_cache = saldo_cache - v_tx.jumlah,
        version = version + 1, updated_at = now() where id = v_tx.ke_id and user_id = v_uid;
      update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
        where id = p_transaksi_id;
      v_hasil := jsonb_build_object('status','ok','version',v_tx.version + 1);
    end if;
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.hapus_pindah_saldo(uuid,uuid,int,text) from public, anon;
grant execute on function public.hapus_pindah_saldo(uuid,uuid,int,text) to authenticated;

create or replace function public.hapus_pembayaran_utang(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
  v_bayar public.pembayaran_utang%rowtype;
  v_utang public.utang%rowtype;
  v_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pembayaran_utang')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid and pembayaran_utang_id is not null for update;
  if not found then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    select * into v_bayar from pembayaran_utang
      where id = v_tx.pembayaran_utang_id and user_id = v_uid for update;
    select * into v_utang from utang
      where id = v_tx.utang_id and user_id = v_uid for update;
    if v_bayar.id is null or v_utang.id is null then
      v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
    elsif v_bayar.deleted_at is not null then
      -- guard_pembayaran_aktif_0024: pembayaran sudah terhapus (impor
      -- tidak konsisten, transaksi pasangan masih aktif) tidak boleh
      -- memulihkan sisa utang + saldo akun untuk kedua kalinya.
      v_hasil := '{"status":"konflik","alasan":"pembayaran_sudah_terhapus"}'::jsonb;
    elsif v_bayar.utang_id is distinct from v_tx.utang_id
       or v_bayar.akun_id is distinct from v_tx.akun_id
       or v_bayar.transaksi_id is distinct from v_tx.id then
      -- guard_hapus_khusus_0028: tautan pembayaran tidak cocok dengan
      -- transaksi pasangannya (impor tidak konsisten).
      v_hasil := '{"status":"konflik","alasan":"tautan_tidak_cocok"}'::jsonb;
    elsif v_utang.deleted_at is not null then
      v_hasil := '{"status":"konflik","alasan":"utang_sudah_terhapus"}'::jsonb;
    else
      perform 1 from akun where id = v_tx.akun_id
        and user_id = v_uid and deleted_at is null for update;
      get diagnostics v_baris = row_count;
      if v_baris <> 1 then
        v_hasil := '{"status":"konflik","alasan":"akun_tidak_aktif"}'::jsonb;
      else
        v_sisa := least(v_utang.total, v_utang.sisa_cache + v_bayar.kredit);
        update akun set saldo_cache = saldo_cache
            + case when v_utang.arah = 'piutang' then -v_bayar.jumlah else v_bayar.jumlah end,
          version = version + 1, updated_at = now()
          where id = v_tx.akun_id and user_id = v_uid;
        update utang set sisa_cache = v_sisa,
          status = case when v_sisa = 0 then 'Lunas' else 'Belum Lunas' end,
          version = version + 1, updated_at = now() where id = v_utang.id;
        update pembayaran_utang set deleted_at = now(), version = version + 1, updated_at = now()
          where id = v_bayar.id;
        update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
          where id = p_transaksi_id;
        v_hasil := jsonb_build_object('status','ok','sisa',v_sisa);
      end if;
    end if;
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.hapus_pembayaran_utang(uuid,uuid,int,text) from public, anon;
grant execute on function public.hapus_pembayaran_utang(uuid,uuid,int,text) to authenticated;

-- Penanda naik ke 28: buktikan guard sebelumnya + guard hapus khusus ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 28,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090029_guard_tautkan_impor.sql =====
-- F-06/F-10 lanjutan: tautkan_pembayaran_impor (0015) hanya memeriksa
-- tautan lama tidak beda. Pasangan yang utang/akunnya beda atau status
-- hapusnya beda (satu aktif, satu terhapus) tetap tertaut, lalu hapus
-- pembayaran selamanya konflik tautan_tidak_cocok (0028) dan sisa/saldo
-- tidak bisa dipulihkan. Kini pasangan tidak cocok ditolak saat tautkan;
-- pasangan terhapus-duanya tetap sah (impor riwayat soft-delete).
-- Isi fungsi sama + guard.

create or replace function public.tautkan_pembayaran_impor(
  p_transaksi_id uuid, p_pembayaran_id uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_tx public.transaksi%rowtype;
  v_bayar public.pembayaran_utang%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid for update;
  if not found then raise exception 'transaksi tidak ditemukan'; end if;
  select * into v_bayar from pembayaran_utang
    where id = p_pembayaran_id and user_id = v_uid for update;
  if not found then raise exception 'pembayaran tidak ditemukan'; end if;
  -- guard_tautkan_impor_0029: pasangan wajib konsisten sebelum tertaut.
  if (v_tx.deleted_at is null) <> (v_bayar.deleted_at is null)
     or (v_tx.utang_id is not null and v_bayar.utang_id is not null
         and v_tx.utang_id <> v_bayar.utang_id)
     or (v_tx.akun_id is not null and v_bayar.akun_id is not null
         and v_tx.akun_id <> v_bayar.akun_id) then
    raise exception 'pasangan tidak cocok';
  end if;
  -- Pasangan harus konsisten dua arah; tautan lama yang beda tidak ditimpa.
  if v_bayar.transaksi_id is not null and v_bayar.transaksi_id <> p_transaksi_id then
    raise exception 'pembayaran sudah tertaut transaksi lain';
  end if;
  if v_tx.pembayaran_utang_id is not null
     and v_tx.pembayaran_utang_id <> p_pembayaran_id then
    raise exception 'transaksi sudah tertaut pembayaran lain';
  end if;
  if exists (select 1 from transaksi
             where pembayaran_utang_id = p_pembayaran_id
               and id <> p_transaksi_id) then
    raise exception 'pembayaran sudah tertaut transaksi lain';
  end if;
  update transaksi set pembayaran_utang_id = p_pembayaran_id
    where id = p_transaksi_id and user_id = v_uid;
  update pembayaran_utang set transaksi_id = p_transaksi_id
    where id = p_pembayaran_id and user_id = v_uid and transaksi_id is null;
  return jsonb_build_object('status', 'ok');
end $$;

revoke all on function public.tautkan_pembayaran_impor(uuid, uuid) from public, anon;
grant execute on function public.tautkan_pembayaran_impor(uuid, uuid) to authenticated;

-- Penanda naik ke 29: buktikan guard sebelumnya + guard tautkan impor ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 29,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'guard_tautkan_impor', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
        and p.prosrc like '%guard_tautkan_impor_0029%'
        and p.prosrc like '%pasangan tidak cocok%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090030_guard_op_racun_umum.sql =====
-- F-06/F-07 lanjutan: op umum (terapkan_op) hanya menangkap
-- unique_violation dan op transaksi meng-cast payload di DECLARE.
-- Payload tidak valid deterministik (total utang <= 0, jenis kategori
-- salah, batas budget negatif, jumlah/tanggal/akun_id bukan formatnya)
-- meledak sebagai exception, sync_ops ikut rollback, dan klien me-retry
-- op yang sama selamanya sehingga antrean outbox macet di belakangnya
-- (pola op racun yang sama seperti 0027 untuk bayar/pindah). Kini
-- kegagalan deterministik itu menjadi tidak_valid tersimpan di
-- sync_ops; retry idempoten mengembalikan hasil yang sama.
-- Isi kedua fungsi sama dengan 0026/0025 + handler.

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi not in ('insert','update','delete') then
    raise exception 'op tidak diizinkan';
  end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;


  -- guard_baris_aktif_0022: update/delete hanya baris aktif.
  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    -- guard_op_racun_umum_0030: kategori_id bukan uuid = tidak_valid,
    -- bukan exception cast sebelum blok exception di bawah.
    if nullif(p_payload->>'kategori_id','') is not null
       and (p_payload->>'kategori_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version and deleted_at is null for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        elsif (p_payload->>'total')::bigint is null or (p_payload->>'total')::bigint <= 0 then
          -- guard_total_utang_0026: total tidak valid = tidak_valid,
          -- bukan exception check-constraint yang meracuni antrean op.
          v_hasil := '{"status":"tidak_valid","alasan":"total_tidak_valid"}'::jsonb;
        elsif (p_payload->>'total')::bigint < (v_old_total - v_old_sisa) then
          -- guard_total_utang_0026: total di bawah yang sudah terbayar
          -- akan meng-clamp sisa ke 0/Lunas dan menyembunyikan kelebihan
          -- bayar; jadikan konflik manual. Total = terbayar tetap lunas.
          v_hasil := '{"status":"konflik","alasan":"total_di_bawah_terbayar"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4 and t.deleted_at is null',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    -- guard_op_racun_umum_0030: payload tidak valid deterministik
    -- (total<=0, jenis/arah salah, batas negatif, cast gagal) menjadi
    -- tidak_valid tersimpan, bukan exception yang di-retry selamanya.
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

create or replace function public.terapkan_op_transaksi(
  p_op_id uuid, p_id uuid, p_base_version int, p_data jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_old public.transaksi%rowtype;
  v_jenis text;
  v_jumlah bigint;
  v_akun uuid;
  v_kategori uuid;
  v_deleted boolean;
  v_ref_struk text := nullif(btrim(left(coalesce(p_data->>'ref_struk',''), 40)), '');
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

  begin
  -- guard_op_racun_umum_0030: cast payload di dalam blok exception;
  -- jumlah/akun/tanggal/jam tidak valid = tidak_valid tersimpan,
  -- bukan exception yang menggagalkan sync_ops dan meracuni antrean.
  v_jenis := p_data->>'jenis';
  v_jumlah := (p_data->>'jumlah')::bigint;
  v_akun := nullif(p_data->>'akun_id','')::uuid;
  v_kategori := nullif(p_data->>'kategori_id','')::uuid;
  v_deleted := coalesce((p_data->>'deleted')::boolean, false);
  if v_jenis not in ('pemasukan','pengeluaran') or v_jumlah is null or v_jumlah <= 0 or v_akun is null then
    v_hasil := '{"status":"tidak_valid"}'::jsonb;
  elsif not exists (select 1 from akun where id = v_akun and user_id = v_uid and deleted_at is null)
     or (v_kategori is not null and not exists (
       select 1 from kategori where id = v_kategori and user_id = v_uid and deleted_at is null)) then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif p_base_version = 0 then
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,ref_struk,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), v_ref_struk, case when v_deleted then now() end)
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
    elsif v_old.deleted_at is not null then
      -- guard_transaksi_aktif_0023: transaksi terhapus tidak bisa
      -- diedit (menghidupkan lagi + saldo dobel) atau dihapus ulang.
      v_hasil := '{"status":"konflik","alasan":"transaksi_sudah_terhapus"}'::jsonb;
    elsif v_old.pembayaran_utang_id is not null or v_old.jenis = 'pindah' then
      -- Baris multi-tabel: edit/hapus hanya lewat RPC khusus
      -- (hapus_pembayaran_utang / hapus_pindah_saldo), bukan op umum.
      v_hasil := '{"status":"konflik"}'::jsonb;
    elsif v_old.utang_id is not null then
      -- guard_utang_tertaut_0025: transaksi tertaut utang tanpa tautan
      -- pembayaran (impor belum tertaut) tidak boleh diedit/dihapus op
      -- umum; sisa utang tidak disesuaikan sehingga drift diam-diam.
      v_hasil := '{"status":"konflik","alasan":"transaksi_tertaut_utang"}'::jsonb;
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
        catatan = coalesce(p_data->>'catatan', catatan), ref_struk = v_ref_struk,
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
  exception when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;

-- Penanda naik ke 30: buktikan guard op racun umum ada di kedua op.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 30,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'guard_tautkan_impor', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
        and p.prosrc like '%guard_tautkan_impor_0029%'
        and p.prosrc like '%pasangan tidak cocok%'
    ),
    'guard_op_racun_umum',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%guard_op_racun_umum_0030%'
          and p.prosrc like '%payload_tidak_valid%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
          and p.prosrc like '%guard_op_racun_umum_0030%'
      ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090031_guard_op_tidak_diizinkan.sql =====
-- F-06 lanjutan: terapkan_op menolak tabel/operasi di luar allowlist
-- dengan raise exception SEBELUM ledger sync_ops dicatat. PostgREST
-- memetakannya ke HTTP 400 kode P0001, yang sengaja TIDAK dikenal klien
-- sebagai galat deterministik (P0001 juga dipakai 'tidak login'), jadi
-- op rusak itu di-retry selamanya dan memacetkan antrean outbox di
-- belakangnya. Payload bukan objek JSON (array/string) juga meledak di
-- jsonb_object_keys sebelum blok exception. Kini keduanya menjadi
-- tidak_valid tersimpan di sync_ops sesudah ledger dicatat; retry
-- idempoten mengembalikan hasil yang sama dan antrean lanjut.
-- Isi terapkan_op sama dengan 0030 + guard ini; penanda naik ke 31.

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;

  -- guard_op_tidak_diizinkan_0031: tabel/operasi di luar allowlist atau
  -- payload bukan objek JSON = tidak_valid tersimpan, bukan raise P0001
  -- yang di-retry klien selamanya dan memacetkan antrean.
  if p_tabel is null or p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi is null or p_operasi not in ('insert','update','delete')
     or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    v_hasil := '{"status":"tidak_valid","alasan":"op_tidak_diizinkan"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
  end if;


  -- guard_baris_aktif_0022: update/delete hanya baris aktif.
  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    -- guard_op_racun_umum_0030: kategori_id bukan uuid = tidak_valid,
    -- bukan exception cast sebelum blok exception di bawah.
    if nullif(p_payload->>'kategori_id','') is not null
       and (p_payload->>'kategori_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version and deleted_at is null for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        elsif (p_payload->>'total')::bigint is null or (p_payload->>'total')::bigint <= 0 then
          -- guard_total_utang_0026: total tidak valid = tidak_valid,
          -- bukan exception check-constraint yang meracuni antrean op.
          v_hasil := '{"status":"tidak_valid","alasan":"total_tidak_valid"}'::jsonb;
        elsif (p_payload->>'total')::bigint < (v_old_total - v_old_sisa) then
          -- guard_total_utang_0026: total di bawah yang sudah terbayar
          -- akan meng-clamp sisa ke 0/Lunas dan menyembunyikan kelebihan
          -- bayar; jadikan konflik manual. Total = terbayar tetap lunas.
          v_hasil := '{"status":"konflik","alasan":"total_di_bawah_terbayar"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4 and t.deleted_at is null',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    -- guard_op_racun_umum_0030: payload tidak valid deterministik
    -- (total<=0, jenis/arah salah, batas negatif, cast gagal) menjadi
    -- tidak_valid tersimpan, bukan exception yang di-retry selamanya.
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

-- Penanda naik ke 31: buktikan guard op tidak diizinkan ada di terapkan_op.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 31,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'guard_tautkan_impor', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
        and p.prosrc like '%guard_tautkan_impor_0029%'
        and p.prosrc like '%pasangan tidak cocok%'
    ),
    'guard_op_racun_umum',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%guard_op_racun_umum_0030%'
          and p.prosrc like '%payload_tidak_valid%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
          and p.prosrc like '%guard_op_racun_umum_0030%'
      ),
    'guard_op_tidak_diizinkan', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_op_tidak_diizinkan_0031%'
        and p.prosrc like '%op_tidak_diizinkan%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090032_impor_ulang_rekening.sql =====
-- Impor ulang pilihan rekening eksplisit (preview BackupModal): baris lama
-- hasil impor sebelumnya dipertahankan ignore-duplicates, jadi akun_id
-- pasangan pembayaran-transaksi dan saldo_awal turunan pilihan user tidak
-- pernah sampai server; tautkan_pembayaran_impor lalu raise P0001
-- 'pasangan tidak cocok'. impor_baris kini memperbarui HANYA tiga kolom
-- itu pada konflik id milik pemanggil sendiri (impor_ulang_rekening_0032);
-- kolom lain tetap ignore-duplicates. Saldo cache dibangun ulang sesudah
-- impor oleh rebuild_saldo_cache seperti sebelumnya.

create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  -- impor_ulang_rekening_0032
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
    on conflict (id) do update set saldo_awal = excluded.saldo_awal
      where public.akun.user_id = v_uid
        and public.akun.saldo_awal is distinct from excluded.saldo_awal;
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
    on conflict (id) do update set akun_id = excluded.akun_id
      where public.transaksi.user_id = v_uid
        and public.transaksi.akun_id is distinct from excluded.akun_id;
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict (id) do update set akun_id = excluded.akun_id
      where public.pembayaran_utang.user_id = v_uid
        and public.pembayaran_utang.akun_id is distinct from excluded.akun_id;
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

-- Penanda naik ke 32: buktikan impor ulang rekening ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 32,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'guard_tautkan_impor', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
        and p.prosrc like '%guard_tautkan_impor_0029%'
        and p.prosrc like '%pasangan tidak cocok%'
    ),
    'guard_op_racun_umum',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%guard_op_racun_umum_0030%'
          and p.prosrc like '%payload_tidak_valid%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
          and p.prosrc like '%guard_op_racun_umum_0030%'
      ),
    'guard_op_tidak_diizinkan', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_op_tidak_diizinkan_0031%'
        and p.prosrc like '%op_tidak_diizinkan%'
    ),
    'impor_ulang_rekening', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_rekening_0032%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090033_impor_ulang_pindah.sql =====
-- Impor ulang pindah saldo lama: pemetaan impor awal belum kenal jenis
-- 'pindah saldo', jadi baris pindah tersimpan pengeluaran + akun pertama.
-- Impor ulang 0032 hanya memperbarui akun_id (= null untuk pindah), yang
-- melanggar transaksi_check pada baris pengeluaran lama (23514).
-- impor_baris kini mengoreksi jenis/akun_id/dari_id/ke_id sekalian pada
-- konflik id milik pemanggil sendiri (impor_ulang_pindah_0033, tetap
-- memuat impor_ulang_rekening_0032); kolom lain tetap ignore-duplicates.

create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  -- impor_ulang_rekening_0032 impor_ulang_pindah_0033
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
    on conflict (id) do update set saldo_awal = excluded.saldo_awal
      where public.akun.user_id = v_uid
        and public.akun.saldo_awal is distinct from excluded.saldo_awal;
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
    on conflict (id) do update set jenis = excluded.jenis,
        akun_id = excluded.akun_id, dari_id = excluded.dari_id,
        ke_id = excluded.ke_id
      where public.transaksi.user_id = v_uid
        and (public.transaksi.jenis is distinct from excluded.jenis
          or public.transaksi.akun_id is distinct from excluded.akun_id
          or public.transaksi.dari_id is distinct from excluded.dari_id
          or public.transaksi.ke_id is distinct from excluded.ke_id);
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict (id) do update set akun_id = excluded.akun_id
      where public.pembayaran_utang.user_id = v_uid
        and public.pembayaran_utang.akun_id is distinct from excluded.akun_id;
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

-- Penanda naik ke 33: buktikan impor ulang pindah ada.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 33,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'guard_tautkan_impor', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
        and p.prosrc like '%guard_tautkan_impor_0029%'
        and p.prosrc like '%pasangan tidak cocok%'
    ),
    'guard_op_racun_umum',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%guard_op_racun_umum_0030%'
          and p.prosrc like '%payload_tidak_valid%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
          and p.prosrc like '%guard_op_racun_umum_0030%'
      ),
    'guard_op_tidak_diizinkan', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_op_tidak_diizinkan_0031%'
        and p.prosrc like '%op_tidak_diizinkan%'
    ),
    'impor_ulang_rekening', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_rekening_0032%'
    ),
    'impor_ulang_pindah', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_pindah_0033%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090034_audit_purge_batas_op.sql =====
-- Pengerasan 0034 (BELUM terpasang produksi sampai dashboard apply):
-- audit append-only, purge soft-delete >=90 hari, batas op per user.
-- Gerbang klien tetap 33 agar aplikasi live tidak terkunci sebelum apply.

create table if not exists public.audit_keamanan (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  aksi text not null check (aksi in ('hapus_semua_data','purge_soft_delete','hapus_akun')),
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) <= 4096),
  created_at timestamptz not null default now()
);
create index if not exists audit_keamanan_user_created_idx
  on public.audit_keamanan (user_id, created_at desc);
alter table public.audit_keamanan enable row level security;
alter table public.audit_keamanan force row level security;
drop policy if exists audit_keamanan_select on public.audit_keamanan;
create policy audit_keamanan_select on public.audit_keamanan
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.audit_keamanan from public, anon, authenticated;
grant select on table public.audit_keamanan to authenticated;

create index if not exists sync_ops_user_created_idx
  on public.sync_ops (user_id, created_at desc);
create or replace function public._batas_op()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- 300 op/menit/user: jauh di atas pemakaian manusia/outbox normal,
  -- menahan loop klien rusak dan penyalahgunaan RPC terautentikasi.
  if (select count(*) from public.sync_ops
      where user_id = new.user_id and created_at > now() - interval '1 minute') >= 300 then
    raise exception 'BATAS_OP: terlalu banyak operasi, coba lagi sebentar';
  end if;
  return new;
end $$;
revoke all on function public._batas_op() from public, anon, authenticated;
drop trigger if exists sync_ops_batas_op on public.sync_ops;
create trigger sync_ops_batas_op before insert on public.sync_ops
  for each row execute function public._batas_op();

create or replace function public.purge_soft_delete(p_hari int default 90)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_batas timestamptz;
  v_total int := 0;
  v_n int;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_hari is null or p_hari < 90 or p_hari > 3650 then
    raise exception 'retensi purge harus 90..3650 hari';
  end if;
  v_batas := now() - make_interval(days => p_hari);
  update public.transaksi set pembayaran_utang_id = null
    where user_id = v_uid and deleted_at < v_batas and pembayaran_utang_id is not null;
  delete from public.mutasi_log where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.pembayaran_utang where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.transaksi where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.budget where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.utang u where u.user_id = v_uid and u.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t where t.utang_id = u.id)
    and not exists (select 1 from public.pembayaran_utang p where p.utang_id = u.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.kategori k where k.user_id = v_uid and k.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t where t.kategori_id = k.id)
    and not exists (select 1 from public.budget b where b.kategori_id = k.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.akun a where a.user_id = v_uid and a.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t
      where t.akun_id = a.id or t.dari_id = a.id or t.ke_id = a.id)
    and not exists (select 1 from public.pembayaran_utang p where p.akun_id = a.id)
    and not exists (select 1 from public.mutasi_log m where m.akun_id = a.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  insert into public.audit_keamanan (user_id, aksi, detail)
    values (v_uid, 'purge_soft_delete', jsonb_build_object('hari', p_hari, 'total', v_total));
  return jsonb_build_object('status','ok','total',v_total,'retensi_hari',p_hari);
end $$;
revoke all on function public.purge_soft_delete(int) from public, anon;
grant execute on function public.purge_soft_delete(int) to authenticated;

-- hapus_semua_data 0008 + jejak audit yang tidak ikut terhapus.
create or replace function public.hapus_semua_data(p_konfirmasi text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_per jsonb := '{}'::jsonb;
  v_n int;
  v_total int := 0;
  v_tabel text;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_konfirmasi is distinct from 'HAPUS SEMUA' then
    raise exception 'konfirmasi tidak cocok';
  end if;
  update public.transaksi set pembayaran_utang_id = null
    where user_id = v_uid and pembayaran_utang_id is not null;
  foreach v_tabel in array array[
    'mutasi_log','pembayaran_utang','transaksi','budget',
    'utang','kategori','akun','sync_ops'
  ] loop
    execute format('delete from public.%I where user_id = $1', v_tabel) using v_uid;
    get diagnostics v_n = row_count;
    v_per := v_per || jsonb_build_object(v_tabel, v_n);
    v_total := v_total + v_n;
  end loop;
  insert into public.audit_keamanan (user_id, aksi, detail)
    values (v_uid, 'hapus_semua_data', jsonb_build_object('total', v_total));
  return jsonb_build_object('status', 'ok', 'total', v_total, 'per_tabel', v_per);
end $$;
revoke all on function public.hapus_semua_data(text) from public, anon;
grant execute on function public.hapus_semua_data(text) to authenticated;

-- ===== 202612090035_jam_bayar_cicilan.sql =====
-- 0035: jam pilihan bayar utang/cicilan/piutang + catatan cicilan benar.
alter table public.pembayaran_utang add column if not exists jam time not null default '00:00';

drop function if exists public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int);
create function public.bayar_utang(
  p_pembayaran_id uuid, p_transaksi_id uuid, p_utang_id uuid,
  p_akun_id uuid, p_kategori_id uuid,
  p_jumlah bigint, p_kredit bigint, p_tanggal date,
  p_base_version int default null, p_jam time default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_utang public.utang%rowtype;
  v_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  -- guard_op_racun_0027: semua kegagalan deterministik = status, bukan exception.
  if p_jumlah is null or p_kredit is null or p_tanggal is null
     or p_jumlah <= 0 or p_kredit < p_jumlah then
    return jsonb_build_object('status','tidak_valid','alasan','nominal_tidak_valid');
  end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id and user_id = v_uid) then
    return jsonb_build_object('status','duplikat');
  end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id)
     or exists (select 1 from transaksi where id = p_transaksi_id) then
    return jsonb_build_object('status','konflik','alasan','id_sudah_dipakai');
  end if;
  select * into v_utang from utang
    where id = p_utang_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    return jsonb_build_object('status','tidak_ditemukan','alasan','utang_tidak_aktif');
  end if;
  if p_base_version is not null and v_utang.version <> p_base_version then
    return jsonb_build_object('status','konflik','version_server',v_utang.version);
  end if;
  if p_kredit > v_utang.sisa_cache then
    return jsonb_build_object('status','konflik','alasan','kredit_melebihi_sisa','sisa_server',v_utang.sisa_cache);
  end if;
  perform 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    return jsonb_build_object('status','tidak_ditemukan','alasan','akun_tidak_aktif');
  end if;
  if p_kategori_id is not null and not exists (
    select 1 from kategori where id = p_kategori_id and user_id = v_uid and deleted_at is null) then
    return jsonb_build_object('status','tidak_ditemukan','alasan','kategori_tidak_aktif');
  end if;
  v_sisa := v_utang.sisa_cache - p_kredit;
  insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,utang_id,pembayaran_utang_id,tanggal,jam,catatan)
    values (p_transaksi_id, v_uid,
      case when v_utang.arah='piutang' then 'pemasukan' else 'pengeluaran' end,
      p_jumlah, p_akun_id, p_kategori_id, p_utang_id, p_pembayaran_id, p_tanggal, coalesce(p_jam,'00:00'::time),
      case when v_utang.arah='piutang' then 'Terima piutang ' when v_utang.tipe='Cicilan' then 'Bayar cicilan ' else 'Bayar utang ' end || v_utang.nama_pihak); -- jam_bayar_cicilan_0035
  insert into pembayaran_utang (id,user_id,utang_id,transaksi_id,akun_id,jumlah,kredit,potongan,tanggal,jam)
    values (p_pembayaran_id, v_uid, p_utang_id, p_transaksi_id, p_akun_id,
      p_jumlah, p_kredit, p_kredit - p_jumlah, p_tanggal, coalesce(p_jam,'00:00'::time));
  update utang set sisa_cache = v_sisa, version = version + 1, updated_at = now(),
    status = case when v_sisa = 0 then 'Lunas' else status end
    where id = p_utang_id;
  update akun set saldo_cache = saldo_cache + case when v_utang.arah='piutang' then p_jumlah else -p_jumlah end,
    version = version + 1, updated_at = now() where id = p_akun_id and user_id = v_uid;
  return jsonb_build_object('status','ok','sisa',v_sisa);
end $$;

revoke all on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int,time) from public, anon;
grant execute on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int,time) to authenticated;


create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 35,
    'jam_bayar_cicilan', exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='bayar_utang' and p.prosrc like '%jam_bayar_cicilan_0035%') and exists (select 1 from information_schema.columns where table_schema='public' and table_name='pembayaran_utang' and column_name='jam'),
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'guard_tautkan_impor', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
        and p.prosrc like '%guard_tautkan_impor_0029%'
        and p.prosrc like '%pasangan tidak cocok%'
    ),
    'guard_op_racun_umum',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%guard_op_racun_umum_0030%'
          and p.prosrc like '%payload_tidak_valid%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
          and p.prosrc like '%guard_op_racun_umum_0030%'
      ),
    'guard_op_tidak_diizinkan', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_op_tidak_diizinkan_0031%'
        and p.prosrc like '%op_tidak_diizinkan%'
    ),
    'impor_ulang_rekening', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_rekening_0032%'
    ),
    'impor_ulang_pindah', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_pindah_0033%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090036_guard_saldo_tidak_minus.sql =====
-- 0036: op baru (pengeluaran/pindah/bayar/koreksi) tidak boleh membuat
-- saldo minus. Impor historis (impor_baris) sengaja tidak diguard.

create or replace function public.terapkan_op_transaksi(
  p_op_id uuid, p_id uuid, p_base_version int, p_data jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_old public.transaksi%rowtype;
  v_jenis text;
  v_jumlah bigint;
  v_akun uuid;
  v_kategori uuid;
  v_deleted boolean;
  v_saldo bigint;
  v_delta bigint;
  v_ref_struk text := nullif(btrim(left(coalesce(p_data->>'ref_struk',''), 40)), '');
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

  begin
  -- guard_op_racun_umum_0030: cast payload di dalam blok exception;
  -- jumlah/akun/tanggal/jam tidak valid = tidak_valid tersimpan,
  -- bukan exception yang menggagalkan sync_ops dan meracuni antrean.
  v_jenis := p_data->>'jenis';
  v_jumlah := (p_data->>'jumlah')::bigint;
  v_akun := nullif(p_data->>'akun_id','')::uuid;
  v_kategori := nullif(p_data->>'kategori_id','')::uuid;
  v_deleted := coalesce((p_data->>'deleted')::boolean, false);
  if v_jenis not in ('pemasukan','pengeluaran') or v_jumlah is null or v_jumlah <= 0 or v_akun is null then
    v_hasil := '{"status":"tidak_valid"}'::jsonb;
  elsif not exists (select 1 from akun where id = v_akun and user_id = v_uid and deleted_at is null)
     or (v_kategori is not null and not exists (
       select 1 from kategori where id = v_kategori and user_id = v_uid and deleted_at is null)) then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif p_base_version = 0 and not v_deleted and v_jenis = 'pengeluaran'
     and (select saldo_cache from akun where id = v_akun and user_id = v_uid for update) < v_jumlah then
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb; -- guard_saldo_tidak_minus_0036
  elsif p_base_version = 0 then
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,ref_struk,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), v_ref_struk, case when v_deleted then now() end)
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
    elsif v_old.deleted_at is not null then
      -- guard_transaksi_aktif_0023: transaksi terhapus tidak bisa
      -- diedit (menghidupkan lagi + saldo dobel) atau dihapus ulang.
      v_hasil := '{"status":"konflik","alasan":"transaksi_sudah_terhapus"}'::jsonb;
    elsif v_old.pembayaran_utang_id is not null or v_old.jenis = 'pindah' then
      -- Baris multi-tabel: edit/hapus hanya lewat RPC khusus
      -- (hapus_pembayaran_utang / hapus_pindah_saldo), bukan op umum.
      v_hasil := '{"status":"konflik"}'::jsonb;
    elsif v_old.utang_id is not null then
      -- guard_utang_tertaut_0025: transaksi tertaut utang tanpa tautan
      -- pembayaran (impor belum tertaut) tidak boleh diedit/dihapus op
      -- umum; sisa utang tidak disesuaikan sehingga drift diam-diam.
      v_hasil := '{"status":"konflik","alasan":"transaksi_tertaut_utang"}'::jsonb;
    else
      -- Kunci akun lama+baru urutan tetap untuk mencegah deadlock.
      perform 1 from akun where id in (v_old.akun_id, v_akun) and user_id = v_uid order by id for update;
      -- guard_saldo_tidak_minus_0036: delta bersih per rekening (edit
      -- memperhitungkan nominal lama) tidak boleh membuat saldo minus.
      v_delta := (case when v_deleted then 0 else public._delta_transaksi(v_jenis, v_jumlah) end)
        - (case when v_old.akun_id = v_akun then public._delta_transaksi(v_old.jenis, v_old.jumlah) else 0 end);
      select saldo_cache into v_saldo from akun where id = v_akun and user_id = v_uid;
      if (v_delta < 0 and v_saldo + v_delta < 0)
         or (v_old.akun_id is distinct from v_akun
             and -public._delta_transaksi(v_old.jenis, v_old.jumlah) < 0
             and (select saldo_cache from akun where id = v_old.akun_id and user_id = v_uid)
                 - public._delta_transaksi(v_old.jenis, v_old.jumlah) < 0) then
        v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
        update sync_ops set hasil = v_hasil where op_id = p_op_id;
        return v_hasil;
      end if;
      if v_old.deleted_at is null and v_old.akun_id is not null then
        update akun set saldo_cache = saldo_cache - public._delta_transaksi(v_old.jenis, v_old.jumlah),
          version = version + 1, updated_at = now() where id = v_old.akun_id and user_id = v_uid;
      end if;
      update transaksi set jenis = v_jenis, jumlah = v_jumlah, akun_id = v_akun,
        kategori_id = v_kategori, tanggal = (p_data->>'tanggal')::date,
        jam = coalesce(nullif(p_data->>'jam','')::time, jam),
        catatan = coalesce(p_data->>'catatan', catatan), ref_struk = v_ref_struk,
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
  exception when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;

create or replace function public.pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_dari_id uuid, p_ke_id uuid,
  p_jumlah bigint, p_tanggal date, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_saldo bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return case when v_hasil->>'status' = 'ok'
      then v_hasil || '{"status":"duplikat"}'::jsonb else coalesce(v_hasil,'{"status":"duplikat"}'::jsonb) end;
  end if;
  -- guard_op_racun_0027: nominal/akun sama = tidak_valid tercatat di ledger.
  if p_jumlah is null or p_tanggal is null or p_jumlah <= 0
     or p_dari_id is null or p_ke_id is null or p_dari_id = p_ke_id then
    v_hasil := '{"status":"tidak_valid","alasan":"pindah_tidak_valid"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
  end if;
  perform 1 from akun where id in (p_dari_id, p_ke_id)
    and user_id = v_uid and deleted_at is null order by id for update;
  get diagnostics v_baris = row_count;
  if v_baris <> 2 then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif (select saldo_cache from akun where id = p_dari_id) < p_jumlah then
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb; -- guard_saldo_tidak_minus_0036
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

revoke all on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text) from public, anon;
grant execute on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text) to authenticated;

create or replace function public.bayar_utang(
  p_pembayaran_id uuid, p_transaksi_id uuid, p_utang_id uuid,
  p_akun_id uuid, p_kategori_id uuid,
  p_jumlah bigint, p_kredit bigint, p_tanggal date,
  p_base_version int default null, p_jam time default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_utang public.utang%rowtype;
  v_sisa bigint;
  v_saldo bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  -- guard_op_racun_0027: semua kegagalan deterministik = status, bukan exception.
  if p_jumlah is null or p_kredit is null or p_tanggal is null
     or p_jumlah <= 0 or p_kredit < p_jumlah then
    return jsonb_build_object('status','tidak_valid','alasan','nominal_tidak_valid');
  end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id and user_id = v_uid) then
    return jsonb_build_object('status','duplikat');
  end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id)
     or exists (select 1 from transaksi where id = p_transaksi_id) then
    return jsonb_build_object('status','konflik','alasan','id_sudah_dipakai');
  end if;
  select * into v_utang from utang
    where id = p_utang_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    return jsonb_build_object('status','tidak_ditemukan','alasan','utang_tidak_aktif');
  end if;
  if p_base_version is not null and v_utang.version <> p_base_version then
    return jsonb_build_object('status','konflik','version_server',v_utang.version);
  end if;
  if p_kredit > v_utang.sisa_cache then
    return jsonb_build_object('status','konflik','alasan','kredit_melebihi_sisa','sisa_server',v_utang.sisa_cache);
  end if;
  select saldo_cache into v_saldo from akun where id = p_akun_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    return jsonb_build_object('status','tidak_ditemukan','alasan','akun_tidak_aktif');
  end if;
  if p_kategori_id is not null and not exists (
    select 1 from kategori where id = p_kategori_id and user_id = v_uid and deleted_at is null) then
    return jsonb_build_object('status','tidak_ditemukan','alasan','kategori_tidak_aktif');
  end if;
  if v_utang.arah <> 'piutang' and v_saldo < p_jumlah then
    return jsonb_build_object('status','tidak_valid','alasan','saldo_tidak_mencukupi'); -- guard_saldo_tidak_minus_0036
  end if;
  v_sisa := v_utang.sisa_cache - p_kredit;
  insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,utang_id,pembayaran_utang_id,tanggal,jam,catatan)
    values (p_transaksi_id, v_uid,
      case when v_utang.arah='piutang' then 'pemasukan' else 'pengeluaran' end,
      p_jumlah, p_akun_id, p_kategori_id, p_utang_id, p_pembayaran_id, p_tanggal, coalesce(p_jam,'00:00'::time),
      case when v_utang.arah='piutang' then 'Terima piutang ' when v_utang.tipe='Cicilan' then 'Bayar cicilan ' else 'Bayar utang ' end || v_utang.nama_pihak); -- jam_bayar_cicilan_0035
  insert into pembayaran_utang (id,user_id,utang_id,transaksi_id,akun_id,jumlah,kredit,potongan,tanggal,jam)
    values (p_pembayaran_id, v_uid, p_utang_id, p_transaksi_id, p_akun_id,
      p_jumlah, p_kredit, p_kredit - p_jumlah, p_tanggal, coalesce(p_jam,'00:00'::time));
  update utang set sisa_cache = v_sisa, version = version + 1, updated_at = now(),
    status = case when v_sisa = 0 then 'Lunas' else status end
    where id = p_utang_id;
  update akun set saldo_cache = saldo_cache + case when v_utang.arah='piutang' then p_jumlah else -p_jumlah end,
    version = version + 1, updated_at = now() where id = p_akun_id and user_id = v_uid;
  return jsonb_build_object('status','ok','sisa',v_sisa);
end $$;

revoke all on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int,time) from public, anon;
grant execute on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int,time) to authenticated;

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
  -- guard_hapus_khusus_0028: saldo null = tidak_valid, bukan exception.
  if p_saldo_baru is null or p_saldo_baru < 0 then -- guard_saldo_tidak_minus_0036
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_valid"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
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

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 36,
    'guard_saldo_tidak_minus', exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('terapkan_op_transaksi','pindah_saldo','bayar_utang','koreksi_saldo') and p.prosrc like '%guard_saldo_tidak_minus_0036%' group by () having count(distinct p.proname)=4),
    'jam_bayar_cicilan', exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='bayar_utang' and p.prosrc like '%jam_bayar_cicilan_0035%') and exists (select 1 from information_schema.columns where table_schema='public' and table_name='pembayaran_utang' and column_name='jam'),
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'guard_tautkan_impor', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
        and p.prosrc like '%guard_tautkan_impor_0029%'
        and p.prosrc like '%pasangan tidak cocok%'
    ),
    'guard_op_racun_umum',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%guard_op_racun_umum_0030%'
          and p.prosrc like '%payload_tidak_valid%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
          and p.prosrc like '%guard_op_racun_umum_0030%'
      ),
    'guard_op_tidak_diizinkan', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_op_tidak_diizinkan_0031%'
        and p.prosrc like '%op_tidak_diizinkan%'
    ),
    'impor_ulang_rekening', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_rekening_0032%'
    ),
    'impor_ulang_pindah', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_pindah_0033%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;

-- ===== 202612090037_batch_ops.sql =====
-- 0037: batch op outbox (transaksi + umum) dalam satu RTT.
-- Uji beban 10 Des 2026: push sekuensial 300 op @ RTT 200ms = 60 detik.
-- Tiap op tetap lewat RPC existing (idempotensi, konflik base_version,
-- guard saldo, batas 300 op/menit sync_ops) dalam subtransaksi sendiri:
-- satu op gagal/konflik tidak menggagalkan op lain, urutan dipertahankan.
-- Op khusus (bayar/pindah/koreksi/hapus) tetap RPC sendiri di klien.
-- Gerbang klien TIDAK naik: batch opsional, klien fallback sekuensial
-- bila RPC ini belum terpasang (404).

create or replace function public.terapkan_ops_batch(p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_op jsonb;
  v_hasil jsonb;
  v_semua jsonb := '[]'::jsonb;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' then
    raise exception 'p_ops harus array';
  end if;
  if jsonb_array_length(p_ops) > 100 then
    raise exception 'batch maksimal 100 op';
  end if;
  for v_op in select value from jsonb_array_elements(p_ops) loop
    begin
      if v_op->>'tipe' = 'transaksi' then
        v_hasil := public.terapkan_op_transaksi(
          (v_op->>'op_id')::uuid, (v_op->>'id')::uuid,
          coalesce((v_op->>'base_version')::int, 0),
          coalesce(v_op->'data', '{}'::jsonb), v_op->>'device_id');
      elsif v_op->>'tipe' = 'umum' then
        v_hasil := public.terapkan_op(
          (v_op->>'op_id')::uuid, v_op->>'tabel', v_op->>'operasi',
          (v_op->>'id')::uuid, coalesce((v_op->>'base_version')::int, 0),
          coalesce(v_op->'data', '{}'::jsonb), v_op->>'device_id');
      else
        v_hasil := '{"status":"tidak_valid","alasan":"tipe_tidak_didukung_batch"}'::jsonb;
      end if;
    exception when others then
      if sqlerrm like 'BATAS_OP%' then
        v_hasil := '{"status":"proses","alasan":"batas_op"}'::jsonb;
      else
        v_hasil := jsonb_build_object('status', 'tidak_valid',
          'alasan', 'exception_batch', 'kode', sqlstate);
      end if;
    end;
    v_semua := v_semua || jsonb_build_array(
      jsonb_build_object('op_id', v_op->>'op_id') || coalesce(v_hasil, '{"status":"tidak_valid"}'::jsonb));
  end loop;
  return jsonb_build_object('hasil', v_semua);
end $$;
revoke all on function public.terapkan_ops_batch(jsonb) from public, anon;
grant execute on function public.terapkan_ops_batch(jsonb) to authenticated;

-- ===== 202612090038_hapus_khusus_tuntas.sql =====
-- 0038: hapus khusus tuntas. Guard 0024/0028 mengembalikan konflik
-- deterministik (pembayaran_sudah_terhapus / utang_sudah_terhapus /
-- akun_tidak_aktif) yang tidak pernah bisa selesai lewat "pakai versi
-- saya": op antre ulang bentrok lagi selamanya dan kartu konflik
-- kembali identik tanpa pesan (bug Boss 10 Des 2026 20:31). Kini
-- penghapusan diselesaikan tepat sekali tanpa memulihkan cache dobel:
-- pembayaran sudah terhapus -> transaksi pasangan saja yang dihapus,
-- cache tidak disentuh; utang/akun soft-delete -> cache baris itu tetap
-- disesuaikan (konsisten bila dipulihkan/rekonsiliasi); baris pasangan
-- hilang -> yang ada disesuaikan/dihapus; transaksi target tidak ada
-- -> duplikat (tujuan hapus tercapai). Tautan tidak cocok tetap konflik.

create or replace function public.hapus_pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid for update;
  if not found then
    -- hapus_khusus_tuntas_0038: target sudah tidak ada = tujuan tercapai.
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif v_tx.jenis <> 'pindah' then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    -- guard_hapus_khusus_0028 diteruskan 0038: akun pasangan yang
    -- soft-delete tetap disesuaikan cache-nya; akun hilang dilewati.
    update akun set saldo_cache = saldo_cache + v_tx.jumlah,
      version = version + 1, updated_at = now()
      where id = v_tx.dari_id and user_id = v_uid;
    update akun set saldo_cache = saldo_cache - v_tx.jumlah,
      version = version + 1, updated_at = now()
      where id = v_tx.ke_id and user_id = v_uid;
    update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
      where id = p_transaksi_id;
    v_hasil := jsonb_build_object('status','ok','version',v_tx.version + 1);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.hapus_pindah_saldo(uuid,uuid,int,text) from public, anon;
grant execute on function public.hapus_pindah_saldo(uuid,uuid,int,text) to authenticated;

create or replace function public.hapus_pembayaran_utang(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
  v_bayar public.pembayaran_utang%rowtype;
  v_utang public.utang%rowtype;
  v_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pembayaran_utang')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid for update;
  if not found then
    -- hapus_khusus_tuntas_0038: target sudah tidak ada = tujuan tercapai.
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif v_tx.pembayaran_utang_id is null then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    select * into v_bayar from pembayaran_utang
      where id = v_tx.pembayaran_utang_id and user_id = v_uid for update;
    select * into v_utang from utang
      where id = v_tx.utang_id and user_id = v_uid for update;
    if v_bayar.id is not null and (
       v_bayar.utang_id is distinct from v_tx.utang_id
       or v_bayar.akun_id is distinct from v_tx.akun_id
       or v_bayar.transaksi_id is distinct from v_tx.id) then
      -- guard_hapus_khusus_0028: tautan pembayaran tidak cocok dengan
      -- transaksi pasangannya (impor tidak konsisten) tetap konflik.
      v_hasil := '{"status":"konflik","alasan":"tautan_tidak_cocok"}'::jsonb;
    elsif v_bayar.id is not null and v_bayar.deleted_at is not null then
      -- guard_pembayaran_aktif_0024 diteruskan 0038
      -- (pembayaran_sudah_terhapus): cache sudah dipulihkan saat
      -- pembayaran dihapus, jadi hanya transaksi pasangan yang
      -- dihapus sekarang; saldo/sisa tidak berubah kedua kalinya.
      update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
        where id = p_transaksi_id;
      v_hasil := jsonb_build_object('status','ok','sisa',v_utang.sisa_cache);
    else
      -- Utang/akun soft-delete atau hilang tidak lagi memblokir:
      -- baris yang ada disesuaikan tepat sekali, lalu pasangan dihapus.
      v_sisa := case when v_utang.id is not null and v_bayar.id is not null
        then least(v_utang.total, v_utang.sisa_cache + v_bayar.kredit)
        else v_utang.sisa_cache end;
      update akun set saldo_cache = saldo_cache
          + case when coalesce(v_utang.arah, case when v_tx.jenis = 'pemasukan' then 'piutang' else 'utang' end) = 'piutang'
              then -coalesce(v_bayar.jumlah, v_tx.jumlah)
              else coalesce(v_bayar.jumlah, v_tx.jumlah) end,
        version = version + 1, updated_at = now()
        where id = v_tx.akun_id and user_id = v_uid;
      if v_utang.id is not null and v_bayar.id is not null then
        update utang set sisa_cache = v_sisa,
          status = case when v_sisa = 0 then 'Lunas' else 'Belum Lunas' end,
          version = version + 1, updated_at = now() where id = v_utang.id;
      end if;
      if v_bayar.id is not null then
        update pembayaran_utang set deleted_at = now(), version = version + 1, updated_at = now()
          where id = v_bayar.id;
      end if;
      update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
        where id = p_transaksi_id;
      v_hasil := jsonb_build_object('status','ok','sisa',v_sisa);
    end if;
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.hapus_pembayaran_utang(uuid,uuid,int,text) from public, anon;
grant execute on function public.hapus_pembayaran_utang(uuid,uuid,int,text) to authenticated;

-- ===== 202612090039_penanda_batch_hapus_tuntas.sql =====
-- 0039: penanda migrasi untuk 0037 (batch op) dan 0038 (hapus khusus
-- tuntas). Kedua migrasi itu tidak memperbarui penanda_migrasi, jadi
-- versi tetap 36 dan uji platform via JWT tidak bisa membuktikan
-- 0037/0038 terpasang di server (celah bukti F-04). Fungsi lama
-- (versi 36) dipertahankan sebagai penanda_migrasi_0036 dan dibungkus,
-- bukan disalin: penanda baru menggabungkan hasil lama dengan versi 39
-- dan dua cek katalog baru. Idempoten: aman dijalankan ulang.

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0036'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0036;
  end if;
end $$;

-- Fungsi internal: hanya dipanggil penanda baru (security definer),
-- tidak boleh dipanggil langsung klien (least privilege).
revoke all on function public.penanda_migrasi_0036() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0036() || jsonb_build_object(
    'versi', 39,
    'batch_ops_0037', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_ops_batch'
    ),
    'hapus_khusus_tuntas_0038', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('hapus_pindah_saldo', 'hapus_pembayaran_utang')
        and p.prosrc like '%hapus_khusus_tuntas_0038%'
      group by () having count(distinct p.proname) = 2
    )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090040_konfirmasi_hapus_baru.sql =====
-- 0040: frasa konfirmasi hapus semua data diganti ke satu frasa baku
-- 'DELETE ALL DATA' untuk kedua bahasa UI (sebelumnya
-- 'HAPUS SEMUA', Indonesia saja — pengguna mode Inggris harus mengetik
-- Bahasa Indonesia). Frasanya pola standar industri ketik-aksi-persis
-- (GitHub/Google): menyebut aksi+objek yang akan terjadi, cukup panjang
-- supaya tidak terketik tanpa sengaja, tanpa tanda baca. Isi hapus_semua_data sama persis dengan 0034
-- (hanya baris auth.uid(), audit append-only tidak ikut terhapus);
-- yang berubah hanya guard konfirmasi + penanda versi 40.
--
-- Keputusan transisi (eksplisit): server menerima KEDUA frasa persis
-- untuk sementara. Alasan: (1) klien PWA lama yang masih ter-cache di
-- perangkat pengguna mengirim 'HAPUS SEMUA' — menolaknya langsung
-- membuat hapus data/hapus akun klien lama gagal tanpa pesan yang bisa
-- mereka perbaiki; (2) Edge Function hapus-akun versi terpasang juga
-- memanggil RPC ini dengan frasa lama. Guard tidak melemah: kedua frasa
-- harus persis sama (tanpa trim, tanpa lipat huruf di server — perilaku
-- lama dipertahankan), sama-sama harus diketik/dikirim dengan sengaja,
-- dan batas keamanannya tetap auth.uid() + grant authenticated saja +
-- audit, bukan kerahasiaan frasanya (frasa tampil di layar).
-- Frasa lama boleh dicabut lewat migrasi berikutnya sesudah: klien
-- dengan frasa baru sudah live cukup lama sampai cache PWA lama wajar
-- habis, DAN Edge Function hapus-akun versi frasa baru terbukti
-- ter-deploy. Sampai itu, jangan cabut.
--
-- Gerbang klien tetap 36 (pola 0034/0039): migrasi ini hanya mengganti
-- isi fungsi, klien lama tetap jalan, dan menaikkan gerbang minimum
-- akan menahan sinkronisasi klien baru sampai migrasi terpasang.
-- Urutan deploy aman: terapkan migrasi ini DULU, lalu deploy Edge
-- Function hapus-akun, lalu klien frasa baru. Bila klien baru terlanjur
-- duluan, akibatnya hanya hapus total ditolak server ('konfirmasi
-- tidak cocok') dan data lokal utuh — sinkronisasi tidak terganggu.
-- Idempoten: aman dijalankan ulang.

create or replace function public.hapus_semua_data(p_konfirmasi text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_per jsonb := '{}'::jsonb;
  v_n int;
  v_total int := 0;
  v_tabel text;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  -- Frasa baku baru + frasa lama masa transisi (lihat kepala migrasi).
  -- is distinct from: null ikut ditolak, perbandingan persis.
  if p_konfirmasi is distinct from 'DELETE ALL DATA'
     and p_konfirmasi is distinct from 'HAPUS SEMUA' then
    raise exception 'konfirmasi tidak cocok';
  end if;
  update public.transaksi set pembayaran_utang_id = null
    where user_id = v_uid and pembayaran_utang_id is not null;
  foreach v_tabel in array array[
    'mutasi_log','pembayaran_utang','transaksi','budget',
    'utang','kategori','akun','sync_ops'
  ] loop
    execute format('delete from public.%I where user_id = $1', v_tabel) using v_uid;
    get diagnostics v_n = row_count;
    v_per := v_per || jsonb_build_object(v_tabel, v_n);
    v_total := v_total + v_n;
  end loop;
  insert into public.audit_keamanan (user_id, aksi, detail)
    values (v_uid, 'hapus_semua_data', jsonb_build_object('total', v_total));
  return jsonb_build_object('status', 'ok', 'total', v_total, 'per_tabel', v_per);
end $$;
revoke all on function public.hapus_semua_data(text) from public, anon;
grant execute on function public.hapus_semua_data(text) to authenticated;

-- Penanda 40 mengikuti pola bungkus 0039: fungsi lama dipertahankan
-- sebagai penanda_migrasi_0039, penanda baru menggabungkan hasil lama
-- dengan versi 40 + cek katalog isi guard hapus_semua_data sungguhan.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0039'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0039;
  end if;
end $$;

-- Fungsi internal: hanya dipanggil penanda baru (security definer),
-- tidak boleh dipanggil langsung klien (least privilege).
revoke all on function public.penanda_migrasi_0039() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0039() || jsonb_build_object(
    'versi', 40,
    'konfirmasi_hapus_0040', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_semua_data'
        and p.prosrc like '%DELETE ALL DATA%'
    )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090041_tanggal_piutang_diberikan.sql =====
-- 0041: tanggal piutang diberikan (Boss 12 Des 2026). Form piutang kini
-- menyediakan "Tanggal diberikan"; sebelumnya piutang yang diberikan
-- kemarin/minggu lalu tercatat seolah hari ini dan umurnya tidak ketahuan.
-- Kolom baru public.utang.tgl_diberikan (date, null untuk utang/cicilan
-- dan piutang lama — tidak dikarang dari created_at). Isi terapkan_op
-- sama dengan 0031 + tgl_diberikan di allowlist/insert/update utang;
-- isi impor_baris sama dengan 0033 + kolom itu di cabang utang, supaya
-- backup yang memuat tanggal diberikan ikut terimpor. Guard lama utuh:
-- payload tanggal rusak menjadi tidak_valid tersimpan (guard 0030),
-- bukan exception yang meracuni antrean.
-- Klien lama aman: tidak mengirim tgl_diberikan, kolom tetap null dan
-- update tanpa field itu tidak mengubahnya. Gerbang klien tetap 36.
-- Urutan deploy: terapkan migrasi ini DULU, baru deploy klien baru —
-- klien baru yang duluan hanya kehilangan tanggalnya di server (field
-- diabaikan allowlist lama), sinkronisasi tidak terganggu.
-- Idempoten: aman dijalankan ulang.

alter table public.utang add column if not exists tgl_diberikan date;

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;

  -- guard_op_tidak_diizinkan_0031: tabel/operasi di luar allowlist atau
  -- payload bukan objek JSON = tidak_valid tersimpan, bukan raise P0001
  -- yang di-retry klien selamanya dan memacetkan antrean.
  if p_tabel is null or p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi is null or p_operasi not in ('insert','update','delete')
     or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    v_hasil := '{"status":"tidak_valid","alasan":"op_tidak_diizinkan"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
  end if;


  -- guard_baris_aktif_0022: update/delete hanya baris aktif.
  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    -- guard_op_racun_umum_0030: kategori_id bukan uuid = tidak_valid,
    -- bukan exception cast sebelum blok exception di bawah.
    if nullif(p_payload->>'kategori_id','') is not null
       and (p_payload->>'kategori_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','tgl_diberikan','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,tgl_diberikan,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, r.tgl_diberikan, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version and deleted_at is null for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        elsif (p_payload->>'total')::bigint is null or (p_payload->>'total')::bigint <= 0 then
          -- guard_total_utang_0026: total tidak valid = tidak_valid,
          -- bukan exception check-constraint yang meracuni antrean op.
          v_hasil := '{"status":"tidak_valid","alasan":"total_tidak_valid"}'::jsonb;
        elsif (p_payload->>'total')::bigint < (v_old_total - v_old_sisa) then
          -- guard_total_utang_0026: total di bawah yang sudah terbayar
          -- akan meng-clamp sisa ke 0/Lunas dan menyembunyikan kelebihan
          -- bayar; jadikan konflik manual. Total = terbayar tetap lunas.
          v_hasil := '{"status":"konflik","alasan":"total_di_bawah_terbayar"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            tgl_diberikan = case when p_payload ? 'tgl_diberikan'
              then nullif(p_payload->>'tgl_diberikan','')::date else tgl_diberikan end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4 and t.deleted_at is null',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    -- guard_op_racun_umum_0030: payload tidak valid deterministik
    -- (total<=0, jenis/arah salah, batas negatif, cast gagal) menjadi
    -- tidak_valid tersimpan, bukan exception yang di-retry selamanya.
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  -- impor_ulang_rekening_0032 impor_ulang_pindah_0033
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
    on conflict (id) do update set saldo_awal = excluded.saldo_awal
      where public.akun.user_id = v_uid
        and public.akun.saldo_awal is distinct from excluded.saldo_awal;
  elsif p_tabel = 'kategori' then
    insert into public.kategori (id, user_id, nama, jenis, deleted_at)
    select id, v_uid, nama, jenis, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'utang' then
    insert into public.utang (id, user_id, nama_pihak, arah, tipe, total,
      sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan, status, deleted_at)
    select id, v_uid, nama_pihak, coalesce(arah, 'utang'), coalesce(tipe, 'Utang'),
      total, sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan,
      coalesce(status, 'Belum Lunas'), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama_pihak text, arah text, tipe text, total bigint,
      sisa_cache bigint, cicilan_per_bulan bigint, tgl_jatuh_tempo date, tgl_diberikan date,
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
    on conflict (id) do update set jenis = excluded.jenis,
        akun_id = excluded.akun_id, dari_id = excluded.dari_id,
        ke_id = excluded.ke_id
      where public.transaksi.user_id = v_uid
        and (public.transaksi.jenis is distinct from excluded.jenis
          or public.transaksi.akun_id is distinct from excluded.akun_id
          or public.transaksi.dari_id is distinct from excluded.dari_id
          or public.transaksi.ke_id is distinct from excluded.ke_id);
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict (id) do update set akun_id = excluded.akun_id
      where public.pembayaran_utang.user_id = v_uid
        and public.pembayaran_utang.akun_id is distinct from excluded.akun_id;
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

-- Penanda naik ke 33: buktikan impor ulang pindah ada.

-- Penanda 41 mengikuti pola bungkus 0040.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0040'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0040;
  end if;
end $$;

revoke all on function public.penanda_migrasi_0040() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0040() || jsonb_build_object(
    'versi', 41,
    'tgl_diberikan_0041', exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'utang'
        and column_name = 'tgl_diberikan'
    ) and exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%tgl_diberikan%'
    )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090042_pulihkan_penanda_bukti.sql =====
-- 0042: pulihkan penanda bukti migrasi yang hilang di produksi.
-- Akar (12 Des 2026): migrasi 0041 diterapkan ke produksi lewat SQL
-- yang disalin manual dan komentar penanda di dalam terapkan_op +
-- impor_baris (guard_baris_aktif_0022, guard_total_utang_0026,
-- guard_op_racun_umum_0030, guard_op_tidak_diizinkan_0031,
-- impor_ulang_rekening_0032, impor_ulang_pindah_0033) ikut hilang.
-- Penanda 0036 memeriksa penanda itu di prosrc, jadi enam field bukti
-- bernilai false dan gerbang klien menahan sinkronisasi walau fungsi
-- sebenarnya utuh. Migrasi ini memasang ulang kedua fungsi PERSIS
-- seperti file 0041 di repo (komentar penanda utuh) + penanda versi
-- 42. Tanpa perubahan perilaku/data. Idempoten.
-- PENTING: terapkan file ini UTUH apa adanya, jangan salin manual.

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;

  -- guard_op_tidak_diizinkan_0031: tabel/operasi di luar allowlist atau
  -- payload bukan objek JSON = tidak_valid tersimpan, bukan raise P0001
  -- yang di-retry klien selamanya dan memacetkan antrean.
  if p_tabel is null or p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi is null or p_operasi not in ('insert','update','delete')
     or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    v_hasil := '{"status":"tidak_valid","alasan":"op_tidak_diizinkan"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
  end if;


  -- guard_baris_aktif_0022: update/delete hanya baris aktif.
  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    -- guard_op_racun_umum_0030: kategori_id bukan uuid = tidak_valid,
    -- bukan exception cast sebelum blok exception di bawah.
    if nullif(p_payload->>'kategori_id','') is not null
       and (p_payload->>'kategori_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','tgl_diberikan','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,tgl_diberikan,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, r.tgl_diberikan, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version and deleted_at is null for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        elsif (p_payload->>'total')::bigint is null or (p_payload->>'total')::bigint <= 0 then
          -- guard_total_utang_0026: total tidak valid = tidak_valid,
          -- bukan exception check-constraint yang meracuni antrean op.
          v_hasil := '{"status":"tidak_valid","alasan":"total_tidak_valid"}'::jsonb;
        elsif (p_payload->>'total')::bigint < (v_old_total - v_old_sisa) then
          -- guard_total_utang_0026: total di bawah yang sudah terbayar
          -- akan meng-clamp sisa ke 0/Lunas dan menyembunyikan kelebihan
          -- bayar; jadikan konflik manual. Total = terbayar tetap lunas.
          v_hasil := '{"status":"konflik","alasan":"total_di_bawah_terbayar"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            tgl_diberikan = case when p_payload ? 'tgl_diberikan'
              then nullif(p_payload->>'tgl_diberikan','')::date else tgl_diberikan end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4 and t.deleted_at is null',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    -- guard_op_racun_umum_0030: payload tidak valid deterministik
    -- (total<=0, jenis/arah salah, batas negatif, cast gagal) menjadi
    -- tidak_valid tersimpan, bukan exception yang di-retry selamanya.
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  -- impor_ulang_rekening_0032 impor_ulang_pindah_0033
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
    on conflict (id) do update set saldo_awal = excluded.saldo_awal
      where public.akun.user_id = v_uid
        and public.akun.saldo_awal is distinct from excluded.saldo_awal;
  elsif p_tabel = 'kategori' then
    insert into public.kategori (id, user_id, nama, jenis, deleted_at)
    select id, v_uid, nama, jenis, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'utang' then
    insert into public.utang (id, user_id, nama_pihak, arah, tipe, total,
      sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan, status, deleted_at)
    select id, v_uid, nama_pihak, coalesce(arah, 'utang'), coalesce(tipe, 'Utang'),
      total, sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan,
      coalesce(status, 'Belum Lunas'), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama_pihak text, arah text, tipe text, total bigint,
      sisa_cache bigint, cicilan_per_bulan bigint, tgl_jatuh_tempo date, tgl_diberikan date,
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
    on conflict (id) do update set jenis = excluded.jenis,
        akun_id = excluded.akun_id, dari_id = excluded.dari_id,
        ke_id = excluded.ke_id
      where public.transaksi.user_id = v_uid
        and (public.transaksi.jenis is distinct from excluded.jenis
          or public.transaksi.akun_id is distinct from excluded.akun_id
          or public.transaksi.dari_id is distinct from excluded.dari_id
          or public.transaksi.ke_id is distinct from excluded.ke_id);
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict (id) do update set akun_id = excluded.akun_id
      where public.pembayaran_utang.user_id = v_uid
        and public.pembayaran_utang.akun_id is distinct from excluded.akun_id;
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

-- Penanda 42 mengikuti pola bungkus 0041.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0041'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0041;
  end if;
end $$;

revoke all on function public.penanda_migrasi_0041() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0041() || jsonb_build_object(
    'versi', 42,
    'penanda_bukti_0042',
      exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%guard_baris_aktif_0022%'
          and p.prosrc like '%guard_total_utang_0026%'
          and p.prosrc like '%guard_op_racun_umum_0030%'
          and p.prosrc like '%guard_op_tidak_diizinkan_0031%')
      and exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'impor_baris'
          and p.prosrc like '%impor_ulang_rekening_0032%'
          and p.prosrc like '%impor_ulang_pindah_0033%')
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090043_investasi.sql =====
-- 0043: Investasi (sub-menu keempat Rekening/Anggaran/Kategori/Investasi).
-- Beli = pindah kantong (pokok arus neraca, bukan pengeluaran), jual =
-- modal kembali (neraca) + untung pemasukan/rugi pengeluaran, fee biaya
-- terpisah, tukar antar-investasi satu operasi atomik (jual asal +
-- beli tujuan; untung/rugi terealisasi saat tukar, tunai hanya bergerak
-- sebesar selisih nilai + fee). Harga sekarang manual pengguna.
-- Baris tunai tetap baris transaksi biasa berpenanda investasi_tipe +
-- investasi_peran supaya saldo/rebuild/rekonsiliasi/riwayat rekening
-- konsisten dan tampilan Transaksi bisa memberi label+ikon+warna khusus
-- tanpa menebak dari catatan/kategori. Gerbang klien naik ke 43:
-- terapkan migrasi ini DULU, baru deploy klien investasi (klien lama
-- gerbang 36 tidak terpengaruh). PENTING: terapkan file UTUH apa adanya,
-- jangan salin manual (pelajaran 0041/0042: komentar penanda hilang).
-- Idempoten untuk DDL; RPC idempoten per op_id (sync_ops).

create table if not exists public.investasi_aset (
  id uuid primary key, user_id uuid not null,
  nama text not null check (char_length(btrim(nama)) between 1 and 60),
  jenis text not null check (jenis in ('emas','reksadana','saham','kripto','lainnya')),
  satuan text not null check (satuan in ('gram','unit','lembar')),
  jumlah numeric(24,8) not null default 0 check (jumlah >= 0),
  modal_total bigint not null default 0 check (modal_total >= 0),
  harga_sekarang bigint not null default 0 check (harga_sekarang >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1,
  check (jumlah > 0 or modal_total = 0)
);
create unique index if not exists investasi_aset_id_user_uidx
  on public.investasi_aset (id, user_id);
create index if not exists investasi_aset_user_deleted_idx
  on public.investasi_aset (user_id, deleted_at);

create table if not exists public.investasi_transaksi (
  id uuid primary key, user_id uuid not null,
  aset_id uuid not null,
  aset_tujuan_id uuid,
  akun_id uuid not null,
  tipe text not null check (tipe in ('beli','jual','tukar')),
  jumlah_satuan numeric(24,8) not null check (jumlah_satuan > 0),
  harga_per_satuan bigint not null check (harga_per_satuan > 0),
  nilai_transaksi bigint not null check (nilai_transaksi > 0),
  jumlah_tujuan numeric(24,8) check (jumlah_tujuan is null or jumlah_tujuan > 0),
  harga_tujuan bigint check (harga_tujuan is null or harga_tujuan > 0),
  nilai_tujuan bigint check (nilai_tujuan is null or nilai_tujuan > 0),
  fee bigint not null default 0 check (fee >= 0),
  modal_terlepas bigint check (modal_terlepas is null or modal_terlepas >= 0),
  untung_rugi bigint,
  tanggal date not null, jam time not null default '00:00',
  transaksi_pokok_id uuid,
  transaksi_pokok_tujuan_id uuid,
  transaksi_fee_id uuid,
  transaksi_hasil_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1,
  check ((tipe = 'tukar' and aset_tujuan_id is not null and aset_tujuan_id <> aset_id
          and jumlah_tujuan is not null and harga_tujuan is not null and nilai_tujuan is not null)
      or (tipe <> 'tukar' and aset_tujuan_id is null)),
  constraint investasi_transaksi_aset_user_fk foreign key (aset_id, user_id)
    references public.investasi_aset (id, user_id),
  constraint investasi_transaksi_tujuan_user_fk foreign key (aset_tujuan_id, user_id)
    references public.investasi_aset (id, user_id),
  constraint investasi_transaksi_akun_user_fk foreign key (akun_id, user_id)
    references public.akun (id, user_id),
  constraint investasi_transaksi_pokok_user_fk foreign key (transaksi_pokok_id, user_id)
    references public.transaksi (id, user_id),
  constraint investasi_transaksi_pokok_tujuan_user_fk foreign key (transaksi_pokok_tujuan_id, user_id)
    references public.transaksi (id, user_id),
  constraint investasi_transaksi_fee_user_fk foreign key (transaksi_fee_id, user_id)
    references public.transaksi (id, user_id),
  constraint investasi_transaksi_hasil_user_fk foreign key (transaksi_hasil_id, user_id)
    references public.transaksi (id, user_id)
);
create unique index if not exists investasi_transaksi_id_user_uidx
  on public.investasi_transaksi (id, user_id);
create index if not exists investasi_transaksi_user_tanggal_idx
  on public.investasi_transaksi (user_id, tanggal desc, jam desc);
create index if not exists investasi_transaksi_aset_idx
  on public.investasi_transaksi (user_id, aset_id);

alter table public.transaksi
  add column if not exists investasi_transaksi_id uuid,
  add column if not exists investasi_tipe text
    check (investasi_tipe is null or investasi_tipe in ('beli','jual','tukar')),
  add column if not exists investasi_peran text
    check (investasi_peran is null or investasi_peran in ('pokok','pokok_tujuan','fee','hasil'));
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transaksi_investasi_user_fk') then
    alter table public.transaksi add constraint transaksi_investasi_user_fk
      foreign key (investasi_transaksi_id, user_id)
      references public.investasi_transaksi (id, user_id);
  end if;
end $$;

-- RLS aktif + force; klien hanya membaca baris sendiri, semua tulisan
-- lewat RPC security definer di bawah (insert/update/delete langsung
-- tertutup, pola mutasi_log 0007 + F-03).
alter table public.investasi_aset enable row level security;
alter table public.investasi_aset force row level security;
alter table public.investasi_transaksi enable row level security;
alter table public.investasi_transaksi force row level security;
drop policy if exists investasi_aset_select on public.investasi_aset;
create policy investasi_aset_select on public.investasi_aset
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists investasi_transaksi_select on public.investasi_transaksi;
create policy investasi_transaksi_select on public.investasi_transaksi
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.investasi_aset from public, anon, authenticated;
revoke all on table public.investasi_transaksi from public, anon, authenticated;
grant select on table public.investasi_aset to authenticated;
grant select on table public.investasi_transaksi to authenticated;

-- Beli investasi atomik + idempoten. investasi_0043
create or replace function public.investasi_beli(
  p_op_id uuid, p_aset_id uuid, p_investasi_id uuid,
  p_tx_pokok_id uuid, p_tx_fee_id uuid,
  p_nama text, p_jenis text, p_satuan text,
  p_jumlah numeric, p_harga bigint, p_fee bigint,
  p_akun_id uuid, p_kategori_pokok_id uuid, p_kategori_fee_id uuid,
  p_tanggal date, p_jam time, p_base_version int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int; v_nilai bigint;
  v_aset public.investasi_aset%rowtype; v_saldo bigint;
begin
  -- investasi_0043
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_beli')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    v_nilai := round(p_jumlah * p_harga)::bigint;
    if p_jumlah is null or p_jumlah <= 0 or p_harga is null or p_harga <= 0
       or p_fee is null or p_fee < 0 or v_nilai <= 0 or p_tanggal is null
       or p_jenis not in ('emas','reksadana','saham','kripto','lainnya')
       or p_satuan not in ('gram','unit','lembar')
       or char_length(btrim(coalesce(p_nama,''))) not between 1 and 60 then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif not exists (select 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null)
       or (p_kategori_pokok_id is not null and not exists (
         select 1 from kategori where id = p_kategori_pokok_id and user_id = v_uid and deleted_at is null))
       or (p_fee > 0 and p_kategori_fee_id is not null and not exists (
         select 1 from kategori where id = p_kategori_fee_id and user_id = v_uid and deleted_at is null)) then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"rekening_tidak_aktif"}'::jsonb;
    else
      select saldo_cache into v_saldo from akun
        where id = p_akun_id and user_id = v_uid for update;
      select * into v_aset from investasi_aset
        where id = p_aset_id and user_id = v_uid and deleted_at is null for update;
      if v_saldo < v_nilai + p_fee then
        -- guard saldo cukup: beli tidak boleh membuat tunai minus.
        v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
      elsif found and (p_base_version is null or p_base_version = 0) then
        v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
      elsif found and v_aset.version <> p_base_version then
        v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
      elsif not found and coalesce(p_base_version,0) <> 0 then
        v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
      elsif exists (select 1 from investasi_transaksi where id = p_investasi_id) then
        v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
      else
        if v_aset.id is null then
          insert into investasi_aset (id,user_id,nama,jenis,satuan,jumlah,modal_total,harga_sekarang)
            values (p_aset_id,v_uid,btrim(p_nama),p_jenis,p_satuan,p_jumlah,v_nilai,p_harga);
          v_aset.version := 1;
        else
          update investasi_aset set
            jumlah = jumlah + p_jumlah,
            modal_total = modal_total + v_nilai,
            harga_sekarang = case when jumlah > 0 then harga_sekarang else p_harga end,
            version = version + 1, updated_at = now()
            where id = p_aset_id;
          v_aset.version := v_aset.version + 1;
        end if;
        insert into investasi_transaksi (id,user_id,aset_id,akun_id,tipe,jumlah_satuan,
          harga_per_satuan,nilai_transaksi,fee,tanggal,jam)
          values (p_investasi_id,v_uid,p_aset_id,p_akun_id,'beli',p_jumlah,
            p_harga,v_nilai,p_fee,p_tanggal,coalesce(p_jam,'00:00'::time));
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_pokok_id,v_uid,'pengeluaran',v_nilai,p_akun_id,p_kategori_pokok_id,
            p_tanggal,coalesce(p_jam,'00:00'::time),btrim(p_nama)||' · '||replace(trim_scale(p_jumlah)::text,'.',',')||' '||p_satuan,
            p_investasi_id,'beli','pokok');
        if p_fee > 0 then
          insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
            investasi_transaksi_id,investasi_tipe,investasi_peran)
            values (p_tx_fee_id,v_uid,'pengeluaran',p_fee,p_akun_id,p_kategori_fee_id,
              p_tanggal,coalesce(p_jam,'00:00'::time),'Fee beli '||btrim(p_nama),
              p_investasi_id,'beli','fee');
        end if;
        update investasi_transaksi set transaksi_pokok_id = p_tx_pokok_id,
          transaksi_fee_id = case when p_fee > 0 then p_tx_fee_id end
          where id = p_investasi_id;
        update akun set saldo_cache = saldo_cache - (v_nilai + p_fee),
          version = version + 1, updated_at = now() where id = p_akun_id;
        v_hasil := jsonb_build_object('status','ok','version',v_aset.version,'nilai',v_nilai);
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  end;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_beli(uuid,uuid,uuid,uuid,uuid,text,text,text,numeric,bigint,bigint,uuid,uuid,uuid,date,time,int) from public, anon;
grant execute on function public.investasi_beli(uuid,uuid,uuid,uuid,uuid,text,text,text,numeric,bigint,bigint,uuid,uuid,uuid,date,time,int) to authenticated;

-- Jual investasi atomik + idempoten: modal proporsional rata-rata,
-- untung pemasukan / rugi pengeluaran, fee biaya terpisah. investasi_0043
create or replace function public.investasi_jual(
  p_op_id uuid, p_aset_id uuid, p_investasi_id uuid,
  p_tx_pokok_id uuid, p_tx_fee_id uuid, p_tx_hasil_id uuid,
  p_jumlah numeric, p_harga bigint, p_fee bigint,
  p_akun_id uuid, p_kategori_pokok_id uuid, p_kategori_fee_id uuid,
  p_kategori_hasil_id uuid, p_tanggal date, p_jam time, p_base_version int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int; v_nilai bigint; v_modal bigint; v_untung bigint;
  v_aset public.investasi_aset%rowtype;
begin
  -- investasi_0043
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_jual')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    v_nilai := round(p_jumlah * p_harga)::bigint;
    select * into v_aset from investasi_aset
      where id = p_aset_id and user_id = v_uid and deleted_at is null for update;
    if p_jumlah is null or p_jumlah <= 0 or p_harga is null or p_harga <= 0
       or p_fee is null or p_fee < 0 or v_nilai <= 0 or p_tanggal is null then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif v_aset.id is null then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif p_base_version is null or v_aset.version <> p_base_version then
      v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
    elsif p_jumlah > v_aset.jumlah then
      v_hasil := '{"status":"tidak_valid","alasan":"jual_melebihi_milik"}'::jsonb;
    elsif p_fee > v_nilai then
      v_hasil := '{"status":"tidak_valid","alasan":"fee_melebihi_hasil"}'::jsonb;
    elsif not exists (select 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null) then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"rekening_tidak_aktif"}'::jsonb;
    elsif exists (select 1 from investasi_transaksi where id = p_investasi_id) then
      v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
    else
      perform 1 from akun where id = p_akun_id and user_id = v_uid for update;
      v_modal := case when p_jumlah >= v_aset.jumlah then v_aset.modal_total
        else round(v_aset.modal_total * p_jumlah / v_aset.jumlah)::bigint end;
      v_untung := v_nilai - v_modal;
      update investasi_aset set
        jumlah = case when p_jumlah >= jumlah then 0 else jumlah - p_jumlah end,
        modal_total = case when p_jumlah >= jumlah then 0 else modal_total - v_modal end,
        harga_sekarang = p_harga, version = version + 1, updated_at = now()
        where id = p_aset_id;
      insert into investasi_transaksi (id,user_id,aset_id,akun_id,tipe,jumlah_satuan,
        harga_per_satuan,nilai_transaksi,fee,modal_terlepas,untung_rugi,tanggal,jam)
        values (p_investasi_id,v_uid,p_aset_id,p_akun_id,'jual',p_jumlah,
          p_harga,v_nilai,p_fee,v_modal,v_untung,p_tanggal,coalesce(p_jam,'00:00'::time));
      if v_modal > 0 then
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_pokok_id,v_uid,'pemasukan',v_modal,p_akun_id,p_kategori_pokok_id,
            p_tanggal,coalesce(p_jam,'00:00'::time),v_aset.nama||' · '||replace(trim_scale(p_jumlah)::text,'.',',')||' '||v_aset.satuan||' (modal kembali)',
            p_investasi_id,'jual','pokok');
      end if;
      if v_untung <> 0 then
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_hasil_id,v_uid,
            case when v_untung > 0 then 'pemasukan' else 'pengeluaran' end,
            abs(v_untung),p_akun_id,p_kategori_hasil_id,
            p_tanggal,coalesce(p_jam,'00:00'::time),
            case when v_untung > 0 then 'Untung jual ' else 'Rugi jual ' end||v_aset.nama,
            p_investasi_id,'jual','hasil');
      end if;
      if p_fee > 0 then
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_fee_id,v_uid,'pengeluaran',p_fee,p_akun_id,p_kategori_fee_id,
            p_tanggal,coalesce(p_jam,'00:00'::time),'Fee jual '||v_aset.nama,
            p_investasi_id,'jual','fee');
      end if;
      update investasi_transaksi set
        transaksi_pokok_id = case when v_modal > 0 then p_tx_pokok_id end,
        transaksi_hasil_id = case when v_untung <> 0 then p_tx_hasil_id end,
        transaksi_fee_id = case when p_fee > 0 then p_tx_fee_id end
        where id = p_investasi_id;
      update akun set saldo_cache = saldo_cache + (v_nilai - p_fee),
        version = version + 1, updated_at = now() where id = p_akun_id;
      v_hasil := jsonb_build_object('status','ok','version',v_aset.version+1,
        'nilai',v_nilai,'modal_terlepas',v_modal,'untung_rugi',v_untung);
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  end;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_jual(uuid,uuid,uuid,uuid,uuid,uuid,numeric,bigint,bigint,uuid,uuid,uuid,uuid,date,time,int) from public, anon;
grant execute on function public.investasi_jual(uuid,uuid,uuid,uuid,uuid,uuid,numeric,bigint,bigint,uuid,uuid,uuid,uuid,date,time,int) to authenticated;

-- Tukar antar-investasi: SATU operasi atomik (gagal satu = gagal semua).
-- Akuntansi: aset asal dianggap dijual pada harga manual tukar sehingga
-- untung/rugi terealisasi (modal proporsional) masuk arus; aset tujuan
-- dibeli senilai nilai tujuan dengan modal = nilai tujuan. Tunai hanya
-- bergerak sebesar (nilai asal - nilai tujuan - fee). investasi_0043
create or replace function public.investasi_tukar(
  p_op_id uuid, p_aset_id uuid, p_aset_tujuan_id uuid, p_investasi_id uuid,
  p_tx_pokok_id uuid, p_tx_pokok_tujuan_id uuid, p_tx_fee_id uuid, p_tx_hasil_id uuid,
  p_nama_tujuan text, p_jenis_tujuan text, p_satuan_tujuan text,
  p_jumlah numeric, p_harga bigint, p_jumlah_tujuan numeric, p_harga_tujuan bigint,
  p_fee bigint, p_akun_id uuid,
  p_kategori_pokok_id uuid, p_kategori_tujuan_id uuid,
  p_kategori_fee_id uuid, p_kategori_hasil_id uuid,
  p_tanggal date, p_jam time, p_base_version int, p_base_version_tujuan int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int; v_nilai bigint; v_nilai_tujuan bigint;
  v_modal bigint; v_untung bigint; v_tunai bigint; v_saldo bigint;
  v_aset public.investasi_aset%rowtype; v_tujuan public.investasi_aset%rowtype;
begin
  -- investasi_0043
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_tukar')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    v_nilai := round(p_jumlah * p_harga)::bigint;
    v_nilai_tujuan := round(p_jumlah_tujuan * p_harga_tujuan)::bigint;
    -- Kunci kedua aset urutan id tetap: anti-deadlock tukar berlawanan.
    perform 1 from investasi_aset where id in (p_aset_id, p_aset_tujuan_id)
      and user_id = v_uid and deleted_at is null order by id for update;
    select * into v_aset from investasi_aset
      where id = p_aset_id and user_id = v_uid and deleted_at is null;
    select * into v_tujuan from investasi_aset
      where id = p_aset_tujuan_id and user_id = v_uid and deleted_at is null;
    if p_jumlah is null or p_jumlah <= 0 or p_harga is null or p_harga <= 0
       or p_jumlah_tujuan is null or p_jumlah_tujuan <= 0
       or p_harga_tujuan is null or p_harga_tujuan <= 0
       or p_fee is null or p_fee < 0 or v_nilai <= 0 or v_nilai_tujuan <= 0
       or p_tanggal is null or p_aset_id = p_aset_tujuan_id
       or p_jenis_tujuan not in ('emas','reksadana','saham','kripto','lainnya')
       or p_satuan_tujuan not in ('gram','unit','lembar')
       or char_length(btrim(coalesce(p_nama_tujuan,''))) not between 1 and 60 then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif v_aset.id is null then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif p_base_version is null or v_aset.version <> p_base_version then
      v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
    elsif v_tujuan.id is not null and coalesce(p_base_version_tujuan,0) = 0 then
      v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
    elsif v_tujuan.id is not null and v_tujuan.version <> p_base_version_tujuan then
      v_hasil := jsonb_build_object('status','konflik','version_server',v_tujuan.version);
    elsif v_tujuan.id is null and coalesce(p_base_version_tujuan,0) <> 0 then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif p_jumlah > v_aset.jumlah then
      v_hasil := '{"status":"tidak_valid","alasan":"jual_melebihi_milik"}'::jsonb;
    elsif not exists (select 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null) then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"rekening_tidak_aktif"}'::jsonb;
    elsif exists (select 1 from investasi_transaksi where id = p_investasi_id) then
      v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
    else
      v_tunai := v_nilai - v_nilai_tujuan - p_fee;
      select saldo_cache into v_saldo from akun
        where id = p_akun_id and user_id = v_uid for update;
      if v_tunai < 0 and v_saldo + v_tunai < 0 then
        v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
      else
        v_modal := case when p_jumlah >= v_aset.jumlah then v_aset.modal_total
          else round(v_aset.modal_total * p_jumlah / v_aset.jumlah)::bigint end;
        v_untung := v_nilai - v_modal;
        update investasi_aset set
          jumlah = case when p_jumlah >= jumlah then 0 else jumlah - p_jumlah end,
          modal_total = case when p_jumlah >= jumlah then 0 else modal_total - v_modal end,
          harga_sekarang = p_harga, version = version + 1, updated_at = now()
          where id = p_aset_id;
        if v_tujuan.id is null then
          insert into investasi_aset (id,user_id,nama,jenis,satuan,jumlah,modal_total,harga_sekarang)
            values (p_aset_tujuan_id,v_uid,btrim(p_nama_tujuan),p_jenis_tujuan,
              p_satuan_tujuan,p_jumlah_tujuan,v_nilai_tujuan,p_harga_tujuan);
          v_tujuan.version := 1;
        else
          update investasi_aset set
            jumlah = jumlah + p_jumlah_tujuan,
            modal_total = modal_total + v_nilai_tujuan,
            harga_sekarang = case when jumlah > 0 then harga_sekarang else p_harga_tujuan end,
            version = version + 1, updated_at = now()
            where id = p_aset_tujuan_id;
          v_tujuan.version := v_tujuan.version + 1;
        end if;
        insert into investasi_transaksi (id,user_id,aset_id,aset_tujuan_id,akun_id,tipe,
          jumlah_satuan,harga_per_satuan,nilai_transaksi,jumlah_tujuan,harga_tujuan,
          nilai_tujuan,fee,modal_terlepas,untung_rugi,tanggal,jam)
          values (p_investasi_id,v_uid,p_aset_id,p_aset_tujuan_id,p_akun_id,'tukar',
            p_jumlah,p_harga,v_nilai,p_jumlah_tujuan,p_harga_tujuan,v_nilai_tujuan,
            p_fee,v_modal,v_untung,p_tanggal,coalesce(p_jam,'00:00'::time));
        if v_modal > 0 then
          insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
            investasi_transaksi_id,investasi_tipe,investasi_peran)
            values (p_tx_pokok_id,v_uid,'pemasukan',v_modal,p_akun_id,p_kategori_pokok_id,
              p_tanggal,coalesce(p_jam,'00:00'::time),
              v_aset.nama||' · '||replace(trim_scale(p_jumlah)::text,'.',',')||' '||v_aset.satuan||' → '||btrim(p_nama_tujuan)||' (modal kembali)',
              p_investasi_id,'tukar','pokok');
        end if;
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_pokok_tujuan_id,v_uid,'pengeluaran',v_nilai_tujuan,p_akun_id,
            p_kategori_tujuan_id,p_tanggal,coalesce(p_jam,'00:00'::time),
            v_aset.nama||' → '||btrim(p_nama_tujuan)||' · '||replace(trim_scale(p_jumlah_tujuan)::text,'.',',')||' '||p_satuan_tujuan,
            p_investasi_id,'tukar','pokok_tujuan');
        if v_untung <> 0 then
          insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
            investasi_transaksi_id,investasi_tipe,investasi_peran)
            values (p_tx_hasil_id,v_uid,
              case when v_untung > 0 then 'pemasukan' else 'pengeluaran' end,
              abs(v_untung),p_akun_id,p_kategori_hasil_id,
              p_tanggal,coalesce(p_jam,'00:00'::time),
              case when v_untung > 0 then 'Untung tukar ' else 'Rugi tukar ' end||v_aset.nama,
              p_investasi_id,'tukar','hasil');
        end if;
        if p_fee > 0 then
          insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
            investasi_transaksi_id,investasi_tipe,investasi_peran)
            values (p_tx_fee_id,v_uid,'pengeluaran',p_fee,p_akun_id,p_kategori_fee_id,
              p_tanggal,coalesce(p_jam,'00:00'::time),'Fee tukar '||v_aset.nama,
              p_investasi_id,'tukar','fee');
        end if;
        update investasi_transaksi set
          transaksi_pokok_id = case when v_modal > 0 then p_tx_pokok_id end,
          transaksi_pokok_tujuan_id = p_tx_pokok_tujuan_id,
          transaksi_hasil_id = case when v_untung <> 0 then p_tx_hasil_id end,
          transaksi_fee_id = case when p_fee > 0 then p_tx_fee_id end
          where id = p_investasi_id;
        if v_tunai <> 0 then
          update akun set saldo_cache = saldo_cache + v_tunai,
            version = version + 1, updated_at = now() where id = p_akun_id;
        end if;
        v_hasil := jsonb_build_object('status','ok','version',v_aset.version+1,
          'version_tujuan',v_tujuan.version,'nilai',v_nilai,
          'nilai_tujuan',v_nilai_tujuan,'modal_terlepas',v_modal,
          'untung_rugi',v_untung,'tunai_delta',v_tunai);
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  end;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_tukar(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,numeric,bigint,numeric,bigint,bigint,uuid,uuid,uuid,uuid,uuid,date,time,int,int) from public, anon;
grant execute on function public.investasi_tukar(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,numeric,bigint,numeric,bigint,bigint,uuid,uuid,uuid,uuid,uuid,date,time,int,int) to authenticated;

-- Perbarui harga manual: hanya nilai aset, bukan arus tunai. investasi_0043
create or replace function public.investasi_harga(
  p_op_id uuid, p_aset_id uuid, p_harga bigint, p_base_version int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int; v_aset public.investasi_aset%rowtype;
begin
  -- investasi_0043
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_harga')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_aset from investasi_aset
    where id = p_aset_id and user_id = v_uid and deleted_at is null for update;
  if p_harga is null or p_harga <= 0 then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  elsif v_aset.id is null then
    v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
  elsif p_base_version is null or v_aset.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
  else
    update investasi_aset set harga_sekarang = p_harga,
      version = version + 1, updated_at = now() where id = p_aset_id;
    v_hasil := jsonb_build_object('status','ok','version',v_aset.version+1);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_harga(uuid,uuid,bigint,int) from public, anon;
grant execute on function public.investasi_harga(uuid,uuid,bigint,int) to authenticated;

-- tarik_perubahan: sama seperti 0007, tabel investasi ikut ditarik.
create or replace function public.tarik_perubahan(
  p_tabel text, p_sejak timestamptz default null,
  p_id_terakhir uuid default null, p_batas int default 500
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_baris jsonb;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','transaksi','pembayaran_utang','budget','mutasi_log','investasi_aset','investasi_transaksi') then
    raise exception 'tabel tidak diizinkan';
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at, x.id), ''[]''::jsonb)
       from (select * from public.%I
              where user_id = $1
                and ($2 is null or (updated_at, id) > ($2, coalesce($3, ''00000000-0000-0000-0000-000000000000''::uuid)))
              order by updated_at, id limit $4) x',
    p_tabel)
  into v_baris using v_uid, p_sejak, p_id_terakhir, greatest(1, least(coalesce(p_batas,500), 1000));
  return jsonb_build_object('tabel', p_tabel, 'baris', v_baris);
end $$;
revoke all on function public.tarik_perubahan(text,timestamptz,uuid,int) from public, anon;
grant execute on function public.tarik_perubahan(text,timestamptz,uuid,int) to authenticated;

-- purge_soft_delete: sama seperti 0034 + investasi (tautan melingkar
-- diputus dulu, aset hanya terpurge bila tidak dirujuk transaksi
-- investasi aktif, rekening tidak terpurge bila dirujuk investasi).
create or replace function public.purge_soft_delete(p_hari int default 90)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_batas timestamptz;
  v_total int := 0;
  v_n int;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_hari is null or p_hari < 90 or p_hari > 3650 then
    raise exception 'retensi purge harus 90..3650 hari';
  end if;
  v_batas := now() - make_interval(days => p_hari);
  update public.transaksi set pembayaran_utang_id = null
    where user_id = v_uid and deleted_at < v_batas and pembayaran_utang_id is not null;
  update public.transaksi set investasi_transaksi_id = null, investasi_tipe = null, investasi_peran = null
    where user_id = v_uid and deleted_at < v_batas and investasi_transaksi_id is not null;
  delete from public.mutasi_log where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.investasi_transaksi where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.investasi_aset a where a.user_id = v_uid and a.deleted_at < v_batas
    and not exists (select 1 from public.investasi_transaksi t
      where t.aset_id = a.id or t.aset_tujuan_id = a.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.pembayaran_utang where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.transaksi where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.budget where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.utang u where u.user_id = v_uid and u.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t where t.utang_id = u.id)
    and not exists (select 1 from public.pembayaran_utang p where p.utang_id = u.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.kategori k where k.user_id = v_uid and k.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t where t.kategori_id = k.id)
    and not exists (select 1 from public.budget b where b.kategori_id = k.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.akun a where a.user_id = v_uid and a.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t
      where t.akun_id = a.id or t.dari_id = a.id or t.ke_id = a.id)
    and not exists (select 1 from public.pembayaran_utang p where p.akun_id = a.id)
    and not exists (select 1 from public.mutasi_log m where m.akun_id = a.id)
    and not exists (select 1 from public.investasi_transaksi i where i.akun_id = a.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  insert into public.audit_keamanan (user_id, aksi, detail)
    values (v_uid, 'purge_soft_delete', jsonb_build_object('hari', p_hari, 'total', v_total));
  return jsonb_build_object('status','ok','total',v_total,'retensi_hari',p_hari);
end $$;
revoke all on function public.purge_soft_delete(int) from public, anon;
grant execute on function public.purge_soft_delete(int) to authenticated;

-- terapkan_op_transaksi: sama seperti 0036 + guard baris investasi
-- (komentar penanda lama dipertahankan utuh).
create or replace function public.terapkan_op_transaksi(
  p_op_id uuid, p_id uuid, p_base_version int, p_data jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_old public.transaksi%rowtype;
  v_jenis text;
  v_jumlah bigint;
  v_akun uuid;
  v_kategori uuid;
  v_deleted boolean;
  v_saldo bigint;
  v_delta bigint;
  v_ref_struk text := nullif(btrim(left(coalesce(p_data->>'ref_struk',''), 40)), '');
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

  begin
  -- guard_op_racun_umum_0030: cast payload di dalam blok exception;
  -- jumlah/akun/tanggal/jam tidak valid = tidak_valid tersimpan,
  -- bukan exception yang menggagalkan sync_ops dan meracuni antrean.
  v_jenis := p_data->>'jenis';
  v_jumlah := (p_data->>'jumlah')::bigint;
  v_akun := nullif(p_data->>'akun_id','')::uuid;
  v_kategori := nullif(p_data->>'kategori_id','')::uuid;
  v_deleted := coalesce((p_data->>'deleted')::boolean, false);
  if v_jenis not in ('pemasukan','pengeluaran') or v_jumlah is null or v_jumlah <= 0 or v_akun is null then
    v_hasil := '{"status":"tidak_valid"}'::jsonb;
  elsif not exists (select 1 from akun where id = v_akun and user_id = v_uid and deleted_at is null)
     or (v_kategori is not null and not exists (
       select 1 from kategori where id = v_kategori and user_id = v_uid and deleted_at is null)) then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif p_base_version = 0 and not v_deleted and v_jenis = 'pengeluaran'
     and (select saldo_cache from akun where id = v_akun and user_id = v_uid for update) < v_jumlah then
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb; -- guard_saldo_tidak_minus_0036
  elsif p_base_version = 0 then
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,ref_struk,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), v_ref_struk, case when v_deleted then now() end)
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
    elsif v_old.deleted_at is not null then
      -- guard_transaksi_aktif_0023: transaksi terhapus tidak bisa
      -- diedit (menghidupkan lagi + saldo dobel) atau dihapus ulang.
      v_hasil := '{"status":"konflik","alasan":"transaksi_sudah_terhapus"}'::jsonb;
    elsif v_old.pembayaran_utang_id is not null or v_old.jenis = 'pindah' then
      -- Baris multi-tabel: edit/hapus hanya lewat RPC khusus
      -- (hapus_pembayaran_utang / hapus_pindah_saldo), bukan op umum.
      v_hasil := '{"status":"konflik"}'::jsonb;
    elsif v_old.utang_id is not null then
      -- guard_utang_tertaut_0025: transaksi tertaut utang tanpa tautan
      -- pembayaran (impor belum tertaut) tidak boleh diedit/dihapus op
      -- umum; sisa utang tidak disesuaikan sehingga drift diam-diam.
      v_hasil := '{"status":"konflik","alasan":"transaksi_tertaut_utang"}'::jsonb;
    elsif v_old.investasi_transaksi_id is not null then
      -- investasi_0043: baris pokok/fee/hasil investasi hanya berubah
      -- lewat RPC investasi atomik; edit/hapus op umum akan memutus
      -- kesesuaian saldo, modal, dan kepemilikan aset.
      v_hasil := '{"status":"konflik","alasan":"transaksi_tertaut_investasi"}'::jsonb;
    else
      -- Kunci akun lama+baru urutan tetap untuk mencegah deadlock.
      perform 1 from akun where id in (v_old.akun_id, v_akun) and user_id = v_uid order by id for update;
      -- guard_saldo_tidak_minus_0036: delta bersih per rekening (edit
      -- memperhitungkan nominal lama) tidak boleh membuat saldo minus.
      v_delta := (case when v_deleted then 0 else public._delta_transaksi(v_jenis, v_jumlah) end)
        - (case when v_old.akun_id = v_akun then public._delta_transaksi(v_old.jenis, v_old.jumlah) else 0 end);
      select saldo_cache into v_saldo from akun where id = v_akun and user_id = v_uid;
      if (v_delta < 0 and v_saldo + v_delta < 0)
         or (v_old.akun_id is distinct from v_akun
             and -public._delta_transaksi(v_old.jenis, v_old.jumlah) < 0
             and (select saldo_cache from akun where id = v_old.akun_id and user_id = v_uid)
                 - public._delta_transaksi(v_old.jenis, v_old.jumlah) < 0) then
        v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
        update sync_ops set hasil = v_hasil where op_id = p_op_id;
        return v_hasil;
      end if;
      if v_old.deleted_at is null and v_old.akun_id is not null then
        update akun set saldo_cache = saldo_cache - public._delta_transaksi(v_old.jenis, v_old.jumlah),
          version = version + 1, updated_at = now() where id = v_old.akun_id and user_id = v_uid;
      end if;
      update transaksi set jenis = v_jenis, jumlah = v_jumlah, akun_id = v_akun,
        kategori_id = v_kategori, tanggal = (p_data->>'tanggal')::date,
        jam = coalesce(nullif(p_data->>'jam','')::time, jam),
        catatan = coalesce(p_data->>'catatan', catatan), ref_struk = v_ref_struk,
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
  exception when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;


revoke all on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;

-- impor_baris: sama seperti 0042 + cabang investasi
-- (komentar penanda lama dipertahankan utuh).
create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  -- impor_ulang_rekening_0032 impor_ulang_pindah_0033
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
    on conflict (id) do update set saldo_awal = excluded.saldo_awal
      where public.akun.user_id = v_uid
        and public.akun.saldo_awal is distinct from excluded.saldo_awal;
  elsif p_tabel = 'kategori' then
    insert into public.kategori (id, user_id, nama, jenis, deleted_at)
    select id, v_uid, nama, jenis, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'utang' then
    insert into public.utang (id, user_id, nama_pihak, arah, tipe, total,
      sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan, status, deleted_at)
    select id, v_uid, nama_pihak, coalesce(arah, 'utang'), coalesce(tipe, 'Utang'),
      total, sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan,
      coalesce(status, 'Belum Lunas'), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama_pihak text, arah text, tipe text, total bigint,
      sisa_cache bigint, cicilan_per_bulan bigint, tgl_jatuh_tempo date, tgl_diberikan date,
      status text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'transaksi' then
    insert into public.transaksi (id, user_id, jenis, jumlah, akun_id, dari_id,
      ke_id, kategori_id, utang_id, pembayaran_utang_id, tanggal, jam,
      catatan, ref_struk, investasi_transaksi_id, investasi_tipe, investasi_peran, deleted_at)
    select id, v_uid, jenis, jumlah, akun_id, dari_id, ke_id, kategori_id,
      utang_id, pembayaran_utang_id, tanggal, coalesce(jam, '00:00'::time),
      coalesce(catatan, ''), nullif(left(trim(coalesce(ref_struk, '')), 40), ''),
      investasi_transaksi_id, investasi_tipe, investasi_peran, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, jenis text, jumlah bigint, akun_id uuid, dari_id uuid,
      ke_id uuid, kategori_id uuid, utang_id uuid, pembayaran_utang_id uuid,
      tanggal date, jam time, catatan text, ref_struk text,
      investasi_transaksi_id uuid, investasi_tipe text, investasi_peran text,
      deleted_at timestamptz)
    on conflict (id) do update set jenis = excluded.jenis,
        akun_id = excluded.akun_id, dari_id = excluded.dari_id,
        ke_id = excluded.ke_id
      where public.transaksi.user_id = v_uid
        and (public.transaksi.jenis is distinct from excluded.jenis
          or public.transaksi.akun_id is distinct from excluded.akun_id
          or public.transaksi.dari_id is distinct from excluded.dari_id
          or public.transaksi.ke_id is distinct from excluded.ke_id);
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict (id) do update set akun_id = excluded.akun_id
      where public.pembayaran_utang.user_id = v_uid
        and public.pembayaran_utang.akun_id is distinct from excluded.akun_id;
  elsif p_tabel = 'budget' then
    insert into public.budget (id, user_id, kategori_id, bulan, batas, deleted_at)
    select id, v_uid, kategori_id, bulan, batas, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, kategori_id uuid, bulan text, batas bigint,
      deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'investasi_aset' then
    -- investasi_0043: aset impor apa adanya (jumlah/modal/harga manual);
    -- saldo tunai tetap dibangun dari baris transaksi pokok/fee/hasil.
    insert into public.investasi_aset (id, user_id, nama, jenis, satuan,
      jumlah, modal_total, harga_sekarang, deleted_at)
    select id, v_uid, nama, jenis, satuan, jumlah, modal_total,
      harga_sekarang, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, satuan text, jumlah numeric,
      modal_total bigint, harga_sekarang bigint, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'investasi_transaksi' then
    -- investasi_0043: dipanggil dua tahap klien — sebelum transaksi
    -- (tautan transaksi_*_id kosong) lalu sesudahnya untuk memasang
    -- tautan; on conflict hanya memperbarui tautan milik sendiri.
    insert into public.investasi_transaksi (id, user_id, aset_id, aset_tujuan_id,
      akun_id, tipe, jumlah_satuan, harga_per_satuan, nilai_transaksi,
      jumlah_tujuan, harga_tujuan, nilai_tujuan, fee,
      modal_terlepas, untung_rugi, tanggal, jam,
      transaksi_pokok_id, transaksi_pokok_tujuan_id, transaksi_fee_id,
      transaksi_hasil_id, deleted_at)
    select id, v_uid, aset_id, aset_tujuan_id, akun_id, tipe, jumlah_satuan,
      harga_per_satuan, nilai_transaksi, jumlah_tujuan, harga_tujuan,
      nilai_tujuan, fee, modal_terlepas, untung_rugi,
      tanggal, coalesce(jam, '00:00'::time),
      transaksi_pokok_id, transaksi_pokok_tujuan_id, transaksi_fee_id,
      transaksi_hasil_id, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, aset_id uuid, aset_tujuan_id uuid, akun_id uuid, tipe text,
      jumlah_satuan numeric, harga_per_satuan bigint, nilai_transaksi bigint,
      jumlah_tujuan numeric, harga_tujuan bigint, nilai_tujuan bigint,
      fee bigint, modal_terlepas bigint, untung_rugi bigint, tanggal date,
      jam time, transaksi_pokok_id uuid, transaksi_pokok_tujuan_id uuid,
      transaksi_fee_id uuid, transaksi_hasil_id uuid, deleted_at timestamptz)
    on conflict (id) do update set
        transaksi_pokok_id = excluded.transaksi_pokok_id,
        transaksi_pokok_tujuan_id = excluded.transaksi_pokok_tujuan_id,
        transaksi_fee_id = excluded.transaksi_fee_id,
        transaksi_hasil_id = excluded.transaksi_hasil_id
      where public.investasi_transaksi.user_id = v_uid;
  else
    raise exception 'tabel impor tidak dikenal: %', p_tabel;
  end if;

  get diagnostics v_n = row_count;
  return jsonb_build_object('status', 'ok', 'dimasukkan', v_n);
end $$;

revoke all on function public.impor_baris(text, jsonb) from public, anon;
grant execute on function public.impor_baris(text, jsonb) to authenticated;

-- hapus_semua_data: sama seperti 0040 + tabel investasi
-- (frasa konfirmasi + audit tidak berubah).
create or replace function public.hapus_semua_data(p_konfirmasi text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_per jsonb := '{}'::jsonb;
  v_n int;
  v_total int := 0;
  v_tabel text;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  -- Frasa baku baru + frasa lama masa transisi (lihat kepala migrasi).
  -- is distinct from: null ikut ditolak, perbandingan persis.
  if p_konfirmasi is distinct from 'DELETE ALL DATA'
     and p_konfirmasi is distinct from 'HAPUS SEMUA' then
    raise exception 'konfirmasi tidak cocok';
  end if;
  update public.transaksi set pembayaran_utang_id = null
    where user_id = v_uid and pembayaran_utang_id is not null;
  -- investasi_0043: putus tautan melingkar transaksi <-> investasi
  -- sebelum menghapus kedua tabelnya.
  update public.transaksi set investasi_transaksi_id = null, investasi_tipe = null, investasi_peran = null
    where user_id = v_uid and investasi_transaksi_id is not null;
  foreach v_tabel in array array[
    'mutasi_log','investasi_transaksi','investasi_aset','pembayaran_utang','transaksi','budget',
    'utang','kategori','akun','sync_ops'
  ] loop
    execute format('delete from public.%I where user_id = $1', v_tabel) using v_uid;
    get diagnostics v_n = row_count;
    v_per := v_per || jsonb_build_object(v_tabel, v_n);
    v_total := v_total + v_n;
  end loop;
  insert into public.audit_keamanan (user_id, aksi, detail)
    values (v_uid, 'hapus_semua_data', jsonb_build_object('total', v_total));
  return jsonb_build_object('status', 'ok', 'total', v_total, 'per_tabel', v_per);
end $$;

revoke all on function public.hapus_semua_data(text) from public, anon;
grant execute on function public.hapus_semua_data(text) to authenticated;

-- Penanda 43 mengikuti pola bungkus 0042.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0042'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0042;
  end if;
end $$;
revoke all on function public.penanda_migrasi_0042() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0042() || jsonb_build_object(
    'versi', 43,
    'investasi_0043',
      (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname in ('investasi_aset','investasi_transaksi')
          and c.relrowsecurity and c.relforcerowsecurity) = 2
      and (select count(distinct p.proname) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('investasi_beli','investasi_jual','investasi_tukar','investasi_harga')
          and p.prosrc like '%investasi_0043%') = 4
      and (select count(*) from information_schema.columns
        where table_schema = 'public' and table_name = 'transaksi'
          and column_name in ('investasi_transaksi_id','investasi_tipe','investasi_peran')) = 3
  );
end $$;
revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090044_investasi_koreksi.sql =====
-- 0044: Edit/hapus investasi (koreksi) + edit/hapus aset.
-- Guard 0043 mengunci baris tunai investasi dari op umum, jadi koreksi
-- wajib RPC atomik sendiri. Semantik REPLAY: riwayat aset terdampak
-- dihitung ulang kronologis (tanggal, jam, created_at, id), bukan delta
-- naif — edit harga beli lama mengubah modal rata-rata dan
-- modal_terlepas/untung_rugi jual/tukar sesudahnya, baris tunai
-- pokok/hasil diperbarui termasuk flip pemasukan/pengeluaran dan
-- muncul/hilang saat nominal 0. Saldo rekening hanya bergerak sebesar
-- perubahan dampak tunai target (beli -(nilai+fee), jual nilai-fee,
-- tukar nilai-nilai_tujuan-fee); saldo akhir terdampak tidak minus.
-- Replay tidak sah (jual melebihi kepemilikan saat itu / fee>nilai jual)
-- ditolak tidak_valid/koreksi_merusak_riwayat tanpa perubahan sebagian.
-- harga_sekarang tidak disentuh; tipe + aset tujuan tukar terkunci;
-- tanggal boleh geser, jam lama dipertahankan. Gerbang klien naik ke
-- 44: terapkan migrasi ini DULU, baru deploy klien gerbang 44.
-- PENTING: terapkan file UTUH apa adanya (komentar penanda
-- investasi_0044 adalah bukti penanda_migrasi). Idempoten DDL; RPC
-- idempoten per op_id (sync_ops).

-- Catatan baris tunai: satu formula untuk koreksi + rename aset,
-- sama persis dengan yang ditulis RPC 0043. investasi_0044
create or replace function public._catatan_tunai_investasi(
  p_tipe text, p_peran text, p_nama text, p_satuan text, p_jumlah numeric,
  p_nama_tujuan text, p_satuan_tujuan text, p_jumlah_tujuan numeric,
  p_untung bigint
) returns text language sql immutable set search_path = public as $$
  select case
    when p_peran = 'fee' then 'Fee ' || p_tipe || ' ' || p_nama
    when p_peran = 'hasil' then
      (case when coalesce(p_untung, 0) > 0 then 'Untung ' else 'Rugi ' end)
        || p_tipe || ' ' || p_nama
    when p_peran = 'pokok_tujuan' then
      p_nama || ' → ' || p_nama_tujuan || ' · '
        || replace(trim_scale(p_jumlah_tujuan)::text, '.', ',') || ' ' || p_satuan_tujuan
    when p_tipe = 'beli' then
      p_nama || ' · ' || replace(trim_scale(p_jumlah)::text, '.', ',') || ' ' || p_satuan
    when p_tipe = 'tukar' then
      p_nama || ' · ' || replace(trim_scale(p_jumlah)::text, '.', ',') || ' ' || p_satuan
        || ' → ' || p_nama_tujuan || ' (modal kembali)'
    else
      p_nama || ' · ' || replace(trim_scale(p_jumlah)::text, '.', ',') || ' ' || p_satuan
        || ' (modal kembali)'
  end
$$;
revoke all on function public._catatan_tunai_investasi(text,text,text,text,numeric,text,text,numeric,bigint)
  from public, anon, authenticated;

-- Edit/hapus transaksi investasi atomik + idempoten (replay). investasi_0044
create or replace function public.investasi_koreksi(
  p_op_id uuid, p_aksi text, p_investasi_id uuid,
  p_jumlah numeric, p_harga bigint, p_fee bigint,
  p_akun_id uuid, p_tanggal date,
  p_jumlah_tujuan numeric, p_harga_tujuan bigint,
  p_kategori_pokok_masuk_id uuid, p_kategori_pokok_keluar_id uuid,
  p_kategori_tujuan_id uuid, p_kategori_fee_id uuid,
  p_kategori_hasil_masuk_id uuid, p_kategori_hasil_keluar_id uuid,
  p_tx_baru_ids jsonb, p_base_version int, p_base_version_tujuan int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int;
  v_target public.investasi_transaksi%rowtype;
  v_aset public.investasi_aset%rowtype;
  v_tujuan public.investasi_aset%rowtype;
  v_jumlah1 numeric := 0; v_modal1 bigint := 0;
  v_jumlah2 numeric := 0; v_modal2 bigint := 0;
  v_replay jsonb := '[]'::jsonb;
  v_rusak boolean := false;
  v_delta_lama bigint; v_delta_baru bigint;
  r record; e jsonb; c jsonb;
  v_jumlah numeric; v_harga bigint; v_fee bigint; v_nilai bigint;
  v_jumlah_tujuan numeric; v_harga_tujuan bigint; v_nilai_tujuan bigint;
  v_modal bigint; v_untung bigint; v_tanggal date; v_akun uuid;
  v_nama text; v_satuan text; v_nama_tujuan text; v_satuan_tujuan text;
  v_tunai jsonb; v_berubah boolean;
  v_kunci text[] := '{}';
  v_id_baru text; v_pointer jsonb;
  v_tx_lama public.transaksi%rowtype;
  v_kategori uuid;
begin
  -- investasi_0044
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_koreksi')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    select * into v_target from investasi_transaksi
      where id = p_investasi_id and user_id = v_uid;
    if v_target.id is null then
      v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
    elsif p_aksi not in ('edit','hapus') then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif v_target.deleted_at is not null and p_aksi = 'hapus' then
      -- Hapus yang sudah terhapus: duplikat, tanpa delta apa pun.
      v_hasil := '{"status":"duplikat"}'::jsonb;
    elsif v_target.deleted_at is not null then
      v_hasil := '{"status":"konflik","alasan":"investasi_sudah_terhapus"}'::jsonb;
    else
      -- Kunci aset terdampak urutan id tetap: anti-deadlock vs
      -- beli/jual/tukar/koreksi berlawanan.
      perform 1 from investasi_aset
        where id in (v_target.aset_id, v_target.aset_tujuan_id)
          and user_id = v_uid order by id for update;
      select * into v_target from investasi_transaksi
        where id = p_investasi_id and user_id = v_uid for update;
      select * into v_aset from investasi_aset
        where id = v_target.aset_id and user_id = v_uid;
      if v_target.aset_tujuan_id is not null then
        select * into v_tujuan from investasi_aset
          where id = v_target.aset_tujuan_id and user_id = v_uid;
      end if;
      if v_target.deleted_at is not null and p_aksi = 'hapus' then
        v_hasil := '{"status":"duplikat"}'::jsonb;
      elsif v_target.deleted_at is not null then
        v_hasil := '{"status":"konflik","alasan":"investasi_sudah_terhapus"}'::jsonb;
      elsif v_aset.id is null or v_aset.deleted_at is not null
         or (v_target.aset_tujuan_id is not null
             and (v_tujuan.id is null or v_tujuan.deleted_at is not null)) then
        v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
      elsif p_base_version is null or v_aset.version <> p_base_version then
        v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
      elsif v_target.aset_tujuan_id is not null
         and (p_base_version_tujuan is null or v_tujuan.version <> p_base_version_tujuan) then
        v_hasil := jsonb_build_object('status','konflik','version_server',v_tujuan.version);
      elsif p_aksi = 'edit' and (
            p_jumlah is null or p_jumlah <= 0 or p_harga is null or p_harga <= 0
            or p_fee is null or p_fee < 0 or p_tanggal is null or p_akun_id is null
            or round(p_jumlah * p_harga) <= 0
            or (v_target.tipe = 'tukar' and (
                  p_jumlah_tujuan is null or p_jumlah_tujuan <= 0
                  or p_harga_tujuan is null or p_harga_tujuan <= 0
                  or round(p_jumlah_tujuan * p_harga_tujuan) <= 0))) then
        v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
      elsif p_aksi = 'edit' and not exists (
            select 1 from akun where id = p_akun_id and user_id = v_uid
              and deleted_at is null) then
        v_hasil := '{"status":"tidak_ditemukan","alasan":"rekening_tidak_aktif"}'::jsonb;
      elsif exists (
            select 1 from unnest(array[
              p_kategori_pokok_masuk_id, p_kategori_pokok_keluar_id,
              p_kategori_tujuan_id, p_kategori_fee_id,
              p_kategori_hasil_masuk_id, p_kategori_hasil_keluar_id]) k
            where k is not null and not exists (
              select 1 from kategori where id = k and user_id = v_uid
                and deleted_at is null)) then
        v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      elsif p_tx_baru_ids is not null and jsonb_typeof(p_tx_baru_ids) <> 'object' then
        v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
      else
        -- REPLAY kronologis riwayat aset terdampak.
        for r in
          select t.* from investasi_transaksi t
          where t.user_id = v_uid and t.deleted_at is null
            and (t.aset_id in (v_aset.id, v_tujuan.id)
                 or t.aset_tujuan_id in (v_aset.id, v_tujuan.id))
            and not (p_aksi = 'hapus' and t.id = v_target.id)
          order by (case when p_aksi = 'edit' and t.id = v_target.id
                         then p_tanggal else t.tanggal end),
                   t.jam, t.created_at, t.id
        loop
          if p_aksi = 'edit' and r.id = v_target.id then
            v_jumlah := p_jumlah; v_harga := p_harga; v_fee := p_fee;
            v_akun := p_akun_id; v_tanggal := p_tanggal;
            v_jumlah_tujuan := p_jumlah_tujuan; v_harga_tujuan := p_harga_tujuan;
          else
            v_jumlah := r.jumlah_satuan; v_harga := r.harga_per_satuan;
            v_fee := r.fee; v_akun := r.akun_id; v_tanggal := r.tanggal;
            v_jumlah_tujuan := r.jumlah_tujuan; v_harga_tujuan := r.harga_tujuan;
          end if;
          v_nilai := round(v_jumlah * v_harga)::bigint;
          v_modal := r.modal_terlepas; v_untung := r.untung_rugi;
          v_nilai_tujuan := r.nilai_tujuan;
          if v_jumlah <= 0 or v_harga <= 0 or v_fee < 0 or v_nilai <= 0 then
            v_rusak := true; exit;
          end if;
          if r.tipe = 'beli' then
            v_modal := null; v_untung := null;
            if r.aset_id = v_aset.id then
              v_jumlah1 := v_jumlah1 + v_jumlah; v_modal1 := v_modal1 + v_nilai;
            elsif r.aset_id = v_tujuan.id then
              v_jumlah2 := v_jumlah2 + v_jumlah; v_modal2 := v_modal2 + v_nilai;
            end if;
          elsif r.tipe in ('jual','tukar') then
            if r.tipe = 'jual' and v_fee > v_nilai then
              v_rusak := true; exit;
            end if;
            if r.aset_id = v_aset.id then
              if v_jumlah > v_jumlah1 then v_rusak := true; exit; end if;
              v_modal := case when v_jumlah >= v_jumlah1 then v_modal1
                else round(v_modal1 * v_jumlah / v_jumlah1)::bigint end;
              v_untung := v_nilai - v_modal;
              v_jumlah1 := case when v_jumlah >= v_jumlah1 then 0
                else v_jumlah1 - v_jumlah end;
              v_modal1 := v_modal1 - v_modal;
              if v_jumlah1 = 0 then v_modal1 := 0; end if;
            elsif r.aset_id = v_tujuan.id then
              if v_jumlah > v_jumlah2 then v_rusak := true; exit; end if;
              v_modal := case when v_jumlah >= v_jumlah2 then v_modal2
                else round(v_modal2 * v_jumlah / v_jumlah2)::bigint end;
              v_untung := v_nilai - v_modal;
              v_jumlah2 := case when v_jumlah >= v_jumlah2 then 0
                else v_jumlah2 - v_jumlah end;
              v_modal2 := v_modal2 - v_modal;
              if v_jumlah2 = 0 then v_modal2 := 0; end if;
            end if;
            if r.tipe = 'tukar' then
              if v_jumlah_tujuan is null or v_jumlah_tujuan <= 0
                 or v_harga_tujuan is null or v_harga_tujuan <= 0 then
                v_rusak := true; exit;
              end if;
              v_nilai_tujuan := round(v_jumlah_tujuan * v_harga_tujuan)::bigint;
              if v_nilai_tujuan <= 0 then v_rusak := true; exit; end if;
              if r.aset_tujuan_id = v_aset.id then
                v_jumlah1 := v_jumlah1 + v_jumlah_tujuan;
                v_modal1 := v_modal1 + v_nilai_tujuan;
              elsif r.aset_tujuan_id = v_tujuan.id then
                v_jumlah2 := v_jumlah2 + v_jumlah_tujuan;
                v_modal2 := v_modal2 + v_nilai_tujuan;
              end if;
            end if;
          else
            v_rusak := true; exit;
          end if;
          -- Nama/satuan untuk catatan (aset ketiga tukar masuk dibaca).
          if r.aset_id = v_aset.id then
            v_nama := v_aset.nama; v_satuan := v_aset.satuan;
          elsif r.aset_id = v_tujuan.id then
            v_nama := v_tujuan.nama; v_satuan := v_tujuan.satuan;
          else
            select nama, satuan into v_nama, v_satuan from investasi_aset
              where id = r.aset_id and user_id = v_uid;
          end if;
          if r.aset_tujuan_id = v_aset.id then
            v_nama_tujuan := v_aset.nama; v_satuan_tujuan := v_aset.satuan;
          elsif r.aset_tujuan_id = v_tujuan.id then
            v_nama_tujuan := v_tujuan.nama; v_satuan_tujuan := v_tujuan.satuan;
          elsif r.aset_tujuan_id is not null then
            select nama, satuan into v_nama_tujuan, v_satuan_tujuan
              from investasi_aset where id = r.aset_tujuan_id and user_id = v_uid;
          else
            v_nama_tujuan := null; v_satuan_tujuan := null;
          end if;
          -- Baris tunai yang seharusnya ada sesudah replay.
          v_tunai := '[]'::jsonb;
          if r.tipe = 'beli' then
            v_tunai := v_tunai || jsonb_build_object(
              'peran','pokok','jenis','pengeluaran','jumlah',v_nilai,
              'kategori_id',p_kategori_pokok_keluar_id,
              'catatan',public._catatan_tunai_investasi(r.tipe,'pokok',v_nama,
                v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
          else
            if coalesce(v_modal,0) > 0 then
              v_tunai := v_tunai || jsonb_build_object(
                'peran','pokok','jenis','pemasukan','jumlah',v_modal,
                'kategori_id',p_kategori_pokok_masuk_id,
                'catatan',public._catatan_tunai_investasi(r.tipe,'pokok',v_nama,
                  v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
            end if;
            if r.tipe = 'tukar' then
              v_tunai := v_tunai || jsonb_build_object(
                'peran','pokok_tujuan','jenis','pengeluaran','jumlah',v_nilai_tujuan,
                'kategori_id',p_kategori_tujuan_id,
                'catatan',public._catatan_tunai_investasi(r.tipe,'pokok_tujuan',v_nama,
                  v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
            end if;
            if coalesce(v_untung,0) <> 0 then
              v_tunai := v_tunai || jsonb_build_object(
                'peran','hasil',
                'jenis',case when v_untung > 0 then 'pemasukan' else 'pengeluaran' end,
                'jumlah',abs(v_untung),
                'kategori_id',case when v_untung > 0
                  then p_kategori_hasil_masuk_id else p_kategori_hasil_keluar_id end,
                'catatan',public._catatan_tunai_investasi(r.tipe,'hasil',v_nama,
                  v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
            end if;
          end if;
          if v_fee > 0 then
            v_tunai := v_tunai || jsonb_build_object(
              'peran','fee','jenis','pengeluaran','jumlah',v_fee,
              'kategori_id',p_kategori_fee_id,
              'catatan',public._catatan_tunai_investasi(r.tipe,'fee',v_nama,
                v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
          end if;
          v_berubah := (p_aksi = 'edit' and r.id = v_target.id)
            or v_jumlah is distinct from r.jumlah_satuan
            or v_harga is distinct from r.harga_per_satuan
            or v_nilai is distinct from r.nilai_transaksi
            or v_jumlah_tujuan is distinct from r.jumlah_tujuan
            or v_harga_tujuan is distinct from r.harga_tujuan
            or v_nilai_tujuan is distinct from r.nilai_tujuan
            or v_fee is distinct from r.fee
            or v_modal is distinct from r.modal_terlepas
            or v_untung is distinct from r.untung_rugi
            or v_akun is distinct from r.akun_id
            or v_tanggal is distinct from r.tanggal;
          v_replay := v_replay || jsonb_build_object(
            'id',r.id,'aset_id',r.aset_id,'aset_tujuan_id',r.aset_tujuan_id,
            'akun_id',v_akun,'tipe',r.tipe,'jumlah_satuan',v_jumlah::text,
            'harga_per_satuan',v_harga,'nilai_transaksi',v_nilai,
            'jumlah_tujuan',v_jumlah_tujuan::text,'harga_tujuan',v_harga_tujuan,
            'nilai_tujuan',v_nilai_tujuan,'fee',v_fee,
            'modal_terlepas',v_modal,'untung_rugi',v_untung,
            'tanggal',v_tanggal,'jam',r.jam,'berubah',v_berubah,
            'transaksi_pokok_id',r.transaksi_pokok_id,
            'transaksi_pokok_tujuan_id',r.transaksi_pokok_tujuan_id,
            'transaksi_fee_id',r.transaksi_fee_id,
            'transaksi_hasil_id',r.transaksi_hasil_id,
            'tunai',v_tunai);
        end loop;

        if v_rusak then
          v_hasil := '{"status":"tidak_valid","alasan":"koreksi_merusak_riwayat"}'::jsonb;
        else
          -- Saldo: hanya perubahan dampak tunai target.
          v_delta_lama := case v_target.tipe
            when 'beli' then -(v_target.nilai_transaksi + v_target.fee)
            when 'jual' then v_target.nilai_transaksi - v_target.fee
            else v_target.nilai_transaksi - coalesce(v_target.nilai_tujuan,0)
              - v_target.fee end;
          v_delta_baru := case when p_aksi = 'hapus' then 0
            when v_target.tipe = 'beli' then -(round(p_jumlah*p_harga)::bigint + p_fee)
            when v_target.tipe = 'jual' then round(p_jumlah*p_harga)::bigint - p_fee
            else round(p_jumlah*p_harga)::bigint
              - round(p_jumlah_tujuan*p_harga_tujuan)::bigint - p_fee end;
          perform 1 from akun
            where id in (v_target.akun_id, p_akun_id) and user_id = v_uid
            order by id for update;
          if exists (
            select 1 from akun a where a.user_id = v_uid and (
              (a.id = v_target.akun_id and a.saldo_cache - v_delta_lama
                + (case when p_aksi = 'edit' and p_akun_id = v_target.akun_id
                        then v_delta_baru else 0 end) < 0)
              or (p_aksi = 'edit' and a.id = p_akun_id
                  and p_akun_id <> v_target.akun_id
                  and a.saldo_cache + v_delta_baru < 0))) then
            v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
          else
            -- Pra-validasi id baris tunai baru dari klien sebelum menulis.
            for e in select * from jsonb_array_elements(v_replay) loop
              for c in select * from jsonb_array_elements(e->'tunai') loop
                v_kunci := v_kunci || ((e->>'id') || ':' || (c->>'peran'));
                if (e->>('transaksi_' || (c->>'peran') || '_id')) is null then
                  v_id_baru := coalesce(p_tx_baru_ids,'{}'::jsonb)
                    ->> ((e->>'id') || ':' || (c->>'peran'));
                  if v_id_baru is null
                     or v_id_baru !~ '^[0-9a-fA-F-]{36}$' then
                    v_rusak := true;
                  end if;
                end if;
              end loop;
            end loop;
            if v_rusak then
              v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
            else
              -- Terapkan baris tunai: update / muncul / hilang.
              for e in select * from jsonb_array_elements(v_replay) loop
                v_pointer := '{}'::jsonb;
                for c in select * from jsonb_array_elements(e->'tunai') loop
                  v_id_baru := e->>('transaksi_' || (c->>'peran') || '_id');
                  v_kategori := nullif(c->>'kategori_id','')::uuid;
                  if v_id_baru is not null then
                    select * into v_tx_lama from transaksi
                      where id = v_id_baru::uuid and user_id = v_uid
                        and deleted_at is null;
                  else
                    v_tx_lama := null;
                  end if;
                  if v_tx_lama.id is null then
                    v_id_baru := (p_tx_baru_ids
                      ->> ((e->>'id') || ':' || (c->>'peran')));
                    insert into transaksi (id,user_id,jenis,jumlah,akun_id,
                      kategori_id,tanggal,jam,catatan,investasi_transaksi_id,
                      investasi_tipe,investasi_peran)
                    values (v_id_baru::uuid,v_uid,c->>'jenis',
                      (c->>'jumlah')::bigint,(e->>'akun_id')::uuid,v_kategori,
                      (e->>'tanggal')::date,(e->>'jam')::time,c->>'catatan',
                      (e->>'id')::uuid,e->>'tipe',c->>'peran');
                  else
                    v_kategori := coalesce(v_kategori, v_tx_lama.kategori_id);
                    if v_tx_lama.jenis is distinct from c->>'jenis'
                       or v_tx_lama.jumlah is distinct from (c->>'jumlah')::bigint
                       or v_tx_lama.akun_id is distinct from (e->>'akun_id')::uuid
                       or v_tx_lama.kategori_id is distinct from v_kategori
                       or v_tx_lama.tanggal is distinct from (e->>'tanggal')::date
                       or v_tx_lama.jam is distinct from (e->>'jam')::time
                       or v_tx_lama.catatan is distinct from c->>'catatan' then
                      update transaksi set jenis = c->>'jenis',
                        jumlah = (c->>'jumlah')::bigint,
                        akun_id = (e->>'akun_id')::uuid,
                        kategori_id = v_kategori,
                        tanggal = (e->>'tanggal')::date,
                        jam = (e->>'jam')::time, catatan = c->>'catatan',
                        version = version + 1, updated_at = now()
                        where id = v_tx_lama.id;
                    end if;
                    v_id_baru := v_tx_lama.id::text;
                  end if;
                  v_pointer := v_pointer
                    || jsonb_build_object(c->>'peran', v_id_baru);
                end loop;
                -- Transaksi investasi berubah / pointer tunai berubah.
                if (e->>'berubah')::boolean
                   or (v_pointer->>'pokok') is distinct from (e->>'transaksi_pokok_id')
                   or (v_pointer->>'pokok_tujuan') is distinct from (e->>'transaksi_pokok_tujuan_id')
                   or (v_pointer->>'fee') is distinct from (e->>'transaksi_fee_id')
                   or (v_pointer->>'hasil') is distinct from (e->>'transaksi_hasil_id') then
                  update investasi_transaksi set
                    akun_id = (e->>'akun_id')::uuid,
                    jumlah_satuan = (e->>'jumlah_satuan')::numeric,
                    harga_per_satuan = (e->>'harga_per_satuan')::bigint,
                    nilai_transaksi = (e->>'nilai_transaksi')::bigint,
                    jumlah_tujuan = nullif(e->>'jumlah_tujuan','')::numeric,
                    harga_tujuan = nullif(e->>'harga_tujuan','')::bigint,
                    nilai_tujuan = nullif(e->>'nilai_tujuan','')::bigint,
                    fee = (e->>'fee')::bigint,
                    modal_terlepas = nullif(e->>'modal_terlepas','')::bigint,
                    untung_rugi = nullif(e->>'untung_rugi','')::bigint,
                    tanggal = (e->>'tanggal')::date,
                    transaksi_pokok_id = nullif(v_pointer->>'pokok','')::uuid,
                    transaksi_pokok_tujuan_id = nullif(v_pointer->>'pokok_tujuan','')::uuid,
                    transaksi_fee_id = nullif(v_pointer->>'fee','')::uuid,
                    transaksi_hasil_id = nullif(v_pointer->>'hasil','')::uuid,
                    version = version + 1, updated_at = now()
                    where id = (e->>'id')::uuid;
                end if;
              end loop;
              -- Baris tunai replay/target yang tidak lagi diinginkan.
              update transaksi set deleted_at = now(),
                version = version + 1, updated_at = now()
                where user_id = v_uid and deleted_at is null
                  and investasi_transaksi_id in (
                    select (x->>'id')::uuid from jsonb_array_elements(v_replay) x
                    union select v_target.id)
                  and (investasi_transaksi_id::text || ':' || investasi_peran)
                    <> all (v_kunci);
              if p_aksi = 'hapus' then
                update investasi_transaksi set deleted_at = now(),
                  version = version + 1, updated_at = now()
                  where id = v_target.id;
              end if;
              -- Aset terdampak: version +1 sekali, harga tidak disentuh.
              update investasi_aset set jumlah = v_jumlah1,
                modal_total = case when v_jumlah1 > 0 then v_modal1 else 0 end,
                version = version + 1, updated_at = now()
                where id = v_aset.id;
              if v_tujuan.id is not null then
                update investasi_aset set jumlah = v_jumlah2,
                  modal_total = case when v_jumlah2 > 0 then v_modal2 else 0 end,
                  version = version + 1, updated_at = now()
                  where id = v_tujuan.id;
              end if;
              -- Saldo rekening terdampak.
              if v_delta_lama <> 0 or (p_aksi = 'edit' and p_akun_id = v_target.akun_id) then
                update akun set saldo_cache = saldo_cache - v_delta_lama
                    + (case when p_aksi = 'edit' and p_akun_id = v_target.akun_id
                            then v_delta_baru else 0 end),
                  version = version + 1, updated_at = now()
                  where id = v_target.akun_id and user_id = v_uid
                    and (-v_delta_lama + (case when p_aksi = 'edit'
                      and p_akun_id = v_target.akun_id then v_delta_baru else 0 end)) <> 0;
              end if;
              if p_aksi = 'edit' and p_akun_id <> v_target.akun_id
                 and v_delta_baru <> 0 then
                update akun set saldo_cache = saldo_cache + v_delta_baru,
                  version = version + 1, updated_at = now()
                  where id = p_akun_id and user_id = v_uid;
              end if;
              v_hasil := jsonb_build_object('status','ok',
                'version',v_aset.version + 1,
                'version_tujuan',case when v_tujuan.id is null then null
                  else v_tujuan.version + 1 end);
            end if;
          end if;
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  end;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_koreksi(uuid,text,uuid,numeric,bigint,bigint,uuid,date,numeric,bigint,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,int,int) from public, anon;
grant execute on function public.investasi_koreksi(uuid,text,uuid,numeric,bigint,bigint,uuid,date,numeric,bigint,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,int,int) to authenticated;

-- Edit metadata aset (nama/jenis/satuan) / hapus aset tanpa transaksi
-- aktif. Edit nama/satuan memperbarui catatan baris tunai terkait.
-- investasi_0044
create or replace function public.investasi_aset_koreksi(
  p_op_id uuid, p_aksi text, p_aset_id uuid,
  p_nama text, p_jenis text, p_satuan text, p_base_version int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int;
  v_aset public.investasi_aset%rowtype;
  r record; v_peran text; v_id uuid; v_catatan text;
  v_nama text; v_satuan text; v_nama_tujuan text; v_satuan_tujuan text;
begin
  -- investasi_0044
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_aset_koreksi')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    select * into v_aset from investasi_aset
      where id = p_aset_id and user_id = v_uid for update;
    if p_aksi not in ('edit','hapus') then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif v_aset.id is null then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif v_aset.deleted_at is not null and p_aksi = 'hapus' then
      v_hasil := '{"status":"duplikat"}'::jsonb;
    elsif v_aset.deleted_at is not null then
      v_hasil := '{"status":"konflik","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif p_base_version is null or v_aset.version <> p_base_version then
      v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
    elsif p_aksi = 'edit' and (
          char_length(btrim(coalesce(p_nama,''))) not between 1 and 60
          or p_jenis not in ('emas','reksadana','saham','kripto','lainnya')
          or p_satuan not in ('gram','unit','lembar')) then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif p_aksi = 'hapus' and exists (
          select 1 from investasi_transaksi
          where user_id = v_uid and deleted_at is null
            and (aset_id = p_aset_id or aset_tujuan_id = p_aset_id)) then
      v_hasil := '{"status":"tidak_valid","alasan":"aset_masih_punya_transaksi"}'::jsonb;
    elsif p_aksi = 'hapus' then
      update investasi_aset set deleted_at = now(),
        version = version + 1, updated_at = now() where id = p_aset_id;
      v_hasil := jsonb_build_object('status','ok','version',v_aset.version + 1);
    else
      update investasi_aset set nama = btrim(p_nama), jenis = p_jenis,
        satuan = p_satuan, version = version + 1, updated_at = now()
        where id = p_aset_id;
      -- Catatan baris tunai terkait mengikuti nama/satuan baru.
      for r in
        select * from investasi_transaksi
        where user_id = v_uid and deleted_at is null
          and (aset_id = p_aset_id or aset_tujuan_id = p_aset_id)
      loop
        if r.aset_id = p_aset_id then
          v_nama := btrim(p_nama); v_satuan := p_satuan;
        else
          select nama, satuan into v_nama, v_satuan from investasi_aset
            where id = r.aset_id and user_id = v_uid;
        end if;
        if r.aset_tujuan_id = p_aset_id then
          v_nama_tujuan := btrim(p_nama); v_satuan_tujuan := p_satuan;
        elsif r.aset_tujuan_id is not null then
          select nama, satuan into v_nama_tujuan, v_satuan_tujuan
            from investasi_aset where id = r.aset_tujuan_id and user_id = v_uid;
        else
          v_nama_tujuan := null; v_satuan_tujuan := null;
        end if;
        foreach v_peran in array array['pokok','pokok_tujuan','fee','hasil'] loop
          v_id := case v_peran
            when 'pokok' then r.transaksi_pokok_id
            when 'pokok_tujuan' then r.transaksi_pokok_tujuan_id
            when 'fee' then r.transaksi_fee_id
            else r.transaksi_hasil_id end;
          if v_id is not null then
            v_catatan := public._catatan_tunai_investasi(r.tipe, v_peran,
              v_nama, v_satuan, r.jumlah_satuan, v_nama_tujuan,
              v_satuan_tujuan, r.jumlah_tujuan, r.untung_rugi);
            update transaksi set catatan = v_catatan,
              version = version + 1, updated_at = now()
              where id = v_id and user_id = v_uid and deleted_at is null
                and catatan is distinct from v_catatan;
          end if;
        end loop;
      end loop;
      v_hasil := jsonb_build_object('status','ok','version',v_aset.version + 1);
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  end;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_aset_koreksi(uuid,text,uuid,text,text,text,int) from public, anon;
grant execute on function public.investasi_aset_koreksi(uuid,text,uuid,text,text,text,int) to authenticated;

-- Penanda 44 mengikuti pola bungkus 0043.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0043'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0043;
  end if;
end $$;
revoke all on function public.penanda_migrasi_0043() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0043() || jsonb_build_object(
    'versi', 44,
    'investasi_0044',
      (select count(distinct p.proname) from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in ('investasi_koreksi','investasi_aset_koreksi')
          and p.prosrc like '%investasi_0044%') = 2
  );
end $$;
revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090045_jam_pindah_saldo.sql =====
-- 0045: Jam + catatan Pindah Saldo ikut ke server.
-- Akar bug Boss 14 Des 2026: RPC pindah_saldo (0036) tidak menerima
-- jam/catatan, insert transaksi tanpa jam -> default kolom '00:00',
-- catatan ''. Baris lokal awalnya benar (jam form), lalu pull sync
-- menimpa dengan baris server 00:00. Transaksi biasa + bayar_utang
-- sudah membawa jam (0035); hanya pindah yang tertinggal.
-- Fungsi disalin persis 0036 (guard_op_racun_0027 +
-- guard_saldo_tidak_minus_0036 dipertahankan sebagai bukti penanda),
-- ditambah p_jam/p_catatan ber-default supaya klien lama tetap jalan.
-- Signature lama di-drop agar panggilan named-param tidak ambigu.
-- Gerbang klien naik ke 45: terapkan migrasi ini DULU, baru deploy
-- klien gerbang 45. PENTING: terapkan file UTUH apa adanya (komentar
-- penanda jam_pindah_0045 adalah bukti penanda_migrasi). Idempoten.

drop function if exists public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text);

create or replace function public.pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_dari_id uuid, p_ke_id uuid,
  p_jumlah bigint, p_tanggal date,
  p_jam time default null, p_catatan text default '',
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
begin
  -- jam_pindah_0045
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return case when v_hasil->>'status' = 'ok'
      then v_hasil || '{"status":"duplikat"}'::jsonb else coalesce(v_hasil,'{"status":"duplikat"}'::jsonb) end;
  end if;
  -- guard_op_racun_0027: nominal/akun sama = tidak_valid tercatat di ledger.
  if p_jumlah is null or p_tanggal is null or p_jumlah <= 0
     or p_dari_id is null or p_ke_id is null or p_dari_id = p_ke_id then
    v_hasil := '{"status":"tidak_valid","alasan":"pindah_tidak_valid"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
  end if;
  perform 1 from akun where id in (p_dari_id, p_ke_id)
    and user_id = v_uid and deleted_at is null order by id for update;
  get diagnostics v_baris = row_count;
  if v_baris <> 2 then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif (select saldo_cache from akun where id = p_dari_id) < p_jumlah then
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb; -- guard_saldo_tidak_minus_0036
  elsif exists (select 1 from transaksi where id = p_transaksi_id) then
    v_hasil := '{"status":"konflik"}'::jsonb;
  else
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,dari_id,ke_id,tanggal,jam,catatan)
      values (p_transaksi_id, v_uid, 'pindah', p_jumlah, null, p_dari_id, p_ke_id, p_tanggal,
              coalesce(p_jam, '00:00'::time), left(coalesce(p_catatan, ''), 500)); -- jam_pindah_0045
    update akun set saldo_cache = saldo_cache - p_jumlah, version = version + 1, updated_at = now()
      where id = p_dari_id and user_id = v_uid;
    update akun set saldo_cache = saldo_cache + p_jumlah, version = version + 1, updated_at = now()
      where id = p_ke_id and user_id = v_uid;
    v_hasil := jsonb_build_object('status','ok','transaksi_id',p_transaksi_id);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,time,text,text) from public, anon;
grant execute on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,time,text,text) to authenticated;

-- Penanda 45 mengikuti pola bungkus 0044.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0044'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0044;
  end if;
end $$;
revoke all on function public.penanda_migrasi_0044() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0044() || jsonb_build_object(
    'versi', 45,
    'jam_pindah_0045',
      exists (select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%jam_pindah_0045%')
  );
end $$;
revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;

-- ===== 202612090046_rincian_utang.sql =====
-- 0046: Rincian item utang/piutang/cicilan + catatan (deskripsi) ikut sync.
-- Contoh Boss 23 Des 2026: tagihan Spaylater Rp154.146 terdiri 7 item
-- BNPL + Installment; rincian disimpan array JSON di baris utang
-- (nama, nominal, kelompok, tenor, status), total dicek di klien.
-- Kolom deskripsi sekalian dibuat: klien sudah mengirim catatan utang
-- tetapi kolom/allowlist server belum ada sehingga catatan hilang saat sync.
-- terapkan_op disalin persis 0042 + deskripsi/rincian di allowlist utang;
-- impor_baris disalin persis 0043 + deskripsi/rincian cabang utang.
-- Gerbang klien naik ke 46: terapkan migrasi ini DULU, baru deploy klien.
-- PENTING: terapkan file UTUH apa adanya (komentar penanda rincian_0046
-- adalah bukti penanda_migrasi). Idempoten.

alter table public.utang add column if not exists deskripsi text not null default '';
alter table public.utang add column if not exists rincian jsonb not null default '[]'::jsonb;

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  -- rincian_0046
  if v_uid is null then raise exception 'tidak login'; end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;

  -- guard_op_tidak_diizinkan_0031: tabel/operasi di luar allowlist atau
  -- payload bukan objek JSON = tidak_valid tersimpan, bukan raise P0001
  -- yang di-retry klien selamanya dan memacetkan antrean.
  if p_tabel is null or p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi is null or p_operasi not in ('insert','update','delete')
     or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    v_hasil := '{"status":"tidak_valid","alasan":"op_tidak_diizinkan"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
  end if;


  -- guard_baris_aktif_0022: update/delete hanya baris aktif.
  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    -- guard_op_racun_umum_0030: kategori_id bukan uuid = tidak_valid,
    -- bukan exception cast sebelum blok exception di bawah.
    if nullif(p_payload->>'kategori_id','') is not null
       and (p_payload->>'kategori_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','deskripsi','rincian','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','tgl_diberikan','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,deskripsi,rincian,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,tgl_diberikan,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.deskripsi,''), coalesce(r.rincian,'[]'::jsonb), coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, r.tgl_diberikan, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version and deleted_at is null for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        elsif (p_payload->>'total')::bigint is null or (p_payload->>'total')::bigint <= 0 then
          -- guard_total_utang_0026: total tidak valid = tidak_valid,
          -- bukan exception check-constraint yang meracuni antrean op.
          v_hasil := '{"status":"tidak_valid","alasan":"total_tidak_valid"}'::jsonb;
        elsif (p_payload->>'total')::bigint < (v_old_total - v_old_sisa) then
          -- guard_total_utang_0026: total di bawah yang sudah terbayar
          -- akan meng-clamp sisa ke 0/Lunas dan menyembunyikan kelebihan
          -- bayar; jadikan konflik manual. Total = terbayar tetap lunas.
          v_hasil := '{"status":"konflik","alasan":"total_di_bawah_terbayar"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            deskripsi = coalesce(p_payload->>'deskripsi', deskripsi),
            rincian = case when p_payload ? 'rincian' then coalesce(p_payload->'rincian','[]'::jsonb) else rincian end,
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            tgl_diberikan = case when p_payload ? 'tgl_diberikan'
              then nullif(p_payload->>'tgl_diberikan','')::date else tgl_diberikan end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4 and t.deleted_at is null',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    -- guard_op_racun_umum_0030: payload tidak valid deterministik
    -- (total<=0, jenis/arah salah, batas negatif, cast gagal) menjadi
    -- tidak_valid tersimpan, bukan exception yang di-retry selamanya.
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

-- impor_baris: sama seperti 0042 + cabang investasi
-- (komentar penanda lama dipertahankan utuh).
create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  -- impor_ulang_rekening_0032 impor_ulang_pindah_0033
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
    on conflict (id) do update set saldo_awal = excluded.saldo_awal
      where public.akun.user_id = v_uid
        and public.akun.saldo_awal is distinct from excluded.saldo_awal;
  elsif p_tabel = 'kategori' then
    insert into public.kategori (id, user_id, nama, jenis, deleted_at)
    select id, v_uid, nama, jenis, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'utang' then
    insert into public.utang (id, user_id, nama_pihak, deskripsi, rincian, arah, tipe, total,
      sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan, status, deleted_at)
    select id, v_uid, nama_pihak, coalesce(deskripsi, ''), coalesce(rincian, '[]'::jsonb),
      coalesce(arah, 'utang'), coalesce(tipe, 'Utang'),
      total, sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan,
      coalesce(status, 'Belum Lunas'), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama_pihak text, deskripsi text, rincian jsonb, arah text, tipe text, total bigint,
      sisa_cache bigint, cicilan_per_bulan bigint, tgl_jatuh_tempo date, tgl_diberikan date,
      status text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'transaksi' then
    insert into public.transaksi (id, user_id, jenis, jumlah, akun_id, dari_id,
      ke_id, kategori_id, utang_id, pembayaran_utang_id, tanggal, jam,
      catatan, ref_struk, investasi_transaksi_id, investasi_tipe, investasi_peran, deleted_at)
    select id, v_uid, jenis, jumlah, akun_id, dari_id, ke_id, kategori_id,
      utang_id, pembayaran_utang_id, tanggal, coalesce(jam, '00:00'::time),
      coalesce(catatan, ''), nullif(left(trim(coalesce(ref_struk, '')), 40), ''),
      investasi_transaksi_id, investasi_tipe, investasi_peran, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, jenis text, jumlah bigint, akun_id uuid, dari_id uuid,
      ke_id uuid, kategori_id uuid, utang_id uuid, pembayaran_utang_id uuid,
      tanggal date, jam time, catatan text, ref_struk text,
      investasi_transaksi_id uuid, investasi_tipe text, investasi_peran text,
      deleted_at timestamptz)
    on conflict (id) do update set jenis = excluded.jenis,
        akun_id = excluded.akun_id, dari_id = excluded.dari_id,
        ke_id = excluded.ke_id
      where public.transaksi.user_id = v_uid
        and (public.transaksi.jenis is distinct from excluded.jenis
          or public.transaksi.akun_id is distinct from excluded.akun_id
          or public.transaksi.dari_id is distinct from excluded.dari_id
          or public.transaksi.ke_id is distinct from excluded.ke_id);
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict (id) do update set akun_id = excluded.akun_id
      where public.pembayaran_utang.user_id = v_uid
        and public.pembayaran_utang.akun_id is distinct from excluded.akun_id;
  elsif p_tabel = 'budget' then
    insert into public.budget (id, user_id, kategori_id, bulan, batas, deleted_at)
    select id, v_uid, kategori_id, bulan, batas, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, kategori_id uuid, bulan text, batas bigint,
      deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'investasi_aset' then
    -- investasi_0043: aset impor apa adanya (jumlah/modal/harga manual);
    -- saldo tunai tetap dibangun dari baris transaksi pokok/fee/hasil.
    insert into public.investasi_aset (id, user_id, nama, jenis, satuan,
      jumlah, modal_total, harga_sekarang, deleted_at)
    select id, v_uid, nama, jenis, satuan, jumlah, modal_total,
      harga_sekarang, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, satuan text, jumlah numeric,
      modal_total bigint, harga_sekarang bigint, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'investasi_transaksi' then
    -- investasi_0043: dipanggil dua tahap klien — sebelum transaksi
    -- (tautan transaksi_*_id kosong) lalu sesudahnya untuk memasang
    -- tautan; on conflict hanya memperbarui tautan milik sendiri.
    insert into public.investasi_transaksi (id, user_id, aset_id, aset_tujuan_id,
      akun_id, tipe, jumlah_satuan, harga_per_satuan, nilai_transaksi,
      jumlah_tujuan, harga_tujuan, nilai_tujuan, fee,
      modal_terlepas, untung_rugi, tanggal, jam,
      transaksi_pokok_id, transaksi_pokok_tujuan_id, transaksi_fee_id,
      transaksi_hasil_id, deleted_at)
    select id, v_uid, aset_id, aset_tujuan_id, akun_id, tipe, jumlah_satuan,
      harga_per_satuan, nilai_transaksi, jumlah_tujuan, harga_tujuan,
      nilai_tujuan, fee, modal_terlepas, untung_rugi,
      tanggal, coalesce(jam, '00:00'::time),
      transaksi_pokok_id, transaksi_pokok_tujuan_id, transaksi_fee_id,
      transaksi_hasil_id, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, aset_id uuid, aset_tujuan_id uuid, akun_id uuid, tipe text,
      jumlah_satuan numeric, harga_per_satuan bigint, nilai_transaksi bigint,
      jumlah_tujuan numeric, harga_tujuan bigint, nilai_tujuan bigint,
      fee bigint, modal_terlepas bigint, untung_rugi bigint, tanggal date,
      jam time, transaksi_pokok_id uuid, transaksi_pokok_tujuan_id uuid,
      transaksi_fee_id uuid, transaksi_hasil_id uuid, deleted_at timestamptz)
    on conflict (id) do update set
        transaksi_pokok_id = excluded.transaksi_pokok_id,
        transaksi_pokok_tujuan_id = excluded.transaksi_pokok_tujuan_id,
        transaksi_fee_id = excluded.transaksi_fee_id,
        transaksi_hasil_id = excluded.transaksi_hasil_id
      where public.investasi_transaksi.user_id = v_uid;
  else
    raise exception 'tabel impor tidak dikenal: %', p_tabel;
  end if;

  get diagnostics v_n = row_count;
  return jsonb_build_object('status', 'ok', 'dimasukkan', v_n);
end $$;

revoke all on function public.impor_baris(text, jsonb) from public, anon;
grant execute on function public.impor_baris(text, jsonb) to authenticated;

-- Penanda 46 mengikuti pola bungkus 0045.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0045'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0045;
  end if;
end $$;
revoke all on function public.penanda_migrasi_0045() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0045() || jsonb_build_object(
    'versi', 46,
    'rincian_0046',
      exists (select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%rincian_0046%')
  );
end $$;
revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;
commit;
