-- 0036: op baru (pengeluaran/pindah/bayar/koreksi) tidak boleh membuat
-- saldo minus. Impor historis (impor_baris) sengaja tidak diguard.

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

create or replace function public.pindah_saldo(
  p_op_id uuid, p_transaksi_id uuid, p_dari_id uuid, p_ke_id uuid,
  p_jumlah bigint, p_tanggal date, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_saldo bigint;
begin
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
    insert into transaksi (id,user_id,jenis,jumlah,akun_id,dari_id,ke_id,tanggal,catatan)
      values (p_transaksi_id, v_uid, 'pindah', p_jumlah, null, p_dari_id, p_ke_id, p_tanggal, '');
    update akun set saldo_cache = saldo_cache - p_jumlah, version = version + 1, updated_at = now()
      where id = p_dari_id and user_id = v_uid;
    update akun set saldo_cache = saldo_cache + p_jumlah, version = version + 1, updated_at = now()
      where id = p_ke_id and user_id = v_uid;
    v_hasil := jsonb_build_object('status','ok','transaksi_id',p_transaksi_id);
  end if;
  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text) from public, anon;
grant execute on function public.pindah_saldo(uuid,uuid,uuid,uuid,bigint,date,text) to authenticated;

create or replace function public.bayar_utang(
  p_pembayaran_id uuid, p_transaksi_id uuid, p_utang_id uuid,
  p_akun_id uuid, p_kategori_id uuid,
  p_jumlah bigint, p_kredit bigint, p_tanggal date,
  p_base_version int default null, p_jam time default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_utang public.utang%rowtype;
  v_sisa bigint;
  v_saldo bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  -- guard_op_racun_0027: semua kegagalan deterministik = status, bukan exception.
  if p_jumlah is null or p_kredit is null or p_tanggal is null
     or p_jumlah <= 0 or p_kredit < p_jumlah then
    return jsonb_build_object('status','tidak_valid','alasan','nominal_tidak_valid');
  end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id and user_id = v_uid) then
    return jsonb_build_object('status','duplikat');
  end if;
  if exists (select 1 from pembayaran_utang where id = p_pembayaran_id)
     or exists (select 1 from transaksi where id = p_transaksi_id) then
    return jsonb_build_object('status','konflik','alasan','id_sudah_dipakai');
  end if;
  select * into v_utang from utang
    where id = p_utang_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    return jsonb_build_object('status','tidak_ditemukan','alasan','utang_tidak_aktif');
  end if;
  if p_base_version is not null and v_utang.version <> p_base_version then
    return jsonb_build_object('status','konflik','version_server',v_utang.version);
  end if;
  if p_kredit > v_utang.sisa_cache then
    return jsonb_build_object('status','konflik','alasan','kredit_melebihi_sisa','sisa_server',v_utang.sisa_cache);
  end if;
  select saldo_cache into v_saldo from akun where id = p_akun_id and user_id = v_uid and deleted_at is null for update;
  if not found then
    return jsonb_build_object('status','tidak_ditemukan','alasan','akun_tidak_aktif');
  end if;
  if p_kategori_id is not null and not exists (
    select 1 from kategori where id = p_kategori_id and user_id = v_uid and deleted_at is null) then
    return jsonb_build_object('status','tidak_ditemukan','alasan','kategori_tidak_aktif');
  end if;
  if v_utang.arah <> 'piutang' and v_saldo < p_jumlah then
    return jsonb_build_object('status','tidak_valid','alasan','saldo_tidak_mencukupi'); -- guard_saldo_tidak_minus_0036
  end if;
  v_sisa := v_utang.sisa_cache - p_kredit;
  insert into transaksi (id,user_id,jenis,jumlah,akun_id,kategori_id,utang_id,pembayaran_utang_id,tanggal,jam,catatan)
    values (p_transaksi_id, v_uid,
      case when v_utang.arah='piutang' then 'pemasukan' else 'pengeluaran' end,
      p_jumlah, p_akun_id, p_kategori_id, p_utang_id, p_pembayaran_id, p_tanggal, coalesce(p_jam,'00:00'::time),
      case when v_utang.arah='piutang' then 'Terima piutang ' when v_utang.tipe='Cicilan' then 'Bayar cicilan ' else 'Bayar utang ' end || v_utang.nama_pihak); -- jam_bayar_cicilan_0035
  insert into pembayaran_utang (id,user_id,utang_id,transaksi_id,akun_id,jumlah,kredit,potongan,tanggal,jam)
    values (p_pembayaran_id, v_uid, p_utang_id, p_transaksi_id, p_akun_id,
      p_jumlah, p_kredit, p_kredit - p_jumlah, p_tanggal, coalesce(p_jam,'00:00'::time));
  update utang set sisa_cache = v_sisa, version = version + 1, updated_at = now(),
    status = case when v_sisa = 0 then 'Lunas' else status end
    where id = p_utang_id;
  update akun set saldo_cache = saldo_cache + case when v_utang.arah='piutang' then p_jumlah else -p_jumlah end,
    version = version + 1, updated_at = now() where id = p_akun_id and user_id = v_uid;
  return jsonb_build_object('status','ok','sisa',v_sisa);
end $$;

revoke all on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int,time) from public, anon;
grant execute on function public.bayar_utang(uuid,uuid,uuid,uuid,uuid,bigint,bigint,date,int,time) to authenticated;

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
  -- guard_hapus_khusus_0028: saldo null = tidak_valid, bukan exception.
  if p_saldo_baru is null or p_saldo_baru < 0 then -- guard_saldo_tidak_minus_0036
    v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_valid"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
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
      saldo_awal = saldo_awal + v_delta,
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
revoke all on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) from public, anon;
grant execute on function public.koreksi_saldo(uuid,uuid,bigint,text,text,int,text) to authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 36,
    'guard_saldo_tidak_minus', exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('terapkan_op_transaksi','pindah_saldo','bayar_utang','koreksi_saldo') and p.prosrc like '%guard_saldo_tidak_minus_0036%' group by () having count(distinct p.proname)=4),
    'jam_bayar_cicilan', exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='bayar_utang' and p.prosrc like '%jam_bayar_cicilan_0035%') and exists (select 1 from information_schema.columns where table_schema='public' and table_name='pembayaran_utang' and column_name='jam'),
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
      ),
    'kunci_basis_mata_uang', exists (
      select 1 from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'profil'
        and t.tgname = 'profil_kunci_basis' and not t.tgisinternal
    ),
    'grant_berbahaya_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'truncate')
      and not has_table_privilege('authenticated', 'public.kategori', 'truncate')
      and not has_table_privilege('authenticated', 'public.utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.transaksi', 'truncate')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'truncate')
      and not has_table_privilege('authenticated', 'public.budget', 'truncate')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'truncate')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'truncate')
      and not has_table_privilege('authenticated', 'public.akun', 'references')
      and not has_table_privilege('authenticated', 'public.akun', 'trigger')
      and not has_table_privilege('anon', 'public.akun', 'truncate')
      and not has_table_privilege('anon', 'public.transaksi', 'truncate'),
    'fungsi_internal_tertutup',
      not has_function_privilege('authenticated', 'public._delta_transaksi(text,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public._jaga_version()', 'execute')
      and not has_function_privilege('authenticated', 'public._saldo_awal_dari_cache()', 'execute')
      and not has_function_privilege('authenticated', 'public._status_utang_turunan()', 'execute')
      and not has_function_privilege('authenticated', 'public._kunci_basis_mata_uang()', 'execute')
      and not has_function_privilege('anon', 'public._delta_transaksi(text,bigint)', 'execute'),
    'guard_kategori_terpakai', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%kategori_masih_dipakai%'
        and p.prosrc like '%kategori_tidak_aktif%'
    ),
    'guard_baris_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_baris_aktif_0022%'
        and p.prosrc like '%kategori_masih_dipakai%'
    ),
    'guard_transaksi_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_transaksi_aktif_0023%'
        and p.prosrc like '%transaksi_sudah_terhapus%'
    ),
    'guard_pembayaran_aktif', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
        and p.prosrc like '%guard_pembayaran_aktif_0024%'
        and p.prosrc like '%pembayaran_sudah_terhapus%'
    ),
    'guard_utang_tertaut', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
        and p.prosrc like '%guard_utang_tertaut_0025%'
        and p.prosrc like '%transaksi_tertaut_utang%'
    ),
    'guard_total_utang', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_total_utang_0026%'
        and p.prosrc like '%total_di_bawah_terbayar%'
    ),
    'guard_op_racun',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bayar_utang'
          and p.prosrc like '%guard_op_racun_0027%'
          and p.prosrc like '%kredit_melebihi_sisa%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'pindah_saldo'
          and p.prosrc like '%guard_op_racun_0027%'
      ),
    'guard_hapus_khusus',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pindah_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'hapus_pembayaran_utang'
          and p.prosrc like '%guard_hapus_khusus_0028%'
          and p.prosrc like '%tautan_tidak_cocok%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'koreksi_saldo'
          and p.prosrc like '%guard_hapus_khusus_0028%'
      ),
    'guard_tautkan_impor', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'tautkan_pembayaran_impor'
        and p.prosrc like '%guard_tautkan_impor_0029%'
        and p.prosrc like '%pasangan tidak cocok%'
    ),
    'guard_op_racun_umum',
      exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op'
          and p.prosrc like '%guard_op_racun_umum_0030%'
          and p.prosrc like '%payload_tidak_valid%'
      ) and exists (
        select 1 from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'terapkan_op_transaksi'
          and p.prosrc like '%guard_op_racun_umum_0030%'
      ),
    'guard_op_tidak_diizinkan', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%guard_op_tidak_diizinkan_0031%'
        and p.prosrc like '%op_tidak_diizinkan%'
    ),
    'impor_ulang_rekening', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_rekening_0032%'
    ),
    'impor_ulang_pindah', exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'impor_baris'
        and p.prosrc like '%impor_ulang_pindah_0033%'
    ),
    'delete_langsung_tertutup',
      not has_table_privilege('authenticated', 'public.profil', 'delete')
      and not has_table_privilege('authenticated', 'public.akun', 'delete')
      and not has_table_privilege('authenticated', 'public.kategori', 'delete')
      and not has_table_privilege('authenticated', 'public.utang', 'delete')
      and not has_table_privilege('authenticated', 'public.transaksi', 'delete')
      and not has_table_privilege('authenticated', 'public.pembayaran_utang', 'delete')
      and not has_table_privilege('authenticated', 'public.budget', 'delete')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'delete')
      and not has_table_privilege('authenticated', 'public.mutasi_log', 'delete')
      and not has_table_privilege('anon', 'public.akun', 'delete')
      and not has_table_privilege('anon', 'public.transaksi', 'delete')
  );
end $$;
