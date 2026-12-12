-- 0041: tanggal piutang diberikan (Boss 12 Des 2026). Form piutang kini
-- menyediakan "Tanggal diberikan"; sebelumnya piutang yang diberikan
-- kemarin/minggu lalu tercatat seolah hari ini dan umurnya tidak ketahuan.
-- Kolom baru public.utang.tgl_diberikan (date, null untuk utang/cicilan
-- dan piutang lama — tidak dikarang dari created_at). Isi terapkan_op
-- sama dengan 0031 + tgl_diberikan di allowlist/insert/update utang;
-- isi impor_baris sama dengan 0033 + kolom itu di cabang utang, supaya
-- backup yang memuat tanggal diberikan ikut terimpor. Guard lama utuh:
-- payload tanggal rusak menjadi tidak_valid tersimpan (guard 0030),
-- bukan exception yang meracuni antrean.
-- Klien lama aman: tidak mengirim tgl_diberikan, kolom tetap null dan
-- update tanpa field itu tidak mengubahnya. Gerbang klien tetap 36.
-- Urutan deploy: terapkan migrasi ini DULU, baru deploy klien baru —
-- klien baru yang duluan hanya kehilangan tanggalnya di server (field
-- diabaikan allowlist lama), sinkronisasi tidak terganggu.
-- Idempoten: aman dijalankan ulang.

alter table public.utang add column if not exists tgl_diberikan date;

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

  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, p_device_id, 'terapkan_op')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;

  -- guard_op_tidak_diizinkan_0031: tabel/operasi di luar allowlist atau
  -- payload bukan objek JSON = tidak_valid tersimpan, bukan raise P0001
  -- yang di-retry klien selamanya dan memacetkan antrean.
  if p_tabel is null or p_tabel not in ('akun','kategori','utang','budget')
     or p_operasi is null or p_operasi not in ('insert','update','delete')
     or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    v_hasil := '{"status":"tidak_valid","alasan":"op_tidak_diizinkan"}'::jsonb;
    update sync_ops set hasil = v_hasil where op_id = p_op_id;
    return v_hasil;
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
    when 'utang' then array['nama_pihak','arah','tipe','total','cicilan_per_bulan','tgl_jatuh_tempo','tgl_diberikan','status']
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
          insert into utang (id,user_id,nama_pihak,arah,tipe,total,sisa_cache,cicilan_per_bulan,tgl_jatuh_tempo,tgl_diberikan,status)
          select p_id, v_uid, r.nama_pihak, coalesce(r.arah,'utang'), coalesce(r.tipe,'Utang'),
            r.total, r.total, r.cicilan_per_bulan, r.tgl_jatuh_tempo, r.tgl_diberikan, coalesce(r.status,'Belum Lunas')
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
            tgl_diberikan = case when p_payload ? 'tgl_diberikan'
              then nullif(p_payload->>'tgl_diberikan','')::date else tgl_diberikan end,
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
      catatan, ref_struk, deleted_at)
    select id, v_uid, jenis, jumlah, akun_id, dari_id, ke_id, kategori_id,
      utang_id, pembayaran_utang_id, tanggal, coalesce(jam, '00:00'::time),
      coalesce(catatan, ''), nullif(left(trim(coalesce(ref_struk, '')), 40), ''),
      deleted_at
    from jsonb_to_recordset(p_baris) as x(
      id uuid, jenis text, jumlah bigint, akun_id uuid, dari_id uuid,
      ke_id uuid, kategori_id uuid, utang_id uuid, pembayaran_utang_id uuid,
      tanggal date, jam time, catatan text, ref_struk text,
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
  else
    raise exception 'tabel impor tidak dikenal: %', p_tabel;
  end if;

  get diagnostics v_n = row_count;
  return jsonb_build_object('status', 'ok', 'dimasukkan', v_n);
end $$;
revoke all on function public.impor_baris(text, jsonb) from public, anon;
grant execute on function public.impor_baris(text, jsonb) to authenticated;

-- Penanda naik ke 33: buktikan impor ulang pindah ada.

-- Penanda 41 mengikuti pola bungkus 0040.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0040'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0040;
  end if;
end $$;

revoke all on function public.penanda_migrasi_0040() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0040() || jsonb_build_object(
    'versi', 41,
    'tgl_diberikan_0041', exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'utang'
        and column_name = 'tgl_diberikan'
    ) and exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'terapkan_op'
        and p.prosrc like '%tgl_diberikan%'
    )
  );
end $$;

revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;
