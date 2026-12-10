-- 0037: batch op outbox (transaksi + umum) dalam satu RTT.
-- Uji beban 10 Des 2026: push sekuensial 300 op @ RTT 200ms = 60 detik.
-- Tiap op tetap lewat RPC existing (idempotensi, konflik base_version,
-- guard saldo, batas 300 op/menit sync_ops) dalam subtransaksi sendiri:
-- satu op gagal/konflik tidak menggagalkan op lain, urutan dipertahankan.
-- Op khusus (bayar/pindah/koreksi/hapus) tetap RPC sendiri di klien.
-- Gerbang klien TIDAK naik: batch opsional, klien fallback sekuensial
-- bila RPC ini belum terpasang (404).

create or replace function public.terapkan_ops_batch(p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_op jsonb;
  v_hasil jsonb;
  v_semua jsonb := '[]'::jsonb;
begin
  if v_uid is null then raise exception 'tidak login'; end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' then
    raise exception 'p_ops harus array';
  end if;
  if jsonb_array_length(p_ops) > 100 then
    raise exception 'batch maksimal 100 op';
  end if;
  for v_op in select value from jsonb_array_elements(p_ops) loop
    begin
      if v_op->>'tipe' = 'transaksi' then
        v_hasil := public.terapkan_op_transaksi(
          (v_op->>'op_id')::uuid, (v_op->>'id')::uuid,
          coalesce((v_op->>'base_version')::int, 0),
          coalesce(v_op->'data', '{}'::jsonb), v_op->>'device_id');
      elsif v_op->>'tipe' = 'umum' then
        v_hasil := public.terapkan_op(
          (v_op->>'op_id')::uuid, v_op->>'tabel', v_op->>'operasi',
          (v_op->>'id')::uuid, coalesce((v_op->>'base_version')::int, 0),
          coalesce(v_op->'data', '{}'::jsonb), v_op->>'device_id');
      else
        v_hasil := '{"status":"tidak_valid","alasan":"tipe_tidak_didukung_batch"}'::jsonb;
      end if;
    exception when others then
      if sqlerrm like 'BATAS_OP%' then
        v_hasil := '{"status":"proses","alasan":"batas_op"}'::jsonb;
      else
        v_hasil := jsonb_build_object('status', 'tidak_valid',
          'alasan', 'exception_batch', 'kode', sqlstate);
      end if;
    end;
    v_semua := v_semua || jsonb_build_array(
      jsonb_build_object('op_id', v_op->>'op_id') || coalesce(v_hasil, '{"status":"tidak_valid"}'::jsonb));
  end loop;
  return jsonb_build_object('hasil', v_semua);
end $$;
revoke all on function public.terapkan_ops_batch(jsonb) from public, anon;
grant execute on function public.terapkan_ops_batch(jsonb) to authenticated;
