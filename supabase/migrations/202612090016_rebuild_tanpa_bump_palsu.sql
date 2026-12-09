-- F-06 lanjutan: rebuild cache tidak boleh menaikkan version baris yang
-- nilainya tidak berubah. Sebelumnya rebuild_saldo_cache (dipanggil tiap
-- impor) dan rebuild_sisa_utang meng-update SEMUA baris pemanggil, jadi
-- version naik walau saldo/sisa sama — op perangkat lain yang membawa
-- base_version lama lalu konflik palsu tanpa perubahan nyata, dan pull
-- menyeret semua baris. Kini hanya baris drift yang di-update (version
-- naik tepat sekali); hasil rebuild saldo tetap mengembalikan semua akun
-- aktif untuk verifikasi impor (F-02).

create or replace function public.rebuild_saldo_cache()
returns table (akun_id uuid, nama text, saldo_cache bigint)
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'PERLU_LOGIN'; end if;
  update public.akun a set
    saldo_cache = a.saldo_awal + coalesce(d.delta, 0),
    version = a.version + 1, updated_at = now()
  from (
    select a2.id, (
      select coalesce(sum(case
        when t.jenis = 'pindah' and t.dari_id = a2.id then -t.jumlah
        when t.jenis = 'pindah' and t.ke_id = a2.id then t.jumlah
        when t.akun_id = a2.id then public._delta_transaksi(t.jenis, t.jumlah)
        else 0 end), 0)
      from public.transaksi t
      where t.user_id = a2.user_id and t.deleted_at is null
        and (t.akun_id = a2.id or t.dari_id = a2.id or t.ke_id = a2.id)
    ) as delta
    from public.akun a2 where a2.user_id = v_uid
  ) d
  where d.id = a.id and a.user_id = v_uid and a.deleted_at is null
    and a.saldo_cache is distinct from a.saldo_awal + coalesce(d.delta, 0);
  return query
    select a.id, a.nama, a.saldo_cache from public.akun a
    where a.user_id = v_uid and a.deleted_at is null
    order by a.id;
end $$;
revoke all on function public.rebuild_saldo_cache() from public, anon;
grant execute on function public.rebuild_saldo_cache() to authenticated;

create or replace function public.rebuild_sisa_utang()
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  update public.utang u set
    sisa_cache = greatest(0, u.total - coalesce(p.kredit, 0)),
    status = case when u.total - coalesce(p.kredit, 0) <= 0
      then 'Lunas' else 'Belum Lunas' end,
    version = u.version + 1, updated_at = now()
  from (
    select u2.id, sum(p2.kredit) filter (where p2.deleted_at is null) as kredit
    from public.utang u2 left join public.pembayaran_utang p2
      on p2.utang_id = u2.id and p2.user_id = u2.user_id
    where u2.user_id = v_uid
    group by u2.id
  ) p
  where u.id = p.id and u.user_id = v_uid and u.deleted_at is null
    and (u.sisa_cache is distinct from greatest(0, u.total - coalesce(p.kredit, 0))
      or u.status is distinct from case
        when u.total - coalesce(p.kredit, 0) <= 0 then 'Lunas'
        else 'Belum Lunas' end);
end $$;
revoke all on function public.rebuild_sisa_utang() from public, anon;
grant execute on function public.rebuild_sisa_utang() to authenticated;

-- Penanda naik ke 16: buktikan kedua rebuild memakai guard distinct-from.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 16,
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
      ),
    'rebuild_tanpa_bump_palsu',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_saldo_cache'
          and p.prosrc like '%is distinct from%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'rebuild_sisa_utang'
          and p.prosrc like '%is distinct from%'
      )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;
