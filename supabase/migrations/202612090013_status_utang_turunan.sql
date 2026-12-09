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
