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
