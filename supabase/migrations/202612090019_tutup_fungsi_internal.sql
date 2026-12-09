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
