-- Pengerasan 0034 (BELUM terpasang produksi sampai dashboard apply):
-- audit append-only, purge soft-delete >=90 hari, batas op per user.
-- Gerbang klien tetap 33 agar aplikasi live tidak terkunci sebelum apply.

create table if not exists public.audit_keamanan (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  aksi text not null check (aksi in ('hapus_semua_data','purge_soft_delete','hapus_akun')),
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) <= 4096),
  created_at timestamptz not null default now()
);
create index if not exists audit_keamanan_user_created_idx
  on public.audit_keamanan (user_id, created_at desc);
alter table public.audit_keamanan enable row level security;
alter table public.audit_keamanan force row level security;
drop policy if exists audit_keamanan_select on public.audit_keamanan;
create policy audit_keamanan_select on public.audit_keamanan
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.audit_keamanan from public, anon, authenticated;
grant select on table public.audit_keamanan to authenticated;

create index if not exists sync_ops_user_created_idx
  on public.sync_ops (user_id, created_at desc);
create or replace function public._batas_op()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- 300 op/menit/user: jauh di atas pemakaian manusia/outbox normal,
  -- menahan loop klien rusak dan penyalahgunaan RPC terautentikasi.
  if (select count(*) from public.sync_ops
      where user_id = new.user_id and created_at > now() - interval '1 minute') >= 300 then
    raise exception 'BATAS_OP: terlalu banyak operasi, coba lagi sebentar';
  end if;
  return new;
end $$;
revoke all on function public._batas_op() from public, anon, authenticated;
drop trigger if exists sync_ops_batas_op on public.sync_ops;
create trigger sync_ops_batas_op before insert on public.sync_ops
  for each row execute function public._batas_op();

create or replace function public.purge_soft_delete(p_hari int default 90)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_batas timestamptz;
  v_total int := 0;
  v_n int;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_hari is null or p_hari < 90 or p_hari > 3650 then
    raise exception 'retensi purge harus 90..3650 hari';
  end if;
  v_batas := now() - make_interval(days => p_hari);
  update public.transaksi set pembayaran_utang_id = null
    where user_id = v_uid and deleted_at < v_batas and pembayaran_utang_id is not null;
  delete from public.mutasi_log where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.pembayaran_utang where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.transaksi where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.budget where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.utang u where u.user_id = v_uid and u.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t where t.utang_id = u.id)
    and not exists (select 1 from public.pembayaran_utang p where p.utang_id = u.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.kategori k where k.user_id = v_uid and k.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t where t.kategori_id = k.id)
    and not exists (select 1 from public.budget b where b.kategori_id = k.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.akun a where a.user_id = v_uid and a.deleted_at < v_batas
    and not exists (select 1 from public.transaksi t
      where t.akun_id = a.id or t.dari_id = a.id or t.ke_id = a.id)
    and not exists (select 1 from public.pembayaran_utang p where p.akun_id = a.id)
    and not exists (select 1 from public.mutasi_log m where m.akun_id = a.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  insert into public.audit_keamanan (user_id, aksi, detail)
    values (v_uid, 'purge_soft_delete', jsonb_build_object('hari', p_hari, 'total', v_total));
  return jsonb_build_object('status','ok','total',v_total,'retensi_hari',p_hari);
end $$;
revoke all on function public.purge_soft_delete(int) from public, anon;
grant execute on function public.purge_soft_delete(int) to authenticated;

-- hapus_semua_data 0008 + jejak audit yang tidak ikut terhapus.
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
  insert into public.audit_keamanan (user_id, aksi, detail)
    values (v_uid, 'hapus_semua_data', jsonb_build_object('total', v_total));
  return jsonb_build_object('status', 'ok', 'total', v_total, 'per_tabel', v_per);
end $$;
revoke all on function public.hapus_semua_data(text) from public, anon;
grant execute on function public.hapus_semua_data(text) to authenticated;
