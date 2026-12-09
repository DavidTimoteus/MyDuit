-- F-06/F-07 lanjutan: op umum (terapkan_op) hanya menangkap
-- unique_violation dan op transaksi meng-cast payload di DECLARE.
-- Payload tidak valid deterministik (total utang <= 0, jenis kategori
-- salah, batas budget negatif, jumlah/tanggal/akun_id bukan formatnya)
-- meledak sebagai exception, sync_ops ikut rollback, dan klien me-retry
-- op yang sama selamanya sehingga antrean outbox macet di belakangnya
-- (pola op racun yang sama seperti 0027 untuk bayar/pindah). Kini
-- kegagalan deterministik itu menjadi tidak_valid tersimpan di
-- sync_ops; retry idempoten mengembalikan hasil yang sama.
-- Isi kedua fungsi sama dengan 0026/0025 + handler.

create or replace function public.terapkan_op(
  p_op_id uuid, p_tabel text, p_operasi text, p_id uuid,
  p_base_version int, p_payload jsonb, p_device_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb;
  v_baris int;
  v_allowed text[];
  v_cols text[];
  v_set text;
  v_old_total bigint;
  v_old_sisa bigint;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi not in ('insert','update','delete') then
    raise exception 'op tidak diizinkan';
  end if;

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;


  -- guard_baris_aktif_0022: update/delete hanya baris aktif.
  -- Guard kategori (0021): kontrak klien "kategori hanya dihapus bila
  -- terbukti tidak dipakai" ditegakkan server, bukan hanya cek lokal
  -- satu perangkat. Op hapus yang tiba sesudah perangkat lain membuat
  -- transaksi/budget berkategori ini menjadi konflik (pop-up manual),
  -- bukan soft-delete yang membuat referensi menggantung. Budget baru/
  -- edit juga tidak boleh menunjuk kategori terhapus/milik orang lain.
  if p_tabel = 'kategori' and p_operasi = 'delete' then
    perform 1 from kategori where id = p_id and user_id = v_uid for update;
    if exists (select 1 from transaksi where kategori_id = p_id and user_id = v_uid)
       or exists (select 1 from budget where kategori_id = p_id and user_id = v_uid) then
      v_hasil := '{"status":"konflik","alasan":"kategori_masih_dipakai"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;
  if p_tabel = 'budget' and p_operasi in ('insert','update')
     and coalesce(p_payload,'{}'::jsonb) ? 'kategori_id' then
    -- guard_op_racun_umum_0030: kategori_id bukan uuid = tidak_valid,
    -- bukan exception cast sebelum blok exception di bawah.
    if nullif(p_payload->>'kategori_id','') is not null
       and (p_payload->>'kategori_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
    perform 1 from kategori
      where id = nullif(p_payload->>'kategori_id','')::uuid
        and user_id = v_uid and deleted_at is null for share;
    if not found then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      update sync_ops set hasil = v_hasil where op_id = p_op_id;
      return v_hasil;
    end if;
  end if;

  v_allowed := case p_tabel
    when 'akun' then array['nama','tipe','saldo_cache']
    when 'kategori' then array['nama','jenis']
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','status']
    when 'budget' then array['kategori_id','bulan','batas']
  end;
  if p_operasi = 'update' and p_tabel = 'akun' then
    v_allowed := array['nama','tipe'];
  end if;

  select array_agg(k) into v_cols
  from jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) k
  where k = any(v_allowed);

  begin
    if p_operasi = 'insert' then
      if v_cols is null then
        v_hasil := '{"status":"tidak_valid"}'::jsonb;
      else
        if p_tabel = 'utang' then
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, coalesce(r.status,'Belum Lunas')
          from jsonb_populate_record(null::public.utang, p_payload) r
          on conflict (id) do nothing;
        else
          execute format(
            'insert into public.%I (id, user_id, %s) select $1, $2, %s
               from jsonb_populate_record(null::public.%I, $3) r
             on conflict (id) do nothing',
            p_tabel, array_to_string(v_cols, ','),
            (select string_agg('r.'||quote_ident(c), ',') from unnest(v_cols) c), p_tabel)
          using p_id, v_uid, p_payload;
        end if;
        get diagnostics v_baris = row_count;
        v_hasil := jsonb_build_object(
          'status', case when v_baris = 1 then 'ok' else 'konflik' end,
          'id', p_id, 'version', 1);
      end if;
    else
      if p_tabel = 'utang' and p_operasi = 'update' and p_payload ? 'total' then
        select total, sisa_cache into v_old_total, v_old_sisa from utang
          where id = p_id and user_id = v_uid and version = p_base_version and deleted_at is null for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
        elsif (p_payload->>'total')::bigint is null or (p_payload->>'total')::bigint <= 0 then
          -- guard_total_utang_0026: total tidak valid = tidak_valid,
          -- bukan exception check-constraint yang meracuni antrean op.
          v_hasil := '{"status":"tidak_valid","alasan":"total_tidak_valid"}'::jsonb;
        elsif (p_payload->>'total')::bigint < (v_old_total - v_old_sisa) then
          -- guard_total_utang_0026: total di bawah yang sudah terbayar
          -- akan meng-clamp sisa ke 0/Lunas dan menyembunyikan kelebihan
          -- bayar; jadikan konflik manual. Total = terbayar tetap lunas.
          v_hasil := '{"status":"konflik","alasan":"total_di_bawah_terbayar"}'::jsonb;
        else
          update utang set
            nama_pihak = coalesce(p_payload->>'nama_pihak', nama_pihak),
            arah = coalesce(p_payload->>'arah', arah),
            tipe = coalesce(p_payload->>'tipe', tipe),
            total = (p_payload->>'total')::bigint,
            sisa_cache = greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)),
            cicilan_per_bulan = case when p_payload ? 'cicilan_per_bulan'
              then nullif(p_payload->>'cicilan_per_bulan','')::bigint else cicilan_per_bulan end,
            tgl_jatuh_tempo = case when p_payload ? 'tgl_jatuh_tempo'
              then nullif(p_payload->>'tgl_jatuh_tempo','')::date else tgl_jatuh_tempo end,
            status = case
              when greatest(0, (p_payload->>'total')::bigint - (v_old_total - v_old_sisa)) = 0 then 'Lunas'
              else coalesce(p_payload->>'status','Belum Lunas') end,
            version = version + 1
          where id = p_id;
          v_hasil := jsonb_build_object('status','ok','id',p_id,'version',p_base_version+1);
        end if;
      else
        v_set := case when p_operasi = 'delete' then 'deleted_at = now()'
          else (select string_agg(quote_ident(c)||' = r.'||quote_ident(c), ', ') from unnest(v_cols) c) end;
        if v_set is null then
          v_hasil := '{"status":"tidak_valid"}'::jsonb;
        else
          execute format(
            'update public.%I t set %s, version = t.version + 1
               from jsonb_populate_record(null::public.%I, $1) r
              where t.id = $2 and t.user_id = $3 and t.version = $4 and t.deleted_at is null',
            p_tabel, v_set, p_tabel)
          using coalesce(p_payload,'{}'::jsonb), p_id, v_uid, p_base_version;
          get diagnostics v_baris = row_count;
          v_hasil := jsonb_build_object(
            'status', case when v_baris = 1 then 'ok' else 'konflik' end,
            'id', p_id, 'version', p_base_version + 1);
        end if;
      end if;
    end if;
  exception when unique_violation then
    v_hasil := '{"status":"konflik"}'::jsonb;
  when check_violation or not_null_violation or foreign_key_violation
       or invalid_text_representation or invalid_datetime_format
       or datetime_field_overflow or numeric_value_out_of_range then
    -- guard_op_racun_umum_0030: payload tidak valid deterministik
    -- (total<=0, jenis/arah salah, batas negatif, cast gagal) menjadi
    -- tidak_valid tersimpan, bukan exception yang di-retry selamanya.
    v_hasil := '{"status":"tidak_valid","alasan":"payload_tidak_valid"}'::jsonb;
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;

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

-- Penanda naik ke 30: buktikan guard op racun umum ada di kedua op.
create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return jsonb_build_object(
    'versi', 30,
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

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;
