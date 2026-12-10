-- 0038: hapus khusus tuntas. Guard 0024/0028 mengembalikan konflik
-- deterministik (pembayaran_sudah_terhapus / utang_sudah_terhapus /
-- akun_tidak_aktif) yang tidak pernah bisa selesai lewat "pakai versi
-- saya": op antre ulang bentrok lagi selamanya dan kartu konflik
-- kembali identik tanpa pesan (bug Boss 10 Des 2026 20:31). Kini
-- penghapusan diselesaikan tepat sekali tanpa memulihkan cache dobel:
-- pembayaran sudah terhapus -> transaksi pasangan saja yang dihapus,
-- cache tidak disentuh; utang/akun soft-delete -> cache baris itu tetap
-- disesuaikan (konsisten bila dipulihkan/rekonsiliasi); baris pasangan
-- hilang -> yang ada disesuaikan/dihapus; transaksi target tidak ada
-- -> duplikat (tujuan hapus tercapai). Tautan tidak cocok tetap konflik.

create or replace function public.hapus_pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid for update;
  if not found then
    -- hapus_khusus_tuntas_0038: target sudah tidak ada = tujuan tercapai.
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif v_tx.jenis <> 'pindah' then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    -- guard_hapus_khusus_0028 diteruskan 0038: akun pasangan yang
    -- soft-delete tetap disesuaikan cache-nya; akun hilang dilewati.
    update akun set saldo_cache = saldo_cache + v_tx.jumlah,
      version = version + 1, updated_at = now()
      where id = v_tx.dari_id and user_id = v_uid;
    update akun set saldo_cache = saldo_cache - v_tx.jumlah,
      version = version + 1, updated_at = now()
      where id = v_tx.ke_id and user_id = v_uid;
    update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
      where id = p_transaksi_id;
    v_hasil := jsonb_build_object('status','ok','version',v_tx.version + 1);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.hapus_pindah_saldo(uuid,uuid,int,text) from public, anon;
grant execute on function public.hapus_pindah_saldo(uuid,uuid,int,text) to authenticated;

create or replace function public.hapus_pembayaran_utang(
  p_op_id uuid, p_transaksi_id uuid, p_base_version int default null,
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_tx public.transaksi%rowtype;
  v_bayar public.pembayaran_utang%rowtype;
  v_utang public.utang%rowtype;
  v_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'hapus_pembayaran_utang')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid for update;
  if not found then
    -- hapus_khusus_tuntas_0038: target sudah tidak ada = tujuan tercapai.
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif v_tx.pembayaran_utang_id is null then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    select * into v_bayar from pembayaran_utang
      where id = v_tx.pembayaran_utang_id and user_id = v_uid for update;
    select * into v_utang from utang
      where id = v_tx.utang_id and user_id = v_uid for update;
    if v_bayar.id is not null and (
       v_bayar.utang_id is distinct from v_tx.utang_id
       or v_bayar.akun_id is distinct from v_tx.akun_id
       or v_bayar.transaksi_id is distinct from v_tx.id) then
      -- guard_hapus_khusus_0028: tautan pembayaran tidak cocok dengan
      -- transaksi pasangannya (impor tidak konsisten) tetap konflik.
      v_hasil := '{"status":"konflik","alasan":"tautan_tidak_cocok"}'::jsonb;
    elsif v_bayar.id is not null and v_bayar.deleted_at is not null then
      -- guard_pembayaran_aktif_0024 diteruskan 0038
      -- (pembayaran_sudah_terhapus): cache sudah dipulihkan saat
      -- pembayaran dihapus, jadi hanya transaksi pasangan yang
      -- dihapus sekarang; saldo/sisa tidak berubah kedua kalinya.
      update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
        where id = p_transaksi_id;
      v_hasil := jsonb_build_object('status','ok','sisa',v_utang.sisa_cache);
    else
      -- Utang/akun soft-delete atau hilang tidak lagi memblokir:
      -- baris yang ada disesuaikan tepat sekali, lalu pasangan dihapus.
      v_sisa := case when v_utang.id is not null and v_bayar.id is not null
        then least(v_utang.total, v_utang.sisa_cache + v_bayar.kredit)
        else v_utang.sisa_cache end;
      update akun set saldo_cache = saldo_cache
          + case when coalesce(v_utang.arah, case when v_tx.jenis = 'pemasukan' then 'piutang' else 'utang' end) = 'piutang'
              then -coalesce(v_bayar.jumlah, v_tx.jumlah)
              else coalesce(v_bayar.jumlah, v_tx.jumlah) end,
        version = version + 1, updated_at = now()
        where id = v_tx.akun_id and user_id = v_uid;
      if v_utang.id is not null and v_bayar.id is not null then
        update utang set sisa_cache = v_sisa,
          status = case when v_sisa = 0 then 'Lunas' else 'Belum Lunas' end,
          version = version + 1, updated_at = now() where id = v_utang.id;
      end if;
      if v_bayar.id is not null then
        update pembayaran_utang set deleted_at = now(), version = version + 1, updated_at = now()
          where id = v_bayar.id;
      end if;
      update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
        where id = p_transaksi_id;
      v_hasil := jsonb_build_object('status','ok','sisa',v_sisa);
    end if;
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.hapus_pembayaran_utang(uuid,uuid,int,text) from public, anon;
grant execute on function public.hapus_pembayaran_utang(uuid,uuid,int,text) to authenticated;
