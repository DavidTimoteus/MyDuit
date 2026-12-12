-- 0044: Edit/hapus investasi (koreksi) + edit/hapus aset.
-- Guard 0043 mengunci baris tunai investasi dari op umum, jadi koreksi
-- wajib RPC atomik sendiri. Semantik REPLAY: riwayat aset terdampak
-- dihitung ulang kronologis (tanggal, jam, created_at, id), bukan delta
-- naif — edit harga beli lama mengubah modal rata-rata dan
-- modal_terlepas/untung_rugi jual/tukar sesudahnya, baris tunai
-- pokok/hasil diperbarui termasuk flip pemasukan/pengeluaran dan
-- muncul/hilang saat nominal 0. Saldo rekening hanya bergerak sebesar
-- perubahan dampak tunai target (beli -(nilai+fee), jual nilai-fee,
-- tukar nilai-nilai_tujuan-fee); saldo akhir terdampak tidak minus.
-- Replay tidak sah (jual melebihi kepemilikan saat itu / fee>nilai jual)
-- ditolak tidak_valid/koreksi_merusak_riwayat tanpa perubahan sebagian.
-- harga_sekarang tidak disentuh; tipe + aset tujuan tukar terkunci;
-- tanggal boleh geser, jam lama dipertahankan. Gerbang klien naik ke
-- 44: terapkan migrasi ini DULU, baru deploy klien gerbang 44.
-- PENTING: terapkan file UTUH apa adanya (komentar penanda
-- investasi_0044 adalah bukti penanda_migrasi). Idempoten DDL; RPC
-- idempoten per op_id (sync_ops).

-- Catatan baris tunai: satu formula untuk koreksi + rename aset,
-- sama persis dengan yang ditulis RPC 0043. investasi_0044
create or replace function public._catatan_tunai_investasi(
  p_tipe text, p_peran text, p_nama text, p_satuan text, p_jumlah numeric,
  p_nama_tujuan text, p_satuan_tujuan text, p_jumlah_tujuan numeric,
  p_untung bigint
) returns text language sql immutable set search_path = public as $$
  select case
    when p_peran = 'fee' then 'Fee ' || p_tipe || ' ' || p_nama
    when p_peran = 'hasil' then
      (case when coalesce(p_untung, 0) > 0 then 'Untung ' else 'Rugi ' end)
        || p_tipe || ' ' || p_nama
    when p_peran = 'pokok_tujuan' then
      p_nama || ' → ' || p_nama_tujuan || ' · '
        || replace(trim_scale(p_jumlah_tujuan)::text, '.', ',') || ' ' || p_satuan_tujuan
    when p_tipe = 'beli' then
      p_nama || ' · ' || replace(trim_scale(p_jumlah)::text, '.', ',') || ' ' || p_satuan
    when p_tipe = 'tukar' then
      p_nama || ' · ' || replace(trim_scale(p_jumlah)::text, '.', ',') || ' ' || p_satuan
        || ' → ' || p_nama_tujuan || ' (modal kembali)'
    else
      p_nama || ' · ' || replace(trim_scale(p_jumlah)::text, '.', ',') || ' ' || p_satuan
        || ' (modal kembali)'
  end
$$;
revoke all on function public._catatan_tunai_investasi(text,text,text,text,numeric,text,text,numeric,bigint)
  from public, anon, authenticated;

-- Edit/hapus transaksi investasi atomik + idempoten (replay). investasi_0044
create or replace function public.investasi_koreksi(
  p_op_id uuid, p_aksi text, p_investasi_id uuid,
  p_jumlah numeric, p_harga bigint, p_fee bigint,
  p_akun_id uuid, p_tanggal date,
  p_jumlah_tujuan numeric, p_harga_tujuan bigint,
  p_kategori_pokok_masuk_id uuid, p_kategori_pokok_keluar_id uuid,
  p_kategori_tujuan_id uuid, p_kategori_fee_id uuid,
  p_kategori_hasil_masuk_id uuid, p_kategori_hasil_keluar_id uuid,
  p_tx_baru_ids jsonb, p_base_version int, p_base_version_tujuan int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int;
  v_target public.investasi_transaksi%rowtype;
  v_aset public.investasi_aset%rowtype;
  v_tujuan public.investasi_aset%rowtype;
  v_jumlah1 numeric := 0; v_modal1 bigint := 0;
  v_jumlah2 numeric := 0; v_modal2 bigint := 0;
  v_replay jsonb := '[]'::jsonb;
  v_rusak boolean := false;
  v_delta_lama bigint; v_delta_baru bigint;
  r record; e jsonb; c jsonb;
  v_jumlah numeric; v_harga bigint; v_fee bigint; v_nilai bigint;
  v_jumlah_tujuan numeric; v_harga_tujuan bigint; v_nilai_tujuan bigint;
  v_modal bigint; v_untung bigint; v_tanggal date; v_akun uuid;
  v_nama text; v_satuan text; v_nama_tujuan text; v_satuan_tujuan text;
  v_tunai jsonb; v_berubah boolean;
  v_kunci text[] := '{}';
  v_id_baru text; v_pointer jsonb;
  v_tx_lama public.transaksi%rowtype;
  v_kategori uuid;
begin
  -- investasi_0044
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_koreksi')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    select * into v_target from investasi_transaksi
      where id = p_investasi_id and user_id = v_uid;
    if v_target.id is null then
      v_hasil := '{"status":"tidak_ditemukan"}'::jsonb;
    elsif p_aksi not in ('edit','hapus') then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif v_target.deleted_at is not null and p_aksi = 'hapus' then
      -- Hapus yang sudah terhapus: duplikat, tanpa delta apa pun.
      v_hasil := '{"status":"duplikat"}'::jsonb;
    elsif v_target.deleted_at is not null then
      v_hasil := '{"status":"konflik","alasan":"investasi_sudah_terhapus"}'::jsonb;
    else
      -- Kunci aset terdampak urutan id tetap: anti-deadlock vs
      -- beli/jual/tukar/koreksi berlawanan.
      perform 1 from investasi_aset
        where id in (v_target.aset_id, v_target.aset_tujuan_id)
          and user_id = v_uid order by id for update;
      select * into v_target from investasi_transaksi
        where id = p_investasi_id and user_id = v_uid for update;
      select * into v_aset from investasi_aset
        where id = v_target.aset_id and user_id = v_uid;
      if v_target.aset_tujuan_id is not null then
        select * into v_tujuan from investasi_aset
          where id = v_target.aset_tujuan_id and user_id = v_uid;
      end if;
      if v_target.deleted_at is not null and p_aksi = 'hapus' then
        v_hasil := '{"status":"duplikat"}'::jsonb;
      elsif v_target.deleted_at is not null then
        v_hasil := '{"status":"konflik","alasan":"investasi_sudah_terhapus"}'::jsonb;
      elsif v_aset.id is null or v_aset.deleted_at is not null
         or (v_target.aset_tujuan_id is not null
             and (v_tujuan.id is null or v_tujuan.deleted_at is not null)) then
        v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
      elsif p_base_version is null or v_aset.version <> p_base_version then
        v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
      elsif v_target.aset_tujuan_id is not null
         and (p_base_version_tujuan is null or v_tujuan.version <> p_base_version_tujuan) then
        v_hasil := jsonb_build_object('status','konflik','version_server',v_tujuan.version);
      elsif p_aksi = 'edit' and (
            p_jumlah is null or p_jumlah <= 0 or p_harga is null or p_harga <= 0
            or p_fee is null or p_fee < 0 or p_tanggal is null or p_akun_id is null
            or round(p_jumlah * p_harga) <= 0
            or (v_target.tipe = 'tukar' and (
                  p_jumlah_tujuan is null or p_jumlah_tujuan <= 0
                  or p_harga_tujuan is null or p_harga_tujuan <= 0
                  or round(p_jumlah_tujuan * p_harga_tujuan) <= 0))) then
        v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
      elsif p_aksi = 'edit' and not exists (
            select 1 from akun where id = p_akun_id and user_id = v_uid
              and deleted_at is null) then
        v_hasil := '{"status":"tidak_ditemukan","alasan":"rekening_tidak_aktif"}'::jsonb;
      elsif exists (
            select 1 from unnest(array[
              p_kategori_pokok_masuk_id, p_kategori_pokok_keluar_id,
              p_kategori_tujuan_id, p_kategori_fee_id,
              p_kategori_hasil_masuk_id, p_kategori_hasil_keluar_id]) k
            where k is not null and not exists (
              select 1 from kategori where id = k and user_id = v_uid
                and deleted_at is null)) then
        v_hasil := '{"status":"tidak_ditemukan","alasan":"kategori_tidak_aktif"}'::jsonb;
      elsif p_tx_baru_ids is not null and jsonb_typeof(p_tx_baru_ids) <> 'object' then
        v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
      else
        -- REPLAY kronologis riwayat aset terdampak.
        for r in
          select t.* from investasi_transaksi t
          where t.user_id = v_uid and t.deleted_at is null
            and (t.aset_id in (v_aset.id, v_tujuan.id)
                 or t.aset_tujuan_id in (v_aset.id, v_tujuan.id))
            and not (p_aksi = 'hapus' and t.id = v_target.id)
          order by (case when p_aksi = 'edit' and t.id = v_target.id
                         then p_tanggal else t.tanggal end),
                   t.jam, t.created_at, t.id
        loop
          if p_aksi = 'edit' and r.id = v_target.id then
            v_jumlah := p_jumlah; v_harga := p_harga; v_fee := p_fee;
            v_akun := p_akun_id; v_tanggal := p_tanggal;
            v_jumlah_tujuan := p_jumlah_tujuan; v_harga_tujuan := p_harga_tujuan;
          else
            v_jumlah := r.jumlah_satuan; v_harga := r.harga_per_satuan;
            v_fee := r.fee; v_akun := r.akun_id; v_tanggal := r.tanggal;
            v_jumlah_tujuan := r.jumlah_tujuan; v_harga_tujuan := r.harga_tujuan;
          end if;
          v_nilai := round(v_jumlah * v_harga)::bigint;
          v_modal := r.modal_terlepas; v_untung := r.untung_rugi;
          v_nilai_tujuan := r.nilai_tujuan;
          if v_jumlah <= 0 or v_harga <= 0 or v_fee < 0 or v_nilai <= 0 then
            v_rusak := true; exit;
          end if;
          if r.tipe = 'beli' then
            v_modal := null; v_untung := null;
            if r.aset_id = v_aset.id then
              v_jumlah1 := v_jumlah1 + v_jumlah; v_modal1 := v_modal1 + v_nilai;
            elsif r.aset_id = v_tujuan.id then
              v_jumlah2 := v_jumlah2 + v_jumlah; v_modal2 := v_modal2 + v_nilai;
            end if;
          elsif r.tipe in ('jual','tukar') then
            if r.tipe = 'jual' and v_fee > v_nilai then
              v_rusak := true; exit;
            end if;
            if r.aset_id = v_aset.id then
              if v_jumlah > v_jumlah1 then v_rusak := true; exit; end if;
              v_modal := case when v_jumlah >= v_jumlah1 then v_modal1
                else round(v_modal1 * v_jumlah / v_jumlah1)::bigint end;
              v_untung := v_nilai - v_modal;
              v_jumlah1 := case when v_jumlah >= v_jumlah1 then 0
                else v_jumlah1 - v_jumlah end;
              v_modal1 := v_modal1 - v_modal;
              if v_jumlah1 = 0 then v_modal1 := 0; end if;
            elsif r.aset_id = v_tujuan.id then
              if v_jumlah > v_jumlah2 then v_rusak := true; exit; end if;
              v_modal := case when v_jumlah >= v_jumlah2 then v_modal2
                else round(v_modal2 * v_jumlah / v_jumlah2)::bigint end;
              v_untung := v_nilai - v_modal;
              v_jumlah2 := case when v_jumlah >= v_jumlah2 then 0
                else v_jumlah2 - v_jumlah end;
              v_modal2 := v_modal2 - v_modal;
              if v_jumlah2 = 0 then v_modal2 := 0; end if;
            end if;
            if r.tipe = 'tukar' then
              if v_jumlah_tujuan is null or v_jumlah_tujuan <= 0
                 or v_harga_tujuan is null or v_harga_tujuan <= 0 then
                v_rusak := true; exit;
              end if;
              v_nilai_tujuan := round(v_jumlah_tujuan * v_harga_tujuan)::bigint;
              if v_nilai_tujuan <= 0 then v_rusak := true; exit; end if;
              if r.aset_tujuan_id = v_aset.id then
                v_jumlah1 := v_jumlah1 + v_jumlah_tujuan;
                v_modal1 := v_modal1 + v_nilai_tujuan;
              elsif r.aset_tujuan_id = v_tujuan.id then
                v_jumlah2 := v_jumlah2 + v_jumlah_tujuan;
                v_modal2 := v_modal2 + v_nilai_tujuan;
              end if;
            end if;
          else
            v_rusak := true; exit;
          end if;
          -- Nama/satuan untuk catatan (aset ketiga tukar masuk dibaca).
          if r.aset_id = v_aset.id then
            v_nama := v_aset.nama; v_satuan := v_aset.satuan;
          elsif r.aset_id = v_tujuan.id then
            v_nama := v_tujuan.nama; v_satuan := v_tujuan.satuan;
          else
            select nama, satuan into v_nama, v_satuan from investasi_aset
              where id = r.aset_id and user_id = v_uid;
          end if;
          if r.aset_tujuan_id = v_aset.id then
            v_nama_tujuan := v_aset.nama; v_satuan_tujuan := v_aset.satuan;
          elsif r.aset_tujuan_id = v_tujuan.id then
            v_nama_tujuan := v_tujuan.nama; v_satuan_tujuan := v_tujuan.satuan;
          elsif r.aset_tujuan_id is not null then
            select nama, satuan into v_nama_tujuan, v_satuan_tujuan
              from investasi_aset where id = r.aset_tujuan_id and user_id = v_uid;
          else
            v_nama_tujuan := null; v_satuan_tujuan := null;
          end if;
          -- Baris tunai yang seharusnya ada sesudah replay.
          v_tunai := '[]'::jsonb;
          if r.tipe = 'beli' then
            v_tunai := v_tunai || jsonb_build_object(
              'peran','pokok','jenis','pengeluaran','jumlah',v_nilai,
              'kategori_id',p_kategori_pokok_keluar_id,
              'catatan',public._catatan_tunai_investasi(r.tipe,'pokok',v_nama,
                v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
          else
            if coalesce(v_modal,0) > 0 then
              v_tunai := v_tunai || jsonb_build_object(
                'peran','pokok','jenis','pemasukan','jumlah',v_modal,
                'kategori_id',p_kategori_pokok_masuk_id,
                'catatan',public._catatan_tunai_investasi(r.tipe,'pokok',v_nama,
                  v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
            end if;
            if r.tipe = 'tukar' then
              v_tunai := v_tunai || jsonb_build_object(
                'peran','pokok_tujuan','jenis','pengeluaran','jumlah',v_nilai_tujuan,
                'kategori_id',p_kategori_tujuan_id,
                'catatan',public._catatan_tunai_investasi(r.tipe,'pokok_tujuan',v_nama,
                  v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
            end if;
            if coalesce(v_untung,0) <> 0 then
              v_tunai := v_tunai || jsonb_build_object(
                'peran','hasil',
                'jenis',case when v_untung > 0 then 'pemasukan' else 'pengeluaran' end,
                'jumlah',abs(v_untung),
                'kategori_id',case when v_untung > 0
                  then p_kategori_hasil_masuk_id else p_kategori_hasil_keluar_id end,
                'catatan',public._catatan_tunai_investasi(r.tipe,'hasil',v_nama,
                  v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
            end if;
          end if;
          if v_fee > 0 then
            v_tunai := v_tunai || jsonb_build_object(
              'peran','fee','jenis','pengeluaran','jumlah',v_fee,
              'kategori_id',p_kategori_fee_id,
              'catatan',public._catatan_tunai_investasi(r.tipe,'fee',v_nama,
                v_satuan,v_jumlah,v_nama_tujuan,v_satuan_tujuan,v_jumlah_tujuan,v_untung));
          end if;
          v_berubah := (p_aksi = 'edit' and r.id = v_target.id)
            or v_jumlah is distinct from r.jumlah_satuan
            or v_harga is distinct from r.harga_per_satuan
            or v_nilai is distinct from r.nilai_transaksi
            or v_jumlah_tujuan is distinct from r.jumlah_tujuan
            or v_harga_tujuan is distinct from r.harga_tujuan
            or v_nilai_tujuan is distinct from r.nilai_tujuan
            or v_fee is distinct from r.fee
            or v_modal is distinct from r.modal_terlepas
            or v_untung is distinct from r.untung_rugi
            or v_akun is distinct from r.akun_id
            or v_tanggal is distinct from r.tanggal;
          v_replay := v_replay || jsonb_build_object(
            'id',r.id,'aset_id',r.aset_id,'aset_tujuan_id',r.aset_tujuan_id,
            'akun_id',v_akun,'tipe',r.tipe,'jumlah_satuan',v_jumlah::text,
            'harga_per_satuan',v_harga,'nilai_transaksi',v_nilai,
            'jumlah_tujuan',v_jumlah_tujuan::text,'harga_tujuan',v_harga_tujuan,
            'nilai_tujuan',v_nilai_tujuan,'fee',v_fee,
            'modal_terlepas',v_modal,'untung_rugi',v_untung,
            'tanggal',v_tanggal,'jam',r.jam,'berubah',v_berubah,
            'transaksi_pokok_id',r.transaksi_pokok_id,
            'transaksi_pokok_tujuan_id',r.transaksi_pokok_tujuan_id,
            'transaksi_fee_id',r.transaksi_fee_id,
            'transaksi_hasil_id',r.transaksi_hasil_id,
            'tunai',v_tunai);
        end loop;

        if v_rusak then
          v_hasil := '{"status":"tidak_valid","alasan":"koreksi_merusak_riwayat"}'::jsonb;
        else
          -- Saldo: hanya perubahan dampak tunai target.
          v_delta_lama := case v_target.tipe
            when 'beli' then -(v_target.nilai_transaksi + v_target.fee)
            when 'jual' then v_target.nilai_transaksi - v_target.fee
            else v_target.nilai_transaksi - coalesce(v_target.nilai_tujuan,0)
              - v_target.fee end;
          v_delta_baru := case when p_aksi = 'hapus' then 0
            when v_target.tipe = 'beli' then -(round(p_jumlah*p_harga)::bigint + p_fee)
            when v_target.tipe = 'jual' then round(p_jumlah*p_harga)::bigint - p_fee
            else round(p_jumlah*p_harga)::bigint
              - round(p_jumlah_tujuan*p_harga_tujuan)::bigint - p_fee end;
          perform 1 from akun
            where id in (v_target.akun_id, p_akun_id) and user_id = v_uid
            order by id for update;
          if exists (
            select 1 from akun a where a.user_id = v_uid and (
              (a.id = v_target.akun_id and a.saldo_cache - v_delta_lama
                + (case when p_aksi = 'edit' and p_akun_id = v_target.akun_id
                        then v_delta_baru else 0 end) < 0)
              or (p_aksi = 'edit' and a.id = p_akun_id
                  and p_akun_id <> v_target.akun_id
                  and a.saldo_cache + v_delta_baru < 0))) then
            v_hasil := '{"status":"tidak_valid","alasan":"saldo_tidak_mencukupi"}'::jsonb;
          else
            -- Pra-validasi id baris tunai baru dari klien sebelum menulis.
            for e in select * from jsonb_array_elements(v_replay) loop
              for c in select * from jsonb_array_elements(e->'tunai') loop
                v_kunci := v_kunci || ((e->>'id') || ':' || (c->>'peran'));
                if (e->>('transaksi_' || (c->>'peran') || '_id')) is null then
                  v_id_baru := coalesce(p_tx_baru_ids,'{}'::jsonb)
                    ->> ((e->>'id') || ':' || (c->>'peran'));
                  if v_id_baru is null
                     or v_id_baru !~ '^[0-9a-fA-F-]{36}$' then
                    v_rusak := true;
                  end if;
                end if;
              end loop;
            end loop;
            if v_rusak then
              v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
            else
              -- Terapkan baris tunai: update / muncul / hilang.
              for e in select * from jsonb_array_elements(v_replay) loop
                v_pointer := '{}'::jsonb;
                for c in select * from jsonb_array_elements(e->'tunai') loop
                  v_id_baru := e->>('transaksi_' || (c->>'peran') || '_id');
                  v_kategori := nullif(c->>'kategori_id','')::uuid;
                  if v_id_baru is not null then
                    select * into v_tx_lama from transaksi
                      where id = v_id_baru::uuid and user_id = v_uid
                        and deleted_at is null;
                  else
                    v_tx_lama := null;
                  end if;
                  if v_tx_lama.id is null then
                    v_id_baru := (p_tx_baru_ids
                      ->> ((e->>'id') || ':' || (c->>'peran')));
                    insert into transaksi (id,user_id,jenis,jumlah,akun_id,
                      kategori_id,tanggal,jam,catatan,investasi_transaksi_id,
                      investasi_tipe,investasi_peran)
                    values (v_id_baru::uuid,v_uid,c->>'jenis',
                      (c->>'jumlah')::bigint,(e->>'akun_id')::uuid,v_kategori,
                      (e->>'tanggal')::date,(e->>'jam')::time,c->>'catatan',
                      (e->>'id')::uuid,e->>'tipe',c->>'peran');
                  else
                    v_kategori := coalesce(v_kategori, v_tx_lama.kategori_id);
                    if v_tx_lama.jenis is distinct from c->>'jenis'
                       or v_tx_lama.jumlah is distinct from (c->>'jumlah')::bigint
                       or v_tx_lama.akun_id is distinct from (e->>'akun_id')::uuid
                       or v_tx_lama.kategori_id is distinct from v_kategori
                       or v_tx_lama.tanggal is distinct from (e->>'tanggal')::date
                       or v_tx_lama.jam is distinct from (e->>'jam')::time
                       or v_tx_lama.catatan is distinct from c->>'catatan' then
                      update transaksi set jenis = c->>'jenis',
                        jumlah = (c->>'jumlah')::bigint,
                        akun_id = (e->>'akun_id')::uuid,
                        kategori_id = v_kategori,
                        tanggal = (e->>'tanggal')::date,
                        jam = (e->>'jam')::time, catatan = c->>'catatan',
                        version = version + 1, updated_at = now()
                        where id = v_tx_lama.id;
                    end if;
                    v_id_baru := v_tx_lama.id::text;
                  end if;
                  v_pointer := v_pointer
                    || jsonb_build_object(c->>'peran', v_id_baru);
                end loop;
                -- Transaksi investasi berubah / pointer tunai berubah.
                if (e->>'berubah')::boolean
                   or (v_pointer->>'pokok') is distinct from (e->>'transaksi_pokok_id')
                   or (v_pointer->>'pokok_tujuan') is distinct from (e->>'transaksi_pokok_tujuan_id')
                   or (v_pointer->>'fee') is distinct from (e->>'transaksi_fee_id')
                   or (v_pointer->>'hasil') is distinct from (e->>'transaksi_hasil_id') then
                  update investasi_transaksi set
                    akun_id = (e->>'akun_id')::uuid,
                    jumlah_satuan = (e->>'jumlah_satuan')::numeric,
                    harga_per_satuan = (e->>'harga_per_satuan')::bigint,
                    nilai_transaksi = (e->>'nilai_transaksi')::bigint,
                    jumlah_tujuan = nullif(e->>'jumlah_tujuan','')::numeric,
                    harga_tujuan = nullif(e->>'harga_tujuan','')::bigint,
                    nilai_tujuan = nullif(e->>'nilai_tujuan','')::bigint,
                    fee = (e->>'fee')::bigint,
                    modal_terlepas = nullif(e->>'modal_terlepas','')::bigint,
                    untung_rugi = nullif(e->>'untung_rugi','')::bigint,
                    tanggal = (e->>'tanggal')::date,
                    transaksi_pokok_id = nullif(v_pointer->>'pokok','')::uuid,
                    transaksi_pokok_tujuan_id = nullif(v_pointer->>'pokok_tujuan','')::uuid,
                    transaksi_fee_id = nullif(v_pointer->>'fee','')::uuid,
                    transaksi_hasil_id = nullif(v_pointer->>'hasil','')::uuid,
                    version = version + 1, updated_at = now()
                    where id = (e->>'id')::uuid;
                end if;
              end loop;
              -- Baris tunai replay/target yang tidak lagi diinginkan.
              update transaksi set deleted_at = now(),
                version = version + 1, updated_at = now()
                where user_id = v_uid and deleted_at is null
                  and investasi_transaksi_id in (
                    select (x->>'id')::uuid from jsonb_array_elements(v_replay) x
                    union select v_target.id)
                  and (investasi_transaksi_id::text || ':' || investasi_peran)
                    <> all (v_kunci);
              if p_aksi = 'hapus' then
                update investasi_transaksi set deleted_at = now(),
                  version = version + 1, updated_at = now()
                  where id = v_target.id;
              end if;
              -- Aset terdampak: version +1 sekali, harga tidak disentuh.
              update investasi_aset set jumlah = v_jumlah1,
                modal_total = case when v_jumlah1 > 0 then v_modal1 else 0 end,
                version = version + 1, updated_at = now()
                where id = v_aset.id;
              if v_tujuan.id is not null then
                update investasi_aset set jumlah = v_jumlah2,
                  modal_total = case when v_jumlah2 > 0 then v_modal2 else 0 end,
                  version = version + 1, updated_at = now()
                  where id = v_tujuan.id;
              end if;
              -- Saldo rekening terdampak.
              if v_delta_lama <> 0 or (p_aksi = 'edit' and p_akun_id = v_target.akun_id) then
                update akun set saldo_cache = saldo_cache - v_delta_lama
                    + (case when p_aksi = 'edit' and p_akun_id = v_target.akun_id
                            then v_delta_baru else 0 end),
                  version = version + 1, updated_at = now()
                  where id = v_target.akun_id and user_id = v_uid
                    and (-v_delta_lama + (case when p_aksi = 'edit'
                      and p_akun_id = v_target.akun_id then v_delta_baru else 0 end)) <> 0;
              end if;
              if p_aksi = 'edit' and p_akun_id <> v_target.akun_id
                 and v_delta_baru <> 0 then
                update akun set saldo_cache = saldo_cache + v_delta_baru,
                  version = version + 1, updated_at = now()
                  where id = p_akun_id and user_id = v_uid;
              end if;
              v_hasil := jsonb_build_object('status','ok',
                'version',v_aset.version + 1,
                'version_tujuan',case when v_tujuan.id is null then null
                  else v_tujuan.version + 1 end);
            end if;
          end if;
        end if;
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
revoke all on function public.investasi_koreksi(uuid,text,uuid,numeric,bigint,bigint,uuid,date,numeric,bigint,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,int,int) from public, anon;
grant execute on function public.investasi_koreksi(uuid,text,uuid,numeric,bigint,bigint,uuid,date,numeric,bigint,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,int,int) to authenticated;

-- Edit metadata aset (nama/jenis/satuan) / hapus aset tanpa transaksi
-- aktif. Edit nama/satuan memperbarui catatan baris tunai terkait.
-- investasi_0044
create or replace function public.investasi_aset_koreksi(
  p_op_id uuid, p_aksi text, p_aset_id uuid,
  p_nama text, p_jenis text, p_satuan text, p_base_version int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_hasil jsonb; v_baris int;
  v_aset public.investasi_aset%rowtype;
  r record; v_peran text; v_id uuid; v_catatan text;
  v_nama text; v_satuan text; v_nama_tujuan text; v_satuan_tujuan text;
begin
  -- investasi_0044
  if v_uid is null then raise exception 'tidak login'; end if;
  insert into sync_ops (op_id, user_id, hasil, device_id, tipe)
    values (p_op_id, v_uid, '{"status":"proses"}'::jsonb, null, 'investasi_aset_koreksi')
    on conflict (op_id) do nothing;
  get diagnostics v_baris = row_count;
  if v_baris = 0 then
    select hasil into v_hasil from sync_ops where op_id = p_op_id and user_id = v_uid;
    return coalesce(v_hasil, '{"status":"duplikat"}'::jsonb);
  end if;
  begin
    select * into v_aset from investasi_aset
      where id = p_aset_id and user_id = v_uid for update;
    if p_aksi not in ('edit','hapus') then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif v_aset.id is null then
      v_hasil := '{"status":"tidak_ditemukan","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif v_aset.deleted_at is not null and p_aksi = 'hapus' then
      v_hasil := '{"status":"duplikat"}'::jsonb;
    elsif v_aset.deleted_at is not null then
      v_hasil := '{"status":"konflik","alasan":"aset_tidak_aktif"}'::jsonb;
    elsif p_base_version is null or v_aset.version <> p_base_version then
      v_hasil := jsonb_build_object('status','konflik','version_server',v_aset.version);
    elsif p_aksi = 'edit' and (
          char_length(btrim(coalesce(p_nama,''))) not between 1 and 60
          or p_jenis not in ('emas','reksadana','saham','kripto','lainnya')
          or p_satuan not in ('gram','unit','lembar')) then
      v_hasil := '{"status":"tidak_valid","alasan":"investasi_tidak_valid"}'::jsonb;
    elsif p_aksi = 'hapus' and exists (
          select 1 from investasi_transaksi
          where user_id = v_uid and deleted_at is null
            and (aset_id = p_aset_id or aset_tujuan_id = p_aset_id)) then
      v_hasil := '{"status":"tidak_valid","alasan":"aset_masih_punya_transaksi"}'::jsonb;
    elsif p_aksi = 'hapus' then
      update investasi_aset set deleted_at = now(),
        version = version + 1, updated_at = now() where id = p_aset_id;
      v_hasil := jsonb_build_object('status','ok','version',v_aset.version + 1);
    else
      update investasi_aset set nama = btrim(p_nama), jenis = p_jenis,
        satuan = p_satuan, version = version + 1, updated_at = now()
        where id = p_aset_id;
      -- Catatan baris tunai terkait mengikuti nama/satuan baru.
      for r in
        select * from investasi_transaksi
        where user_id = v_uid and deleted_at is null
          and (aset_id = p_aset_id or aset_tujuan_id = p_aset_id)
      loop
        if r.aset_id = p_aset_id then
          v_nama := btrim(p_nama); v_satuan := p_satuan;
        else
          select nama, satuan into v_nama, v_satuan from investasi_aset
            where id = r.aset_id and user_id = v_uid;
        end if;
        if r.aset_tujuan_id = p_aset_id then
          v_nama_tujuan := btrim(p_nama); v_satuan_tujuan := p_satuan;
        elsif r.aset_tujuan_id is not null then
          select nama, satuan into v_nama_tujuan, v_satuan_tujuan
            from investasi_aset where id = r.aset_tujuan_id and user_id = v_uid;
        else
          v_nama_tujuan := null; v_satuan_tujuan := null;
        end if;
        foreach v_peran in array array['pokok','pokok_tujuan','fee','hasil'] loop
          v_id := case v_peran
            when 'pokok' then r.transaksi_pokok_id
            when 'pokok_tujuan' then r.transaksi_pokok_tujuan_id
            when 'fee' then r.transaksi_fee_id
            else r.transaksi_hasil_id end;
          if v_id is not null then
            v_catatan := public._catatan_tunai_investasi(r.tipe, v_peran,
              v_nama, v_satuan, r.jumlah_satuan, v_nama_tujuan,
              v_satuan_tujuan, r.jumlah_tujuan, r.untung_rugi);
            update transaksi set catatan = v_catatan,
              version = version + 1, updated_at = now()
              where id = v_id and user_id = v_uid and deleted_at is null
                and catatan is distinct from v_catatan;
          end if;
        end loop;
      end loop;
      v_hasil := jsonb_build_object('status','ok','version',v_aset.version + 1);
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
revoke all on function public.investasi_aset_koreksi(uuid,text,uuid,text,text,text,int) from public, anon;
grant execute on function public.investasi_aset_koreksi(uuid,text,uuid,text,text,text,int) to authenticated;

-- Penanda 44 mengikuti pola bungkus 0043.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'penanda_migrasi_0043'
  ) then
    alter function public.penanda_migrasi() rename to penanda_migrasi_0043;
  end if;
end $$;
revoke all on function public.penanda_migrasi_0043() from public, anon, authenticated;

create or replace function public.penanda_migrasi()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'tidak login'; end if;
  return public.penanda_migrasi_0043() || jsonb_build_object(
    'versi', 44,
    'investasi_0044',
      (select count(distinct p.proname) from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in ('investasi_koreksi','investasi_aset_koreksi')
          and p.prosrc like '%investasi_0044%') = 2
  );
end $$;
revoke all on function public.penanda_migrasi() from public, anon;
grant execute on function public.penanda_migrasi() to authenticated;
