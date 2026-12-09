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
