-- Lanjutan lokal draf Fase 1: op umum tabel non-transaksi, kursor tarik,
-- dan pengetatan direct CRUD tanpa memutus jalur impor yang sudah live.
-- Belum di-apply ke Supabase nyata.

-- Hapus fisik bukan jalur normal. Soft-delete lewat update deleted_at/RPC.
do $$
declare t text;
begin
  foreach t in array array['profil','akun','kategori','utang','transaksi','pembayaran_utang','budget'] loop
    execute format('drop policy if exists %I_delete on public.%I', t, t);
    execute format('revoke delete on public.%I from authenticated', t);
  end loop;
end $$;

-- Klien tidak boleh mengubah cache/version/user lewat PATCH langsung.
-- Kolom update yang tersisa adalah kolom aman + tautan impor transaksi.
revoke update on public.profil, public.akun, public.kategori, public.utang,
  public.transaksi, public.pembayaran_utang, public.budget from authenticated;
grant update (nama, mata_uang, updated_at) on public.profil to authenticated;
grant update (nama, tipe, deleted_at, updated_at) on public.akun to authenticated;
grant update (nama, jenis, deleted_at, updated_at) on public.kategori to authenticated;
grant update (nama_pihak, arah, tipe, cicilan_per_bulan, tgl_jatuh_tempo, status, deleted_at, updated_at)
  on public.utang to authenticated;
grant update (pembayaran_utang_id, deleted_at, updated_at) on public.transaksi to authenticated;
grant update (deleted_at, updated_at) on public.pembayaran_utang to authenticated;
grant update (kategori_id, bulan, batas, deleted_at, updated_at) on public.budget to authenticated;

-- Version/updated_at dijaga database. RPC yang sudah menaikkan version
-- tidak dinaikkan dua kali; PATCH langsung yang tidak menyentuh version
-- tetap tercatat sebagai perubahan baru untuk konflik + kursor pull.
create or replace function public._jaga_version()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.created_at := now();
    new.updated_at := now();
  else
    if new.version = old.version then
      new.version := old.version + 1;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profil','akun','kategori','utang','transaksi','pembayaran_utang','budget'] loop
    execute format('drop trigger if exists %I_jaga_version on public.%I', t, t);
    execute format(
      'create trigger %I_jaga_version before insert or update on public.%I
       for each row execute function public._jaga_version()', t, t);
  end loop;
end $$;

-- Op umum untuk akun/kategori/utang/budget. Ledger dicatat dulu, payload
-- di-allowlist per tabel, user_id/version/cache tidak dipercaya dari klien.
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
          where id = p_id and user_id = v_uid and version = p_base_version for update;
        if not found then
          v_hasil := '{"status":"konflik"}'::jsonb;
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
              where t.id = $2 and t.user_id = $3 and t.version = $4',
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
  end;

  update sync_ops set hasil = v_hasil where op_id = p_op_id;
  return v_hasil;
end $$;

-- Kursor tarik per tabel: (updated_at,id) stabil, hanya baris pemanggil,
-- termasuk soft-delete agar perangkat lain tahu baris sudah dihapus.
create or replace function public.tarik_perubahan(
  p_tabel text, p_sejak timestamptz default null,
  p_id_terakhir uuid default null, p_batas int default 500
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_baris jsonb;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_tabel not in ('akun','kategori','utang','transaksi','pembayaran_utang','budget') then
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

revoke all on function public._jaga_version() from public, anon;
revoke all on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) from public, anon;
revoke all on function public.tarik_perubahan(text,timestamptz,uuid,int) from public, anon;
grant execute on function public.terapkan_op(uuid,text,text,uuid,int,jsonb,text) to authenticated;
grant execute on function public.tarik_perubahan(text,timestamptz,uuid,int) to authenticated;
