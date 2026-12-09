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
