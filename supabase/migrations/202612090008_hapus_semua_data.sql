-- Hapus total data milik pemanggil (mode Supabase). Sebelumnya zona bahaya
-- di UI dimatikan di mode Supabase karena belum ada jalur server.
-- Keamanan: security definer dengan search_path tetap, hanya baris
-- auth.uid(), konfirmasi teks persis, anon/public dicabut. Akun auth dan
-- profil TIDAK dihapus (setara hapusSemuaData Firestore: login tetap ada);
-- hapus akun login butuh jalur admin terpisah, bukan dari klien.
-- Urutan hapus mengikuti FK komposit (anak sebelum induk).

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
  if p_konfirmasi is distinct from 'HAPUS SEMUA' then
    raise exception 'konfirmasi tidak cocok';
  end if;
  -- FK transaksi <-> pembayaran_utang sirkular: putus tautan dulu.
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
  return jsonb_build_object('status', 'ok', 'total', v_total, 'per_tabel', v_per);
end $$;

revoke all on function public.hapus_semua_data(text) from public, anon;
grant execute on function public.hapus_semua_data(text) to authenticated;
