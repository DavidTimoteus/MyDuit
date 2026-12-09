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
