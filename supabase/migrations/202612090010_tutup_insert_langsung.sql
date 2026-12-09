-- F-03 (audit migrasi): tutup insert langsung ke tabel data.
-- Sebelumnya klien bisa POST /rest/v1/<tabel> melewati outbox/RPC,
-- sehingga integritas sync/idempotensi hilang. Impor backup dan
-- pembuatan profil kini lewat RPC security definer di bawah;
-- semua mutasi normal sudah lewat terapkan_op*/bayar_utang/dll.
-- RPC memaksa user_id = auth.uid() dan version = 1, mengabaikan
-- user_id/version/created_at dari payload (least privilege, OWASP).

create or replace function public.pastikan_profil(p_nama text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'PERLU_LOGIN'; end if;
  insert into public.profil (user_id, nama)
  values (v_uid, left(coalesce(p_nama, ''), 200))
  on conflict (user_id) do nothing;
  return jsonb_build_object('status', 'ok');
end $$;

-- Impor baris backup per tabel (whitelist). ID deterministik dari
-- klien + on conflict do nothing membuat impor ulang idempoten.
create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  if v_uid is null then raise exception 'PERLU_LOGIN'; end if;
  if p_baris is null or jsonb_typeof(p_baris) <> 'array' then
    raise exception 'p_baris harus array JSON';
  end if;
  if jsonb_array_length(p_baris) > 10000 then
    raise exception 'p_baris melebihi 10000 baris per panggilan';
  end if;

  if p_tabel = 'akun' then
    insert into public.akun (id, user_id, nama, tipe, saldo_cache, deleted_at)
    select id, v_uid, nama, coalesce(tipe, 'Lainnya'), coalesce(saldo_cache, 0), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, tipe text, saldo_cache bigint, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'kategori' then
    insert into public.kategori (id, user_id, nama, jenis, deleted_at)
    select id, v_uid, nama, jenis, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'utang' then
    insert into public.utang (id, user_id, nama_pihak, arah, tipe, total,
      sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, status, deleted_at)
    select id, v_uid, nama_pihak, coalesce(arah, 'utang'), coalesce(tipe, 'Utang'),
      total, sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo,
      coalesce(status, 'Belum Lunas'), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama_pihak text, arah text, tipe text, total bigint,
      sisa_cache bigint, cicilan_per_bulan bigint, tgl_jatuh_tempo date,
      status text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'transaksi' then
    insert into public.transaksi (id, user_id, jenis, jumlah, akun_id, dari_id,
      ke_id, kategori_id, utang_id, pembayaran_utang_id, tanggal, jam,
      catatan, ref_struk, deleted_at)
    select id, v_uid, jenis, jumlah, akun_id, dari_id, ke_id, kategori_id,
      utang_id, pembayaran_utang_id, tanggal, coalesce(jam, '00:00'::time),
      coalesce(catatan, ''), nullif(left(trim(coalesce(ref_struk, '')), 40), ''),
      deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, jenis text, jumlah bigint, akun_id uuid, dari_id uuid,
      ke_id uuid, kategori_id uuid, utang_id uuid, pembayaran_utang_id uuid,
      tanggal date, jam time, catatan text, ref_struk text,
      deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'budget' then
    insert into public.budget (id, user_id, kategori_id, bulan, batas, deleted_at)
    select id, v_uid, kategori_id, bulan, batas, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, kategori_id uuid, bulan text, batas bigint,
      deleted_at timestamptz)
    on conflict do nothing;
  else
    raise exception 'tabel impor tidak dikenal: %', p_tabel;
  end if;

  get diagnostics v_n = row_count;
  return jsonb_build_object('status', 'ok', 'dimasukkan', v_n);
end $$;

revoke all on function public.pastikan_profil(text) from public, anon;
revoke all on function public.impor_baris(text, jsonb) from public, anon;
grant execute on function public.pastikan_profil(text) to authenticated;
grant execute on function public.impor_baris(text, jsonb) to authenticated;

-- Tutup jalur insert langsung: cabut privilege + hapus policy insert.
-- Select dan update kolom aman (0004/0009) tetap; tulis lewat RPC.
revoke insert on public.profil, public.akun, public.kategori, public.utang,
  public.transaksi, public.pembayaran_utang, public.budget from authenticated;
drop policy if exists profil_insert on public.profil;
drop policy if exists akun_insert on public.akun;
drop policy if exists kategori_insert on public.kategori;
drop policy if exists utang_insert on public.utang;
drop policy if exists transaksi_insert on public.transaksi;
drop policy if exists pembayaran_utang_insert on public.pembayaran_utang;
drop policy if exists budget_insert on public.budget;
