-- Riwayat koreksi saldo (append-only) untuk mode Supabase: sebelumnya
-- koreksi_saldo hanya mengubah saldo_cache tanpa jejak, dan menu Budget
-- menampilkan riwayat kosong. Log ditulis server di dalam RPC yang sama
-- (id = op_id, idempoten), klien hanya boleh membaca baris miliknya.

create table public.mutasi_log (
  id uuid primary key, user_id uuid not null,
  akun_id uuid not null,
  transaksi_id uuid,
  aksi text not null check (char_length(btrim(aksi)) between 1 and 60),
  delta bigint not null check (delta <> 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1,
  constraint mutasi_log_akun_user_fk foreign key (akun_id, user_id)
    references public.akun (id, user_id),
  constraint mutasi_log_transaksi_user_fk foreign key (transaksi_id, user_id)
    references public.transaksi (id, user_id)
);
create unique index mutasi_log_id_user_uidx on public.mutasi_log (id, user_id);
create index mutasi_log_user_created_idx on public.mutasi_log (user_id, created_at desc);

alter table public.mutasi_log enable row level security;
alter table public.mutasi_log force row level security;
create policy mutasi_log_select on public.mutasi_log
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.mutasi_log from public, anon, authenticated;
grant select on table public.mutasi_log to authenticated;

-- koreksi_saldo: sama seperti 0005, ditambah satu baris log per koreksi
-- berdelta bukan nol. Retry op yang sama berhenti di sync_ops sebelum
-- menulis apa pun, jadi log tidak dobel.
create or replace function public.koreksi_saldo(
  p_op_id uuid, p_akun_id uuid, p_saldo_baru bigint,
  p_nama text default null, p_tipe text default null,
  p_base_version int default null, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_delta bigint;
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
    v_delta := p_saldo_baru - v_akun.saldo_cache;
    update akun set saldo_cache = p_saldo_baru,
      nama = coalesce(nullif(p_nama,''), nama),
      tipe = coalesce(nullif(p_tipe,''), tipe),
      version = version + 1, updated_at = now()
      where id = p_akun_id;
    if v_delta <> 0 then
      insert into mutasi_log (id, user_id, akun_id, aksi, delta)
        values (p_op_id, v_uid, p_akun_id, 'koreksi saldo', v_delta)
        on conflict (id) do nothing;
    end if;
    v_hasil := jsonb_build_object('status','ok','version',v_akun.version + 1,
      'delta', v_delta);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

-- tarik_perubahan: sama seperti 0004, mutasi_log ikut ditarik per-UID.
create or replace function public.tarik_perubahan(
  p_tabel text, p_sejak timestamptz default null,
  p_id_terakhir uuid default null, p_batas int default 500
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_baris jsonb;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','transaksi','pembayaran_utang','budget','mutasi_log') then
    raise exception 'tabel tidak diizinkan';
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at, x.id), ''[]''::jsonb)
       from (select * from public.%I
              where user_id = $1
                and ($2 is null or (updated_at, id) > ($2, coalesce($3, ''00000000-0000-0000-0000-000000000000''::uuid)))
              order by updated_at, id limit $4) x',
    p_tabel)
  into v_baris using v_uid, p_sejak, p_id_terakhir, greatest(1, least(coalesce(p_batas,500), 1000));
  return jsonb_build_object('tabel', p_tabel, 'baris', v_baris);
end $$;

revoke all on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) from public, anon;
revoke all on function public.tarik_perubahan(text,timestamptz,uuid,int) from public, anon;
grant execute on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) to authenticated;
grant execute on function public.tarik_perubahan(text,timestamptz,uuid,int) to authenticated;
