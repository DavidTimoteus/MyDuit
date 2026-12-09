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
