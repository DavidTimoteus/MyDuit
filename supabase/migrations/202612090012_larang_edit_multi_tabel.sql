-- F-07: larang edit/hapus baris multi-tabel lewat op transaksi umum.
-- Transaksi pembayaran utang dan pindah saldo menyentuh tabel lain
-- (pembayaran_utang, sisa_cache utang, saldo dua akun); mengeditnya lewat
-- terapkan_op_transaksi merusak cache diam-diam. Server mengembalikan
-- konflik agar klien memunculkan pop-up, bukan menerapkan sebagian.
-- Isi fungsi sama dengan migrasi 0006 (ref_struk) + guard di cabang update.
-- trim + maks 40 di server; klien tidak dipercaya).
create or replace function public.terapkan_op_transaksi(
  p_op_id uuid, p_id uuid, p_base_version int, p_data jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_old public.transaksi%rowtype;
  v_jenis text := p_data->>'jenis';
  v_jumlah bigint := (p_data->>'jumlah')::bigint;
  v_akun uuid := nullif(p_data->>'akun_id','')::uuid;
  v_kategori uuid := nullif(p_data->>'kategori_id','')::uuid;
  v_deleted boolean := coalesce((p_data->>'deleted')::boolean, false);
  v_ref_struk text := nullif(btrim(left(coalesce(p_data->>'ref_struk',''), 40)), '');
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op_transaksi')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;

  if v_jenis not in ('pemasukan','pengeluaran') or v_jumlah is null or v_jumlah <= 0 or v_akun is null then
    v_hasil := '{"status":"tidak_valid"}'::jsonb;
  elsif not exists (select 1 from akun where id = v_akun and user_id = v_uid and deleted_at is null)
     or (v_kategori is not null and not exists (
       select 1 from kategori where id = v_kategori and user_id = v_uid and deleted_at is null)) then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif p_base_version = 0 then
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,ref_struk,deleted_at)
      values (p_id, v_uid, v_jenis, v_jumlah, v_akun, v_kategori,
        (p_data->>'tanggal')::date, coalesce(nullif(p_data->>'jam','')::time,'00:00'),
        coalesce(p_data->>'catatan',''), v_ref_struk, case when v_deleted then now() end)
      on conflict (id) do nothing;
    get diagnostics v_baris = row_count;
    if v_baris = 1 then
      if not v_deleted then
        update akun set saldo_cache = saldo_cache + public._delta_transaksi(v_jenis, v_jumlah),
          version = version + 1, updated_at = now() where id = v_akun and user_id = v_uid;
      end if;
      v_hasil := '{"status":"ok","version":1}'::jsonb;
    else
      v_hasil := '{"status":"konflik"}'::jsonb;
    end if;
  else
    select * into v_old from transaksi
      where id = p_id and user_id = v_uid and version = p_base_version for update;
    if not found then
      v_hasil := '{"status":"konflik"}'::jsonb;
    elsif v_old.pembayaran_utang_id is not null or v_old.jenis = 'pindah' then
      -- Baris multi-tabel: edit/hapus hanya lewat RPC khusus
      -- (hapus_pembayaran_utang / hapus_pindah_saldo), bukan op umum.
      v_hasil := '{"status":"konflik"}'::jsonb;
    else
      -- Kunci akun lama+baru urutan tetap untuk mencegah deadlock.
      perform 1 from akun where id in (v_old.akun_id, v_akun) and user_id = v_uid order by id for update;
      if v_old.deleted_at is null and v_old.akun_id is not null then
        update akun set saldo_cache = saldo_cache - public._delta_transaksi(v_old.jenis, v_old.jumlah),
          version = version + 1, updated_at = now() where id = v_old.akun_id and user_id = v_uid;
      end if;
      update transaksi set jenis = v_jenis, jumlah = v_jumlah, akun_id = v_akun,
        kategori_id = v_kategori, tanggal = (p_data->>'tanggal')::date,
        jam = coalesce(nullif(p_data->>'jam','')::time, jam),
        catatan = coalesce(p_data->>'catatan', catatan), ref_struk = v_ref_struk,
        deleted_at = case when v_deleted then now() else null end,
        version = version + 1, updated_at = now()
        where id = p_id;
      if not v_deleted then
        update akun set saldo_cache = saldo_cache + public._delta_transaksi(v_jenis, v_jumlah),
          version = version + 1, updated_at = now() where id = v_akun and user_id = v_uid;
      end if;
      v_hasil := jsonb_build_object('status','ok','version',p_base_version+1);
    end if;
  end if;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;
