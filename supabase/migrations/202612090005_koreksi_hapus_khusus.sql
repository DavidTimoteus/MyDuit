-- RPC khusus yang belum ada di 0001-0004: koreksi saldo akun (update umum
-- akun sengaja menolak saldo_cache), hapus pindah saldo (op transaksi
-- menolak jenis 'pindah'), dan hapus pembayaran utang (sisa utang harus
-- pulih, bukan hanya saldo akun). Semua idempoten via sync_ops, cek versi,
-- dan hanya menyentuh baris milik auth.uid().

create or replace function public.koreksi_saldo(
  p_op_id uuid, p_akun_id uuid, p_saldo_baru bigint,
  p_nama text default null, p_tipe text default null,
  p_base_version int default null, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_akun public.akun%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'koreksi_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_akun from akun
    where id = p_akun_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif p_base_version is not null and v_akun.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_akun.version);
  else
    update akun set saldo_cache = p_saldo_baru,
      nama = coalesce(nullif(p_nama,''), nama),
      tipe = coalesce(nullif(p_tipe,''), tipe),
      version = version + 1, updated_at = now()
      where id = p_akun_id;
    v_hasil := jsonb_build_object('status','ok','version',v_akun.version + 1,
      'delta', p_saldo_baru - v_akun.saldo_cache);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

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
    where id = p_transaksi_id and user_id = v_uid and jenis = 'pindah' for update;
  if not found then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif v_tx.deleted_at is not null then
    v_hasil := '{"status":"duplikat"}'::jsonb;
  elsif p_base_version is not null and v_tx.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_tx.version);
  else
    perform 1 from akun where id in (v_tx.dari_id, v_tx.ke_id)
      and user_id = v_uid order by id for update;
    update akun set saldo_cache = saldo_cache + v_tx.jumlah,
      version = version + 1, updated_at = now() where id = v_tx.dari_id and user_id = v_uid;
    update akun set saldo_cache = saldo_cache - v_tx.jumlah,
      version = version + 1, updated_at = now() where id = v_tx.ke_id and user_id = v_uid;
    update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
      where id = p_transaksi_id;
    v_hasil := jsonb_build_object('status','ok','version',v_tx.version + 1);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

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
    where id = p_transaksi_id and user_id = v_uid and pembayaran_utang_id is not null for update;
  if not found then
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
    if v_bayar.id is null or v_utang.id is null then
      v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
    else
      v_sisa := least(v_utang.total, v_utang.sisa_cache + v_bayar.kredit);
      perform 1 from akun where id = v_tx.akun_id and user_id = v_uid for update;
      update akun set saldo_cache = saldo_cache
          + case when v_utang.arah = 'piutang' then -v_bayar.jumlah else v_bayar.jumlah end,
        version = version + 1, updated_at = now()
        where id = v_tx.akun_id and user_id = v_uid;
      update utang set sisa_cache = v_sisa,
        status = case when v_sisa = 0 then 'Lunas' else 'Belum Lunas' end,
        version = version + 1, updated_at = now() where id = v_utang.id;
      update pembayaran_utang set deleted_at = now(), version = version + 1, updated_at = now()
        where id = v_bayar.id;
      update transaksi set deleted_at = now(), version = version + 1, updated_at = now()
        where id = p_transaksi_id;
      v_hasil := jsonb_build_object('status','ok','sisa',v_sisa);
    end if;
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) from public, anon;
revoke all on function public.hapus_pindah_saldo(uuid,uuid,int,text) from public, anon;
revoke all on function public.hapus_pembayaran_utang(uuid,uuid,int,text) from public, anon;
grant execute on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) to authenticated;
grant execute on function public.hapus_pindah_saldo(uuid,uuid,int,text) to authenticated;
grant execute on function public.hapus_pembayaran_utang(uuid,uuid,int,text) to authenticated;
