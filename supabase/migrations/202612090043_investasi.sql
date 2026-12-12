-- 0043: Investasi (sub-menu keempat Rekening/Anggaran/Kategori/Investasi).
-- Beli = pindah kantong (pokok arus neraca, bukan pengeluaran), jual =
-- modal kembali (neraca) + untung pemasukan/rugi pengeluaran, fee biaya
-- terpisah, tukar antar-investasi satu operasi atomik (jual asal +
-- beli tujuan; untung/rugi terealisasi saat tukar, tunai hanya bergerak
-- sebesar selisih nilai + fee). Harga sekarang manual pengguna.
-- Baris tunai tetap baris transaksi biasa berpenanda investasi_tipe +
-- investasi_peran supaya saldo/rebuild/rekonsiliasi/riwayat rekening
-- konsisten dan tampilan Transaksi bisa memberi label+ikon+warna khusus
-- tanpa menebak dari catatan/kategori. Gerbang klien naik ke 43:
-- terapkan migrasi ini DULU, baru deploy klien investasi (klien lama
-- gerbang 36 tidak terpengaruh). PENTING: terapkan file UTUH apa adanya,
-- jangan salin manual (pelajaran 0041/0042: komentar penanda hilang).
-- Idempoten untuk DDL; RPC idempoten per op_id (sync_ops).

create table if not exists public.investasi_aset (
  id uuid primary key, user_id uuid not null,
  nama text not null check (char_length(btrim(nama)) between 1 and 60),
  jenis text not null check (jenis in ('emas','reksadana','saham','kripto','lainnya')),
  satuan text not null check (satuan in ('gram','unit','lembar')),
  jumlah numeric(24,8) not null default 0 check (jumlah >= 0),
  modal_total bigint not null default 0 check (modal_total >= 0),
  harga_sekarang bigint not null default 0 check (harga_sekarang >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1,
  check (jumlah > 0 or modal_total = 0)
);
create unique index if not exists investasi_aset_id_user_uidx
  on public.investasi_aset (id, user_id);
create index if not exists investasi_aset_user_deleted_idx
  on public.investasi_aset (user_id, deleted_at);

create table if not exists public.investasi_transaksi (
  id uuid primary key, user_id uuid not null,
  aset_id uuid not null,
  aset_tujuan_id uuid,
  akun_id uuid not null,
  tipe text not null check (tipe in ('beli','jual','tukar')),
  jumlah_satuan numeric(24,8) not null check (jumlah_satuan > 0),
  harga_per_satuan bigint not null check (harga_per_satuan > 0),
  nilai_transaksi bigint not null check (nilai_transaksi > 0),
  jumlah_tujuan numeric(24,8) check (jumlah_tujuan is null or jumlah_tujuan > 0),
  harga_tujuan bigint check (harga_tujuan is null or harga_tujuan > 0),
  nilai_tujuan bigint check (nilai_tujuan is null or nilai_tujuan > 0),
  fee bigint not null default 0 check (fee >= 0),
  modal_terlepas bigint check (modal_terlepas is null or modal_terlepas >= 0),
  untung_rugi bigint,
  tanggal date not null, jam time not null default '00:00',
  transaksi_pokok_id uuid,
  transaksi_pokok_tujuan_id uuid,
  transaksi_fee_id uuid,
  transaksi_hasil_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz, version int not null default 1,
  check ((tipe = 'tukar' and aset_tujuan_id is not null and aset_tujuan_id <> aset_id
          and jumlah_tujuan is not null and harga_tujuan is not null and nilai_tujuan is not null)
      or (tipe <> 'tukar' and aset_tujuan_id is null)),
  constraint investasi_transaksi_aset_user_fk foreign key (aset_id, user_id)
    references public.investasi_aset (id, user_id),
  constraint investasi_transaksi_tujuan_user_fk foreign key (aset_tujuan_id, user_id)
    references public.investasi_aset (id, user_id),
  constraint investasi_transaksi_akun_user_fk foreign key (akun_id, user_id)
    references public.akun (id, user_id),
  constraint investasi_transaksi_pokok_user_fk foreign key (transaksi_pokok_id, user_id)
    references public.transaksi (id, user_id),
  constraint investasi_transaksi_pokok_tujuan_user_fk foreign key (transaksi_pokok_tujuan_id, user_id)
    references public.transaksi (id, user_id),
  constraint investasi_transaksi_fee_user_fk foreign key (transaksi_fee_id, user_id)
    references public.transaksi (id, user_id),
  constraint investasi_transaksi_hasil_user_fk foreign key (transaksi_hasil_id, user_id)
    references public.transaksi (id, user_id)
);
create unique index if not exists investasi_transaksi_id_user_uidx
  on public.investasi_transaksi (id, user_id);
create index if not exists investasi_transaksi_user_tanggal_idx
  on public.investasi_transaksi (user_id, tanggal desc, jam desc);
create index if not exists investasi_transaksi_aset_idx
  on public.investasi_transaksi (user_id, aset_id);

alter table public.transaksi
  add column if not exists investasi_transaksi_id uuid,
  add column if not exists investasi_tipe text
    check (investasi_tipe is null or investasi_tipe in ('beli','jual','tukar')),
  add column if not exists investasi_peran text
    check (investasi_peran is null or investasi_peran in ('pokok','pokok_tujuan','fee','hasil'));
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transaksi_investasi_user_fk') then
    alter table public.transaksi add constraint transaksi_investasi_user_fk
      foreign key (investasi_transaksi_id, user_id)
      references public.investasi_transaksi (id, user_id);
  end if;
end $$;

-- RLS aktif + force; klien hanya membaca baris sendiri, semua tulisan
-- lewat RPC security definer di bawah (insert/update/delete langsung
-- tertutup, pola mutasi_log 0007 + F-03).
alter table public.investasi_aset enable row level security;
alter table public.investasi_aset force row level security;
alter table public.investasi_transaksi enable row level security;
alter table public.investasi_transaksi force row level security;
drop policy if exists investasi_aset_select on public.investasi_aset;
create policy investasi_aset_select on public.investasi_aset
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists investasi_transaksi_select on public.investasi_transaksi;
create policy investasi_transaksi_select on public.investasi_transaksi
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.investasi_aset from public, anon, authenticated;
revoke all on table public.investasi_transaksi from public, anon, authenticated;
grant select on table public.investasi_aset to authenticated;
grant select on table public.investasi_transaksi to authenticated;

-- Beli investasi atomik + idempoten. investasi_0043
create or replace function public.investasi_beli(
  p_op_id uuid, p_aset_id uuid, p_investasi_id uuid,
  p_tx_pokok_id uuid, p_tx_fee_id uuid,
  p_nama text, p_jenis text, p_satuan text,
  p_jumlah numeric, p_harga bigint, p_fee bigint,
  p_akun_id uuid, p_kategori_pokok_id uuid, p_kategori_fee_id uuid,
  p_tanggal date, p_jam time, p_base_version int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int; v_nilai bigint;
  v_aset public.investasi_aset%rowtype; v_saldo bigint;
begin
  -- investasi_0043
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_beli')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    v_nilai := round(p_jumlah * p_harga)::bigint;
    if p_jumlah is null or p_jumlah <= 0 or p_harga is null or p_harga <= 0
       or p_fee is null or p_fee < 0 or v_nilai <= 0 or p_tanggal is null
       or p_jenis not in ('emas','reksadana','saham','kripto','lainnya')
       or p_satuan not in ('gram','unit','lembar')
       or char_length(btrim(coalesce(p_nama,''))) not between 1 and 60 then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif not exists (select 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null)
       or (p_kategori_pokok_id is not null and not exists (
         select 1 from kategori where id = p_kategori_pokok_id and user_id = v_uid and deleted_at is null))
       or (p_fee > 0 and p_kategori_fee_id is not null and not exists (
         select 1 from kategori where id = p_kategori_fee_id and user_id = v_uid and deleted_at is null)) then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"rekening_tidak_aktif"}'::jsonb;
    else
      select saldo_cache into v_saldo from akun
        where id = p_akun_id and user_id = v_uid for update;
      select * into v_aset from investasi_aset
        where id = p_aset_id and user_id = v_uid and deleted_at is null for update;
      if v_saldo < v_nilai + p_fee then
        -- guard saldo cukup: beli tidak boleh membuat tunai minus.
        v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
      elsif found and (p_base_version is null or p_base_version = 0) then
        v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
      elsif found and v_aset.version <> p_base_version then
        v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
      elsif not found and coalesce(p_base_version,0) <> 0 then
        v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
      elsif exists (select 1 from investasi_transaksi where id = p_investasi_id) then
        v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
      else
        if v_aset.id is null then
          insert into investasi_aset (id,user_id,nama,jenis,satuan,jumlah,modal_total,harga_sekarang)
            values (p_aset_id,v_uid,btrim(p_nama),p_jenis,p_satuan,p_jumlah,v_nilai,p_harga);
          v_aset.version := 1;
        else
          update investasi_aset set
            jumlah = jumlah + p_jumlah,
            modal_total = modal_total + v_nilai,
            harga_sekarang = case when jumlah > 0 then harga_sekarang else p_harga end,
            version = version + 1, updated_at = now()
            where id = p_aset_id;
          v_aset.version := v_aset.version + 1;
        end if;
        insert into investasi_transaksi (id,user_id,aset_id,akun_id,tipe,jumlah_satuan,
          harga_per_satuan,nilai_transaksi,fee,tanggal,jam)
          values (p_investasi_id,v_uid,p_aset_id,p_akun_id,'beli',p_jumlah,
            p_harga,v_nilai,p_fee,p_tanggal,coalesce(p_jam,'00:00'::time));
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_pokok_id,v_uid,'pengeluaran',v_nilai,p_akun_id,p_kategori_pokok_id,
            p_tanggal,coalesce(p_jam,'00:00'::time),btrim(p_nama)||' · '||replace(trim_scale(p_jumlah)::text,'.',',')||' '||p_satuan,
            p_investasi_id,'beli','pokok');
        if p_fee > 0 then
          insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
            investasi_transaksi_id,investasi_tipe,investasi_peran)
            values (p_tx_fee_id,v_uid,'pengeluaran',p_fee,p_akun_id,p_kategori_fee_id,
              p_tanggal,coalesce(p_jam,'00:00'::time),'Fee beli '||btrim(p_nama),
              p_investasi_id,'beli','fee');
        end if;
        update investasi_transaksi set transaksi_pokok_id = p_tx_pokok_id,
          transaksi_fee_id = case when p_fee > 0 then p_tx_fee_id end
          where id = p_investasi_id;
        update akun set saldo_cache = saldo_cache - (v_nilai + p_fee),
          version = version + 1, updated_at = now() where id = p_akun_id;
        v_hasil := jsonb_build_object('status','ok','version',v_aset.version,'nilai',v_nilai);
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  end;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_beli(uuid,uuid,uuid,uuid,uuid,text,text,text,numeric,bigint,bigint,uuid,uuid,uuid,date,time,int) from public, anon;
grant execute on function public.investasi_beli(uuid,uuid,uuid,uuid,uuid,text,text,text,numeric,bigint,bigint,uuid,uuid,uuid,date,time,int) to authenticated;

-- Jual investasi atomik + idempoten: modal proporsional rata-rata,
-- untung pemasukan / rugi pengeluaran, fee biaya terpisah. investasi_0043
create or replace function public.investasi_jual(
  p_op_id uuid, p_aset_id uuid, p_investasi_id uuid,
  p_tx_pokok_id uuid, p_tx_fee_id uuid, p_tx_hasil_id uuid,
  p_jumlah numeric, p_harga bigint, p_fee bigint,
  p_akun_id uuid, p_kategori_pokok_id uuid, p_kategori_fee_id uuid,
  p_kategori_hasil_id uuid, p_tanggal date, p_jam time, p_base_version int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int; v_nilai bigint; v_modal bigint; v_untung bigint;
  v_aset public.investasi_aset%rowtype;
begin
  -- investasi_0043
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_jual')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    v_nilai := round(p_jumlah * p_harga)::bigint;
    select * into v_aset from investasi_aset
      where id = p_aset_id and user_id = v_uid and deleted_at is null for update;
    if p_jumlah is null or p_jumlah <= 0 or p_harga is null or p_harga <= 0
       or p_fee is null or p_fee < 0 or v_nilai <= 0 or p_tanggal is null then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif v_aset.id is null then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif p_base_version is null or v_aset.version <> p_base_version then
      v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
    elsif p_jumlah > v_aset.jumlah then
      v_hasil := '{"status":"tidak_valid","alasan":"jual_melebihi_milik"}'::jsonb;
    elsif p_fee > v_nilai then
      v_hasil := '{"status":"tidak_valid","alasan":"fee_melebihi_hasil"}'::jsonb;
    elsif not exists (select 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null) then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"rekening_tidak_aktif"}'::jsonb;
    elsif exists (select 1 from investasi_transaksi where id = p_investasi_id) then
      v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
    else
      perform 1 from akun where id = p_akun_id and user_id = v_uid for update;
      v_modal := case when p_jumlah >= v_aset.jumlah then v_aset.modal_total
        else round(v_aset.modal_total * p_jumlah / v_aset.jumlah)::bigint end;
      v_untung := v_nilai - v_modal;
      update investasi_aset set
        jumlah = case when p_jumlah >= jumlah then 0 else jumlah - p_jumlah end,
        modal_total = case when p_jumlah >= jumlah then 0 else modal_total - v_modal end,
        harga_sekarang = p_harga, version = version + 1, updated_at = now()
        where id = p_aset_id;
      insert into investasi_transaksi (id,user_id,aset_id,akun_id,tipe,jumlah_satuan,
        harga_per_satuan,nilai_transaksi,fee,modal_terlepas,untung_rugi,tanggal,jam)
        values (p_investasi_id,v_uid,p_aset_id,p_akun_id,'jual',p_jumlah,
          p_harga,v_nilai,p_fee,v_modal,v_untung,p_tanggal,coalesce(p_jam,'00:00'::time));
      if v_modal > 0 then
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_pokok_id,v_uid,'pemasukan',v_modal,p_akun_id,p_kategori_pokok_id,
            p_tanggal,coalesce(p_jam,'00:00'::time),v_aset.nama||' · '||replace(trim_scale(p_jumlah)::text,'.',',')||' '||v_aset.satuan||' (modal kembali)',
            p_investasi_id,'jual','pokok');
      end if;
      if v_untung <> 0 then
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_hasil_id,v_uid,
            case when v_untung > 0 then 'pemasukan' else 'pengeluaran' end,
            abs(v_untung),p_akun_id,p_kategori_hasil_id,
            p_tanggal,coalesce(p_jam,'00:00'::time),
            case when v_untung > 0 then 'Untung jual ' else 'Rugi jual ' end||v_aset.nama,
            p_investasi_id,'jual','hasil');
      end if;
      if p_fee > 0 then
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_fee_id,v_uid,'pengeluaran',p_fee,p_akun_id,p_kategori_fee_id,
            p_tanggal,coalesce(p_jam,'00:00'::time),'Fee jual '||v_aset.nama,
            p_investasi_id,'jual','fee');
      end if;
      update investasi_transaksi set
        transaksi_pokok_id = case when v_modal > 0 then p_tx_pokok_id end,
        transaksi_hasil_id = case when v_untung <> 0 then p_tx_hasil_id end,
        transaksi_fee_id = case when p_fee > 0 then p_tx_fee_id end
        where id = p_investasi_id;
      update akun set saldo_cache = saldo_cache + (v_nilai - p_fee),
        version = version + 1, updated_at = now() where id = p_akun_id;
      v_hasil := jsonb_build_object('status','ok','version',v_aset.version+1,
        'nilai',v_nilai,'modal_terlepas',v_modal,'untung_rugi',v_untung);
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  end;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_jual(uuid,uuid,uuid,uuid,uuid,uuid,numeric,bigint,bigint,uuid,uuid,uuid,uuid,date,time,int) from public, anon;
grant execute on function public.investasi_jual(uuid,uuid,uuid,uuid,uuid,uuid,numeric,bigint,bigint,uuid,uuid,uuid,uuid,date,time,int) to authenticated;

-- Tukar antar-investasi: SATU operasi atomik (gagal satu = gagal semua).
-- Akuntansi: aset asal dianggap dijual pada harga manual tukar sehingga
-- untung/rugi terealisasi (modal proporsional) masuk arus; aset tujuan
-- dibeli senilai nilai tujuan dengan modal = nilai tujuan. Tunai hanya
-- bergerak sebesar (nilai asal - nilai tujuan - fee). investasi_0043
create or replace function public.investasi_tukar(
  p_op_id uuid, p_aset_id uuid, p_aset_tujuan_id uuid, p_investasi_id uuid,
  p_tx_pokok_id uuid, p_tx_pokok_tujuan_id uuid, p_tx_fee_id uuid, p_tx_hasil_id uuid,
  p_nama_tujuan text, p_jenis_tujuan text, p_satuan_tujuan text,
  p_jumlah numeric, p_harga bigint, p_jumlah_tujuan numeric, p_harga_tujuan bigint,
  p_fee bigint, p_akun_id uuid,
  p_kategori_pokok_id uuid, p_kategori_tujuan_id uuid,
  p_kategori_fee_id uuid, p_kategori_hasil_id uuid,
  p_tanggal date, p_jam time, p_base_version int, p_base_version_tujuan int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int; v_nilai bigint; v_nilai_tujuan bigint;
  v_modal bigint; v_untung bigint; v_tunai bigint; v_saldo bigint;
  v_aset public.investasi_aset%rowtype; v_tujuan public.investasi_aset%rowtype;
begin
  -- investasi_0043
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_tukar')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    v_nilai := round(p_jumlah * p_harga)::bigint;
    v_nilai_tujuan := round(p_jumlah_tujuan * p_harga_tujuan)::bigint;
    -- Kunci kedua aset urutan id tetap: anti-deadlock tukar berlawanan.
    perform 1 from investasi_aset where id in (p_aset_id, p_aset_tujuan_id)
      and user_id = v_uid and deleted_at is null order by id for update;
    select * into v_aset from investasi_aset
      where id = p_aset_id and user_id = v_uid and deleted_at is null;
    select * into v_tujuan from investasi_aset
      where id = p_aset_tujuan_id and user_id = v_uid and deleted_at is null;
    if p_jumlah is null or p_jumlah <= 0 or p_harga is null or p_harga <= 0
       or p_jumlah_tujuan is null or p_jumlah_tujuan <= 0
       or p_harga_tujuan is null or p_harga_tujuan <= 0
       or p_fee is null or p_fee < 0 or v_nilai <= 0 or v_nilai_tujuan <= 0
       or p_tanggal is null or p_aset_id = p_aset_tujuan_id
       or p_jenis_tujuan not in ('emas','reksadana','saham','kripto','lainnya')
       or p_satuan_tujuan not in ('gram','unit','lembar')
       or char_length(btrim(coalesce(p_nama_tujuan,''))) not between 1 and 60 then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif v_aset.id is null then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif p_base_version is null or v_aset.version <> p_base_version then
      v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
    elsif v_tujuan.id is not null and coalesce(p_base_version_tujuan,0) = 0 then
      v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
    elsif v_tujuan.id is not null and v_tujuan.version <> p_base_version_tujuan then
      v_hasil := jsonb_build_object('status','konflik','version_server',v_tujuan.version);
    elsif v_tujuan.id is null and coalesce(p_base_version_tujuan,0) <> 0 then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif p_jumlah > v_aset.jumlah then
      v_hasil := '{"status":"tidak_valid","alasan":"jual_melebihi_milik"}'::jsonb;
    elsif not exists (select 1 from akun where id = p_akun_id and user_id = v_uid and deleted_at is null) then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"rekening_tidak_aktif"}'::jsonb;
    elsif exists (select 1 from investasi_transaksi where id = p_investasi_id) then
      v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
    else
      v_tunai := v_nilai - v_nilai_tujuan - p_fee;
      select saldo_cache into v_saldo from akun
        where id = p_akun_id and user_id = v_uid for update;
      if v_tunai < 0 and v_saldo + v_tunai < 0 then
        v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
      else
        v_modal := case when p_jumlah >= v_aset.jumlah then v_aset.modal_total
          else round(v_aset.modal_total * p_jumlah / v_aset.jumlah)::bigint end;
        v_untung := v_nilai - v_modal;
        update investasi_aset set
          jumlah = case when p_jumlah >= jumlah then 0 else jumlah - p_jumlah end,
          modal_total = case when p_jumlah >= jumlah then 0 else modal_total - v_modal end,
          harga_sekarang = p_harga, version = version + 1, updated_at = now()
          where id = p_aset_id;
        if v_tujuan.id is null then
          insert into investasi_aset (id,user_id,nama,jenis,satuan,jumlah,modal_total,harga_sekarang)
            values (p_aset_tujuan_id,v_uid,btrim(p_nama_tujuan),p_jenis_tujuan,
              p_satuan_tujuan,p_jumlah_tujuan,v_nilai_tujuan,p_harga_tujuan);
          v_tujuan.version := 1;
        else
          update investasi_aset set
            jumlah = jumlah + p_jumlah_tujuan,
            modal_total = modal_total + v_nilai_tujuan,
            harga_sekarang = case when jumlah > 0 then harga_sekarang else p_harga_tujuan end,
            version = version + 1, updated_at = now()
            where id = p_aset_tujuan_id;
          v_tujuan.version := v_tujuan.version + 1;
        end if;
        insert into investasi_transaksi (id,user_id,aset_id,aset_tujuan_id,akun_id,tipe,
          jumlah_satuan,harga_per_satuan,nilai_transaksi,jumlah_tujuan,harga_tujuan,
          nilai_tujuan,fee,modal_terlepas,untung_rugi,tanggal,jam)
          values (p_investasi_id,v_uid,p_aset_id,p_aset_tujuan_id,p_akun_id,'tukar',
            p_jumlah,p_harga,v_nilai,p_jumlah_tujuan,p_harga_tujuan,v_nilai_tujuan,
            p_fee,v_modal,v_untung,p_tanggal,coalesce(p_jam,'00:00'::time));
        if v_modal > 0 then
          insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
            investasi_transaksi_id,investasi_tipe,investasi_peran)
            values (p_tx_pokok_id,v_uid,'pemasukan',v_modal,p_akun_id,p_kategori_pokok_id,
              p_tanggal,coalesce(p_jam,'00:00'::time),
              v_aset.nama||' · '||replace(trim_scale(p_jumlah)::text,'.',',')||' '||v_aset.satuan||' → '||btrim(p_nama_tujuan)||' (modal kembali)',
              p_investasi_id,'tukar','pokok');
        end if;
        insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
          investasi_transaksi_id,investasi_tipe,investasi_peran)
          values (p_tx_pokok_tujuan_id,v_uid,'pengeluaran',v_nilai_tujuan,p_akun_id,
            p_kategori_tujuan_id,p_tanggal,coalesce(p_jam,'00:00'::time),
            v_aset.nama||' → '||btrim(p_nama_tujuan)||' · '||replace(trim_scale(p_jumlah_tujuan)::text,'.',',')||' '||p_satuan_tujuan,
            p_investasi_id,'tukar','pokok_tujuan');
        if v_untung <> 0 then
          insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
            investasi_transaksi_id,investasi_tipe,investasi_peran)
            values (p_tx_hasil_id,v_uid,
              case when v_untung > 0 then 'pemasukan' else 'pengeluaran' end,
              abs(v_untung),p_akun_id,p_kategori_hasil_id,
              p_tanggal,coalesce(p_jam,'00:00'::time),
              case when v_untung > 0 then 'Untung tukar ' else 'Rugi tukar ' end||v_aset.nama,
              p_investasi_id,'tukar','hasil');
        end if;
        if p_fee > 0 then
          insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal,jam,catatan,
            investasi_transaksi_id,investasi_tipe,investasi_peran)
            values (p_tx_fee_id,v_uid,'pengeluaran',p_fee,p_akun_id,p_kategori_fee_id,
              p_tanggal,coalesce(p_jam,'00:00'::time),'Fee tukar '||v_aset.nama,
              p_investasi_id,'tukar','fee');
        end if;
        update investasi_transaksi set
          transaksi_pokok_id = case when v_modal > 0 then p_tx_pokok_id end,
          transaksi_pokok_tujuan_id = p_tx_pokok_tujuan_id,
          transaksi_hasil_id = case when v_untung <> 0 then p_tx_hasil_id end,
          transaksi_fee_id = case when p_fee > 0 then p_tx_fee_id end
          where id = p_investasi_id;
        if v_tunai <> 0 then
          update akun set saldo_cache = saldo_cache + v_tunai,
            version = version + 1, updated_at = now() where id = p_akun_id;
        end if;
        v_hasil := jsonb_build_object('status','ok','version',v_aset.version+1,
          'version_tujuan',v_tujuan.version,'nilai',v_nilai,
          'nilai_tujuan',v_nilai_tujuan,'modal_terlepas',v_modal,
          'untung_rugi',v_untung,'tunai_delta',v_tunai);
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik","alasan":"id_sudah_dipakai"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  end;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_tukar(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,numeric,bigint,numeric,bigint,bigint,uuid,uuid,uuid,uuid,uuid,date,time,int,int) from public, anon;
grant execute on function public.investasi_tukar(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,numeric,bigint,numeric,bigint,bigint,uuid,uuid,uuid,uuid,uuid,date,time,int,int) to authenticated;

-- Perbarui harga manual: hanya nilai aset, bukan arus tunai. investasi_0043
create or replace function public.investasi_harga(
  p_op_id uuid, p_aset_id uuid, p_harga bigint, p_base_version int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int; v_aset public.investasi_aset%rowtype;
begin
  -- investasi_0043
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_harga')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  select * into v_aset from investasi_aset
    where id = p_aset_id and user_id = v_uid and deleted_at is null for update;
  if p_harga is null or p_harga <= 0 then
    v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
  elsif v_aset.id is null then
    v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
  elsif p_base_version is null or v_aset.version <> p_base_version then
    v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
  else
    update investasi_aset set harga_sekarang = p_harga,
      version = version + 1, updated_at = now() where id = p_aset_id;
    v_hasil := jsonb_build_object('status','ok','version',v_aset.version+1);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;
revoke all on function public.investasi_harga(uuid,uuid,bigint,int) from public, anon;
grant execute on function public.investasi_harga(uuid,uuid,bigint,int) to authenticated;

-- tarik_perubahan: sama seperti 0007, tabel investasi ikut ditarik.
create or replace function public.tarik_perubahan(
  p_tabel text, p_sejak timestamptz default null,
  p_id_terakhir uuid default null, p_batas int default 500
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_baris jsonb;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','transaksi','pembayaran_utang','budget','mutasi_log','investasi_aset','investasi_transaksi') then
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
revoke all on function public.tarik_perubahan(text,timestamptz,uuid,int) from public, anon;
grant execute on function public.tarik_perubahan(text,timestamptz,uuid,int) to authenticated;

-- purge_soft_delete: sama seperti 0034 + investasi (tautan melingkar
-- diputus dulu, aset hanya terpurge bila tidak dirujuk transaksi
-- investasi aktif, rekening tidak terpurge bila dirujuk investasi).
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
  update public.transaksi set investasi_transaksi_id = null, investasi_tipe = null, investasi_peran = null
    where user_id = v_uid and deleted_at < v_batas and investasi_transaksi_id is not null;
  delete from public.mutasi_log where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.investasi_transaksi where user_id = v_uid and deleted_at < v_batas;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  delete from public.investasi_aset a where a.user_id = v_uid and a.deleted_at < v_batas
    and not exists (select 1 from public.investasi_transaksi t
      where t.aset_id = a.id or t.aset_tujuan_id = a.id);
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
    and not exists (select 1 from public.mutasi_log m where m.akun_id = a.id)
    and not exists (select 1 from public.investasi_transaksi i where i.akun_id = a.id);
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  insert into public.audit_keamanan (user_id, aksi, detail)
    values (v_uid, 'purge_soft_delete', jsonb_build_object('hari', p_hari, 'total', v_total));
  return jsonb_build_object('status','ok','total',v_total,'retensi_hari',p_hari);
end $$;
revoke all on function public.purge_soft_delete(int) from public, anon;
grant execute on function public.purge_soft_delete(int) to authenticated;

-- terapkan_op_transaksi: sama seperti 0036 + guard baris investasi
-- (komentar penanda lama dipertahankan utuh).
create or replace function public.terapkan_op_transaksi(
  p_op_id uuid, p_id uuid, p_base_version int, p_data jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_old public.transaksi%rowtype;
  v_jenis text;
  v_jumlah bigint;
  v_akun uuid;
  v_kategori uuid;
  v_deleted boolean;
  v_saldo bigint;
  v_delta bigint;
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

  begin
  -- guard_op_racun_umum_0030: cast payload di dalam blok exception;
  -- jumlah/akun/tanggal/jam tidak valid = tidak_valid tersimpan,
  -- bukan exception yang menggagalkan sync_ops dan meracuni antrean.
  v_jenis := p_data->>'jenis';
  v_jumlah := (p_data->>'jumlah')::bigint;
  v_akun := nullif(p_data->>'akun_id','')::uuid;
  v_kategori := nullif(p_data->>'kategori_id','')::uuid;
  v_deleted := coalesce((p_data->>'deleted')::boolean, false);
  if v_jenis not in ('pemasukan','pengeluaran') or v_jumlah is null or v_jumlah <= 0 or v_akun is null then
    v_hasil := '{"status":"tidak_valid"}'::jsonb;
  elsif not exists (select 1 from akun where id = v_akun and user_id = v_uid and deleted_at is null)
     or (v_kategori is not null and not exists (
       select 1 from kategori where id = v_kategori and user_id = v_uid and deleted_at is null)) then
    v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
  elsif p_base_version = 0 and not v_deleted and v_jenis = 'pengeluaran'
     and (select saldo_cache from akun where id = v_akun and user_id = v_uid for update) < v_jumlah then
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb; -- guard_saldo_tidak_minus_0036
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
    elsif v_old.deleted_at is not null then
      -- guard_transaksi_aktif_0023: transaksi terhapus tidak bisa
      -- diedit (menghidupkan lagi + saldo dobel) atau dihapus ulang.
      v_hasil := '{"status":"konflik","alasan":"transaksi_sudah_terhapus"}'::jsonb;
    elsif v_old.pembayaran_utang_id is not null or v_old.jenis = 'pindah' then
      -- Baris multi-tabel: edit/hapus hanya lewat RPC khusus
      -- (hapus_pembayaran_utang / hapus_pindah_saldo), bukan op umum.
      v_hasil := '{"status":"konflik"}'::jsonb;
    elsif v_old.utang_id is not null then
      -- guard_utang_tertaut_0025: transaksi tertaut utang tanpa tautan
      -- pembayaran (impor belum tertaut) tidak boleh diedit/dihapus op
      -- umum; sisa utang tidak disesuaikan sehingga drift diam-diam.
      v_hasil := '{"status":"konflik","alasan":"transaksi_tertaut_utang"}'::jsonb;
    elsif v_old.investasi_transaksi_id is not null then
      -- investasi_0043: baris pokok/fee/hasil investasi hanya berubah
      -- lewat RPC investasi atomik; edit/hapus op umum akan memutus
      -- kesesuaian saldo, modal, dan kepemilikan aset.
      v_hasil := '{"status":"konflik","alasan":"transaksi_tertaut_investasi"}'::jsonb;
    else
      -- Kunci akun lama+baru urutan tetap untuk mencegah deadlock.
      perform 1 from akun where id in (v_old.akun_id, v_akun) and user_id = v_uid order by id for update;
      -- guard_saldo_tidak_minus_0036: delta bersih per rekening (edit
      -- memperhitungkan nominal lama) tidak boleh membuat saldo minus.
      v_delta := (case when v_deleted then 0 else public._delta_transaksi(v_jenis, v_jumlah) end)
        - (case when v_old.akun_id = v_akun then public._delta_transaksi(v_old.jenis, v_old.jumlah) else 0 end);
      select saldo_cache into v_saldo from akun where id = v_akun and user_id = v_uid;
      if (v_delta < 0 and v_saldo + v_delta < 0)
         or (v_old.akun_id is distinct from v_akun
             and -public._delta_transaksi(v_old.jenis, v_old.jumlah) < 0
             and (select saldo_cache from akun where id = v_old.akun_id and user_id = v_uid)
                 - public._delta_transaksi(v_old.jenis, v_old.jumlah) < 0) then
        v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
        update sync_ops set hasil = v_hasil where op_id = p_op_id;
        return v_hasil;
      end if;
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
  exception when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;


revoke all on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op_transaksi(uuid,uuid,int,jsonb,text) to authenticated;

-- impor_baris: sama seperti 0042 + cabang investasi
-- (komentar penanda lama dipertahankan utuh).
create or replace function public.impor_baris(p_tabel text, p_baris jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n int := 0;
begin
  -- impor_ulang_rekening_0032 impor_ulang_pindah_0033
  if v_uid is null then raise exception 'PERLU_LOGIN'; end if;
  if p_baris is null or jsonb_typeof(p_baris) <> 'array' then
    raise exception 'p_baris harus array JSON';
  end if;
  if jsonb_array_length(p_baris) > 10000 then
    raise exception 'p_baris melebihi 10000 baris per panggilan';
  end if;

  if p_tabel = 'akun' then
    insert into public.akun (id, user_id, nama, tipe, saldo_awal, saldo_cache, deleted_at)
    select id, v_uid, nama, coalesce(tipe, 'Lainnya'),
      coalesce(saldo_awal, 0), coalesce(saldo_awal, 0), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, tipe text, saldo_awal bigint, deleted_at timestamptz)
    on conflict (id) do update set saldo_awal = excluded.saldo_awal
      where public.akun.user_id = v_uid
        and public.akun.saldo_awal is distinct from excluded.saldo_awal;
  elsif p_tabel = 'kategori' then
    insert into public.kategori (id, user_id, nama, jenis, deleted_at)
    select id, v_uid, nama, jenis, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'utang' then
    insert into public.utang (id, user_id, nama_pihak, arah, tipe, total,
      sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan, status, deleted_at)
    select id, v_uid, nama_pihak, coalesce(arah, 'utang'), coalesce(tipe, 'Utang'),
      total, sisa_cache, cicilan_per_bulan, tgl_jatuh_tempo, tgl_diberikan,
      coalesce(status, 'Belum Lunas'), deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama_pihak text, arah text, tipe text, total bigint,
      sisa_cache bigint, cicilan_per_bulan bigint, tgl_jatuh_tempo date, tgl_diberikan date,
      status text, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'transaksi' then
    insert into public.transaksi (id, user_id, jenis, jumlah, akun_id, dari_id,
      ke_id, kategori_id, utang_id, pembayaran_utang_id, tanggal, jam,
      catatan, ref_struk, investasi_transaksi_id, investasi_tipe, investasi_peran, deleted_at)
    select id, v_uid, jenis, jumlah, akun_id, dari_id, ke_id, kategori_id,
      utang_id, pembayaran_utang_id, tanggal, coalesce(jam, '00:00'::time),
      coalesce(catatan, ''), nullif(left(trim(coalesce(ref_struk, '')), 40), ''),
      investasi_transaksi_id, investasi_tipe, investasi_peran, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, jenis text, jumlah bigint, akun_id uuid, dari_id uuid,
      ke_id uuid, kategori_id uuid, utang_id uuid, pembayaran_utang_id uuid,
      tanggal date, jam time, catatan text, ref_struk text,
      investasi_transaksi_id uuid, investasi_tipe text, investasi_peran text,
      deleted_at timestamptz)
    on conflict (id) do update set jenis = excluded.jenis,
        akun_id = excluded.akun_id, dari_id = excluded.dari_id,
        ke_id = excluded.ke_id
      where public.transaksi.user_id = v_uid
        and (public.transaksi.jenis is distinct from excluded.jenis
          or public.transaksi.akun_id is distinct from excluded.akun_id
          or public.transaksi.dari_id is distinct from excluded.dari_id
          or public.transaksi.ke_id is distinct from excluded.ke_id);
  elsif p_tabel = 'pembayaran_utang' then
    insert into public.pembayaran_utang (id, user_id, utang_id, transaksi_id,
      akun_id, jumlah, kredit, potongan, tanggal, deleted_at)
    select id, v_uid, utang_id, transaksi_id, akun_id, jumlah, kredit,
      coalesce(potongan, kredit - jumlah), tanggal, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, utang_id uuid, transaksi_id uuid, akun_id uuid, jumlah bigint,
      kredit bigint, potongan bigint, tanggal date, deleted_at timestamptz)
    on conflict (id) do update set akun_id = excluded.akun_id
      where public.pembayaran_utang.user_id = v_uid
        and public.pembayaran_utang.akun_id is distinct from excluded.akun_id;
  elsif p_tabel = 'budget' then
    insert into public.budget (id, user_id, kategori_id, bulan, batas, deleted_at)
    select id, v_uid, kategori_id, bulan, batas, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, kategori_id uuid, bulan text, batas bigint,
      deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'investasi_aset' then
    -- investasi_0043: aset impor apa adanya (jumlah/modal/harga manual);
    -- saldo tunai tetap dibangun dari baris transaksi pokok/fee/hasil.
    insert into public.investasi_aset (id, user_id, nama, jenis, satuan,
      jumlah, modal_total, harga_sekarang, deleted_at)
    select id, v_uid, nama, jenis, satuan, jumlah, modal_total,
      harga_sekarang, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, nama text, jenis text, satuan text, jumlah numeric,
      modal_total bigint, harga_sekarang bigint, deleted_at timestamptz)
    on conflict do nothing;
  elsif p_tabel = 'investasi_transaksi' then
    -- investasi_0043: dipanggil dua tahap klien — sebelum transaksi
    -- (tautan transaksi_*_id kosong) lalu sesudahnya untuk memasang
    -- tautan; on conflict hanya memperbarui tautan milik sendiri.
    insert into public.investasi_transaksi (id, user_id, aset_id, aset_tujuan_id,
      akun_id, tipe, jumlah_satuan, harga_per_satuan, nilai_transaksi,
      jumlah_tujuan, harga_tujuan, nilai_tujuan, fee,
      modal_terlepas, untung_rugi, tanggal, jam,
      transaksi_pokok_id, transaksi_pokok_tujuan_id, transaksi_fee_id,
      transaksi_hasil_id, deleted_at)
    select id, v_uid, aset_id, aset_tujuan_id, akun_id, tipe, jumlah_satuan,
      harga_per_satuan, nilai_transaksi, jumlah_tujuan, harga_tujuan,
      nilai_tujuan, fee, modal_terlepas, untung_rugi,
      tanggal, coalesce(jam, '00:00'::time),
      transaksi_pokok_id, transaksi_pokok_tujuan_id, transaksi_fee_id,
      transaksi_hasil_id, deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, aset_id uuid, aset_tujuan_id uuid, akun_id uuid, tipe text,
      jumlah_satuan numeric, harga_per_satuan bigint, nilai_transaksi bigint,
      jumlah_tujuan numeric, harga_tujuan bigint, nilai_tujuan bigint,
      fee bigint, modal_terlepas bigint, untung_rugi bigint, tanggal date,
      jam time, transaksi_pokok_id uuid, transaksi_pokok_tujuan_id uuid,
      transaksi_fee_id uuid, transaksi_hasil_id uuid, deleted_at timestamptz)
    on conflict (id) do update set
        transaksi_pokok_id = excluded.transaksi_pokok_id,
        transaksi_pokok_tujuan_id = excluded.transaksi_pokok_tujuan_id,
        transaksi_fee_id = excluded.transaksi_fee_id,
        transaksi_hasil_id = excluded.transaksi_hasil_id
      where public.investasi_transaksi.user_id = v_uid;
  else
    raise exception 'tabel impor tidak dikenal: %', p_tabel;
  end if;

  get diagnostics v_n = row_count;
  return jsonb_build_object('status', 'ok', 'dimasukkan', v_n);
end $$;

revoke all on function public.impor_baris(text, jsonb) from public, anon;
grant execute on function public.impor_baris(text, jsonb) to authenticated;

-- hapus_semua_data: sama seperti 0040 + tabel investasi
-- (frasa konfirmasi + audit tidak berubah).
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
  -- Frasa baku baru + frasa lama masa transisi (lihat kepala migrasi).
  -- is distinct from: null ikut ditolak, perbandingan persis.
  if p_konfirmasi is distinct from 'DELETE ALL DATA'
     and p_konfirmasi is distinct from 'HAPUS SEMUA' then
    raise exception 'konfirmasi tidak cocok';
  end if;
  update public.transaksi set pembayaran_utang_id = null
    where user_id = v_uid and pembayaran_utang_id is not null;
  -- investasi_0043: putus tautan melingkar transaksi <-> investasi
  -- sebelum menghapus kedua tabelnya.
  update public.transaksi set investasi_transaksi_id = null, investasi_tipe = null, investasi_peran = null
    where user_id = v_uid and investasi_transaksi_id is not null;
  foreach v_tabel in array array[
    'mutasi_log','investasi_transaksi','investasi_aset','pembayaran_utang','transaksi','budget',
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

-- Penanda 43 mengikuti pola bungkus 0042.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0042'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0042;
  end if;
end $$;
revoke all on function public.penanda_migrasi_0042() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0042() || jsonb_build_object(
    'versi', 43,
    'investasi_0043',
      (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname in ('investasi_aset','investasi_transaksi')
          and c.relrowsecurity and c.relforcerowsecurity) = 2
      and (select count(distinct p.proname) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('investasi_beli','investasi_jual','investasi_tukar','investasi_harga')
          and p.prosrc like '%investasi_0043%') = 4
      and (select count(*) from information_schema.columns
        where table_schema = 'public' and table_name = 'transaksi'
          and column_name in ('investasi_transaksi_id','investasi_tipe','investasi_peran')) = 3
  );
end $$;
revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;
