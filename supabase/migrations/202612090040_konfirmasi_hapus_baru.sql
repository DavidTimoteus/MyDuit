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
