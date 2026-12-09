-- Agregat bulanan + rekonsiliasi (syarat audit Fable, dibangun di Postgres).
create or replace view ringkasan_bulanan
with (security_invoker = true) as
select user_id,
  to_char(tanggal, 'YYYY-MM') as bulan,
  sum(jumlah) filter (where jenis = 'pemasukan') as pemasukan,
  sum(jumlah) filter (where jenis = 'pengeluaran') as pengeluaran,
  count(*) as jumlah_transaksi
from transaksi
where deleted_at is null
group by user_id, to_char(tanggal, 'YYYY-MM');

-- Rekonsiliasi: sisa utang hitung ulang vs cache, hanya milik pemanggil.
create or replace function rekonsiliasi_utang()
returns table (utang_id uuid, nama_pihak text, sisa_cache bigint, sisa_hitung bigint, selisih bigint)
language sql stable security definer set search_path = public as $$
  select u.id, u.nama_pihak, u.sisa_cache,
    greatest(0, u.total - coalesce(sum(p.kredit) filter (where p.deleted_at is null), 0)),
    u.sisa_cache - greatest(0, u.total - coalesce(sum(p.kredit) filter (where p.deleted_at is null), 0))
  from utang u
  left join pembayaran_utang p on p.utang_id = u.id and p.user_id = u.user_id
  where u.user_id = auth.uid() and u.deleted_at is null
  group by u.id, u.nama_pihak, u.sisa_cache, u.total
$$;
