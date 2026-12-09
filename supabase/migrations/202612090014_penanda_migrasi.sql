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
