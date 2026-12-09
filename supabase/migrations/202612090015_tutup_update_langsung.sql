-- F-03 lanjutan (OWASP least privilege): UPDATE langsung via PostgREST
-- masih terbuka per kolom sejak 0004 (nama/tipe/deleted_at akun, arah/tipe
-- utang, batas budget, deleted_at pembayaran, tautan transaksi). Itu
-- melewati version/konflik outbox dan cache saldo/sisa: soft-delete atau
-- ubah baris tanpa op membuat perangkat lain tidak pernah melihatnya.
-- Semua mutasi sah sudah lewat RPC (terapkan_op*, bayar/pindah/koreksi/
-- hapus khusus, impor_baris); satu-satunya PATCH klien tersisa adalah
-- tautan transaksi->pembayaran saat impor dan profil.mata_uang.
-- Tautan impor pindah ke RPC tervalidasi, UPDATE tabel data dicabut,
-- profil hanya mata_uang/mata_uang_ditetapkan/updated_at.

create or replace function public.tautkan_pembayaran_impor(
  p_transaksi_id uuid, p_pembayaran_id uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_tx public.transaksi%rowtype;
  v_bayar public.pembayaran_utang%rowtype;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  select * into v_tx from transaksi
    where id = p_transaksi_id and user_id = v_uid for update;
  if not found then raise exception 'transaksi tidak ditemukan'; end if;
  select * into v_bayar from pembayaran_utang
    where id = p_pembayaran_id and user_id = v_uid for update;
  if not found then raise exception 'pembayaran tidak ditemukan'; end if;
  -- Pasangan harus konsisten dua arah; tautan lama yang beda tidak ditimpa.
  if v_bayar.transaksi_id is not null and v_bayar.transaksi_id <> p_transaksi_id then
    raise exception 'pembayaran sudah tertaut transaksi lain';
  end if;
  if v_tx.pembayaran_utang_id is not null
     and v_tx.pembayaran_utang_id <> p_pembayaran_id then
    raise exception 'transaksi sudah tertaut pembayaran lain';
  end if;
  if exists (select 1 from transaksi
             where pembayaran_utang_id = p_pembayaran_id
               and id <> p_transaksi_id) then
    raise exception 'pembayaran sudah tertaut transaksi lain';
  end if;
  update transaksi set pembayaran_utang_id = p_pembayaran_id
    where id = p_transaksi_id and user_id = v_uid;
  update pembayaran_utang set transaksi_id = p_transaksi_id
    where id = p_pembayaran_id and user_id = v_uid and transaksi_id is null;
  return jsonb_build_object('status', 'ok');
end $$;

revoke all on function public.tautkan_pembayaran_impor(uuid, uuid) from public, anon;
grant execute on function public.tautkan_pembayaran_impor(uuid, uuid) to authenticated;

revoke update on public.akun, public.kategori, public.utang,
  public.transaksi, public.pembayaran_utang, public.budget from authenticated;
drop policy if exists akun_update on public.akun;
drop policy if exists kategori_update on public.kategori;
drop policy if exists utang_update on public.utang;
drop policy if exists transaksi_update on public.transaksi;
drop policy if exists pembayaran_utang_update on public.pembayaran_utang;
drop policy if exists budget_update on public.budget;

-- Profil: nama ditulis pastikan_profil (RPC), klien hanya basis mata uang.
revoke update on public.profil from authenticated;
grant update (mata_uang, mata_uang_ditetapkan, updated_at)
  on public.profil to authenticated;

-- Penanda naik ke 15: buktikan UPDATE langsung tertutup dari katalog grant.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 15,
    'guard_multi_tabel', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%pembayaran_utang_id is not null%'
    ),
    'status_utang_turunan',
      exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and t.tgname = 'utang_status_turunan' and not t.tgisinternal
      ) and exists (
        select 1 from pg_catalog.pg_constraint k
        join pg_catalog.pg_class c on c.oid = k.conrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'utang'
          and k.conname = 'utang_status_turunan'
      ),
    'update_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.akun', 'update')
      and not has_table_privilege('authenticated', 'public.kategori', 'update')
      and not has_table_privilege('authenticated', 'public.utang', 'update')
      and not has_table_privilege('authenticated', 'public.transaksi', 'update')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'update')
      and not has_table_privilege('authenticated', 'public.budget', 'update')
      and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
      )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;
