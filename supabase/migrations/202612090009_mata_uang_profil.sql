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
