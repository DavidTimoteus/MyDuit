-- MyDuit Supabase skema awal (Fase 1 spike terverifikasi)

create table public.profil (
  user_id uuid primary key,
  nama text not null default '',
  mata_uang text not null default 'IDR',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create table public.akun (
  id uuid primary key, user_id uuid not null,
  nama text not null, tipe text not null default 'Lainnya',
  saldo_cache bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1
);
create table public.kategori (
  id uuid primary key, user_id uuid not null,
  nama text not null, jenis text not null check (jenis in ('pemasukan','pengeluaran')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1
);
create table public.utang (
  id uuid primary key, user_id uuid not null,
  nama_pihak text not null, arah text not null default 'utang' check (arah in ('utang','piutang')),
  tipe text not null default 'Utang' check (tipe in ('Utang','Cicilan')),
  total bigint not null check (total > 0),
  sisa_cache bigint not null check (sisa_cache >= 0 and sisa_cache <= total),
  cicilan_per_bulan bigint check (cicilan_per_bulan is null or cicilan_per_bulan > 0),
  tgl_jatuh_tempo date, status text not null default 'Belum Lunas',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1
);
create table public.transaksi (
  id uuid primary key, user_id uuid not null,
  jenis text not null check (jenis in ('pemasukan','pengeluaran','pindah')),
  jumlah bigint not null check (jumlah > 0),
  akun_id uuid references public.akun(id),
  dari_id uuid references public.akun(id),
  ke_id uuid references public.akun(id),
  kategori_id uuid references public.kategori(id),
  utang_id uuid references public.utang(id),
  pembayaran_utang_id uuid,
  tanggal date not null, jam time not null default '00:00',
  catatan text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1,
  check ((jenis = 'pindah' and dari_id is not null and ke_id is not null and dari_id <> ke_id)
      or (jenis <> 'pindah' and akun_id is not null))
);
create table public.pembayaran_utang (
  id uuid primary key, user_id uuid not null,
  utang_id uuid not null references public.utang(id),
  transaksi_id uuid references public.transaksi(id),
  akun_id uuid references public.akun(id),
  jumlah bigint not null check (jumlah > 0),
  kredit bigint not null check (kredit >= jumlah),
  potongan bigint not null default 0 check (potongan = kredit - jumlah),
  tanggal date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1
);
alter table public.transaksi add constraint transaksi_pembayaran_fk
  foreign key (pembayaran_utang_id) references public.pembayaran_utang(id);
create table public.budget (
  id uuid primary key, user_id uuid not null,
  kategori_id uuid not null references public.kategori(id),
  bulan text not null check (bulan ~ '^[0-9]{4}-[0-9]{2}$'),
  batas bigint not null check (batas >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1,
  unique (user_id, kategori_id, bulan)
);
create table public.sync_ops (
  op_id uuid primary key, user_id uuid not null,
  hasil jsonb not null, device_id text,
  created_at timestamptz not null default now()
);

create index transaksi_user_tanggal_idx on public.transaksi (user_id, tanggal desc, jam desc);
create index transaksi_user_deleted_idx on public.transaksi (user_id, deleted_at);
create index akun_user_deleted_idx on public.akun (user_id, deleted_at);
create index kategori_user_deleted_idx on public.kategori (user_id, deleted_at);
create index utang_user_deleted_idx on public.utang (user_id, deleted_at);
create index pembayaran_user_utang_idx on public.pembayaran_utang (user_id, utang_id);
create index budget_user_bulan_idx on public.budget (user_id, bulan);

-- RLS: aktif + force semua tabel, policy per operasi authenticated, anon nol
do $$
declare t text;
begin
  foreach t in array array['profil','akun','kategori','utang','transaksi','pembayaran_utang','budget','sync_ops'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

create policy profil_select on public.profil for select to authenticated using ((select auth.uid()) = user_id);
create policy profil_insert on public.profil for insert to authenticated with check ((select auth.uid()) = user_id);
create policy profil_update on public.profil for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy profil_delete on public.profil for delete to authenticated using ((select auth.uid()) = user_id);

do $$
declare t text;
begin
  foreach t in array array['akun','kategori','utang','transaksi','pembayaran_utang','budget','sync_ops'] loop
    execute format('create policy %I_select on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t, t);
    execute format('create policy %I_insert on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t, t);
    execute format('create policy %I_update on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t, t);
    execute format('create policy %I_delete on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t, t);
  end loop;
end $$;

-- RPC bayar utang atomik + idempoten per UUID pembayaran.
-- security definer mem-bypass RLS: filter auth.uid() wajib manual.
create or replace function public.bayar_utang(
  p_pembayaran_id uuid, p_transaksi_id uuid, p_utang_id uuid,
  p_akun_id uuid, p_kategori_id uuid,
  p_jumlah bigint, p_kredit bigint, p_tanggal date
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_utang public.utang%rowtype;
  v_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id and user_id = v_uid) then
    return jsonb_build_object('status','duplikat');
  end if;
  select * into v_utang from utang where id = p_utang_id and user_id = v_uid and deleted_at is null for update;
  if not found then raise exception 'utang tidak ditemukan'; end if;
  if p_kredit > v_utang.sisa_cache then raise exception 'kredit melebihi sisa'; end if;
  v_sisa := v_utang.sisa_cache - p_kredit;
  insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,utang_id,pembayaran_utang_id,tanggal,catatan)
    values (p_transaksi_id, v_uid,
      case when v_utang.arah='piutang' then 'pemasukan' else 'pengeluaran' end,
      p_jumlah, p_akun_id, p_kategori_id, p_utang_id, null, p_tanggal,
      case when v_utang.arah='piutang' then 'Terima piutang ' else 'Bayar utang ' end || v_utang.nama_pihak);
  insert into pembayaran_utang (id,user_id,utang_id,transaksi_id,akun_id,jumlah,kredit,potongan,tanggal)
    values (p_pembayaran_id, v_uid, p_utang_id, p_transaksi_id, p_akun_id,
      p_jumlah, p_kredit, p_kredit - p_jumlah, p_tanggal);
  update transaksi set pembayaran_utang_id = p_pembayaran_id where id = p_transaksi_id;
  update utang set sisa_cache = v_sisa, version = version + 1, updated_at = now(),
    status = case when v_sisa = 0 then 'Lunas' else status end
    where id = p_utang_id;
  update akun set saldo_cache = saldo_cache + case when v_utang.arah='piutang' then p_jumlah else -p_jumlah end,
    version = version + 1, updated_at = now() where id = p_akun_id and user_id = v_uid;
  return jsonb_build_object('status','ok','sisa',v_sisa);
end $$;

-- RPC terapkan op outbox generik untuk transaksi: idempoten + konflik version atomik
create or replace function public.terapkan_op_transaksi(
  p_op_id uuid, p_id uuid, p_base_version int, p_data jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id)
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  if p_base_version = 0 then
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan)
      values (p_id, v_uid, p_data->>'jenis', (p_data->>'jumlah')::bigint,
        (p_data->>'akun_id')::uuid, nullif(p_data->>'kategori_id','')::uuid,
        (p_data->>'tanggal')::date, coalesce((p_data->>'jam')::time,'00:00'),
        coalesce(p_data->>'catatan',''))
      on conflict (id) do nothing;
    get diagnostics v_baris = row_count;
    v_hasil := case when v_baris = 1 then '{"status":"ok","version":1}'::jsonb
                    else '{"status":"konflik"}'::jsonb end;
  else
    update transaksi set jumlah = (p_data->>'jumlah')::bigint,
      catatan = coalesce(p_data->>'catatan', catatan),
      deleted_at = case when (p_data->>'deleted')::boolean then now() else deleted_at end,
      version = version + 1, updated_at = now()
      where id = p_id and user_id = v_uid and version = p_base_version;
    get diagnostics v_baris = row_count;
    v_hasil := case when v_baris = 1
      then jsonb_build_object('status','ok','version',p_base_version+1)
      else '{"status":"konflik"}'::jsonb end;
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
