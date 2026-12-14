-- 0045: Jam + catatan Pindah Saldo ikut ke server.
-- Akar bug Boss 14 Des 2026: RPC pindah_saldo (0036) tidak menerima
-- jam/catatan, insert transaksi tanpa jam -> default kolom '00:00',
-- catatan ''. Baris lokal awalnya benar (jam form), lalu pull sync
-- menimpa dengan baris server 00:00. Transaksi biasa + bayar_utang
-- sudah membawa jam (0035); hanya pindah yang tertinggal.
-- Fungsi disalin persis 0036 (guard_op_racun_0027 +
-- guard_saldo_tidak_minus_0036 dipertahankan sebagai bukti penanda),
-- ditambah p_jam/p_catatan ber-default supaya klien lama tetap jalan.
-- Signature lama di-drop agar panggilan named-param tidak ambigu.
-- Gerbang klien naik ke 45: terapkan migrasi ini DULU, baru deploy
-- klien gerbang 45. PENTING: terapkan file UTUH apa adanya (komentar
-- penanda jam_pindah_0045 adalah bukti penanda_migrasi). Idempoten.

drop function if exists public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text);

create or replace function public.pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_dari_id uuid, p_ke_id uuid,
  p_jumlah bigint, p_tanggal date,
  p_jam time default null, p_catatan text default '',
  p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
begin
  -- jam_pindah_0045
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'pindah_saldo')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return case when v_hasil->>'status' = 'ok'
      then v_hasil || '{"status":"duplikat"}'::jsonb else coalesce(v_hasil,'{"status":"duplikat"}'::jsonb) end;
  end if;
  -- guard_op_racun_0027: nominal/akun sama = tidak_valid tercatat di ledger.
  if p_jumlah is null or p_tanggal is null or p_jumlah <= 0
     or p_dari_id is null or p_ke_id is null or p_dari_id = p_ke_id then
    v_hasil := '{"status":"tidak_valid","alasan":"pindah_tidak_valid"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
  end if;
  perform 1 from akun where id in (p_dari_id, p_ke_id)
    and user_id = v_uid and deleted_at is null order by id for update;
  get diagnostics v_baris = row_count;
  if v_baris <> 2 then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif (select saldo_cache from akun where id = p_dari_id) < p_jumlah then
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb; -- guard_saldo_tidak_minus_0036
  elsif exists (select 1 from transaksi where id = p_transaksi_id) then
    v_hasil := '{"status":"konflik"}'::jsonb;
  else
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,dari_id,ke_id,tanggal,jam,catatan)
      values (p_transaksi_id, v_uid, 'pindah', p_jumlah, null, p_dari_id, p_ke_id, p_tanggal,
              coalesce(p_jam, '00:00'::time), left(coalesce(p_catatan, ''), 500)); -- jam_pindah_0045
    update akun set saldo_cache = saldo_cache - p_jumlah, version = version + 1, updated_at = now()
      where id = p_dari_id and user_id = v_uid;
    update akun set saldo_cache = saldo_cache + p_jumlah, version = version + 1, updated_at = now()
      where id = p_ke_id and user_id = v_uid;
    v_hasil := jsonb_build_object('status','ok','transaksi_id',p_transaksi_id);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,time,text,text) from public, anon;
grant execute on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,time,text,text) to authenticated;

-- Penanda 45 mengikuti pola bungkus 0044.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0044'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0044;
  end if;
end $$;
revoke all on function public.penanda_migrasi_0044() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0044() || jsonb_build_object(
    'versi', 45,
    'jam_pindah_0045',
      exists (select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%jam_pindah_0045%')
  );
end $$;
revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;
