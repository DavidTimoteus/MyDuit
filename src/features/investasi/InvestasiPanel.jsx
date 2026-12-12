import { useEffect, useMemo, useState } from 'react'
import { formatRupiah } from '../../lib/format.js'
import { useBahasa } from '../../lib/i18n.js'
import { IS_DEMO_UID } from '../../lib/mockData.js'
import { ClaySelect } from '../../components/clay-ui.jsx'
import { facadeSupabase } from '../../lib/supabaseFacade.js'
import { useInvestasiList } from './useInvestasiList.js'
import {
  JENIS_INVESTASI, SATUAN_INVESTASI,
  beliInvestasi, jualInvestasi, perbaruiHarga, ringkasAset, ringkasInvestasi, tukarInvestasi,
} from './investasi.js'

// Halaman sub-menu Investasi (tab keempat): aset terpisah dari saldo
// tunai, harga manual. Produksi lewat facade Supabase (op atomik
// outbox); demo lokal di localStorage perangkat ini.

const IKON_JENIS = {
  emas: 'savings', reksadana: 'monitoring', saham: 'insights',
  kripto: 'currency_exchange', lainnya: 'trending_up',
}

const fmtJumlah = (n) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: 8 })
const tandaRp = (n) => `${n >= 0 ? '+' : '−'}${formatRupiah(Math.abs(n))}`

export default function InvestasiPanel({ uid, akunList }) {
  const { t: tr } = useBahasa()
  const demo = IS_DEMO_UID(uid)
  const dataServer = useInvestasiList(uid)
  const [dataDemo, setDataDemo] = useState(null)
  const data = demo && dataDemo ? dataDemo : dataServer
  const [detailId, setDetailId] = useState(null)
  const [form, setForm] = useState(null)
  const [isian, setIsian] = useState({})
  const [galat, setGalat] = useState('')
  const [menyimpan, setMenyimpan] = useState(false)
  const [infoBuka, setInfoBuka] = useState(false)

  const ringkas = useMemo(() => ringkasInvestasi(data.aset), [data.aset])
  const untung = ringkas.untungRugiBelumTerealisasi
  const akunOpsi = (akunList || []).filter((a) => !a.deleted)
    .map((a) => ({ value: a.id, label: a.nama }))
  const namaAset = (id) => data.aset.find((a) => a.id === id)?.nama || ''

  // FAB bottom nav di sub-menu Investasi membuka form beli baru.
  useEffect(() => {
    const handler = () => bukaForm('beli-baru', null)
    window.addEventListener('myduit:investasi-add', handler)
    return () => window.removeEventListener('myduit:investasi-add', handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [akunOpsi.length])

  const bukaForm = (mode, aset) => {
    setGalat('')
    setForm({ mode, asetId: aset?.id || null })
    setIsian({
      nama: '', jenis: 'emas', satuan: aset?.satuan || 'gram',
      jumlah: '', harga: aset && mode !== 'beli-baru' ? String(aset.hargaSekarang) : '',
      fee: '0', rekeningId: akunOpsi[0]?.value || '',
      tujuanId: '', namaTujuan: '', jenisTujuan: 'reksadana', satuanTujuan: 'unit',
      jumlahTujuan: '', hargaTujuan: '',
    })
    if (aset) setDetailId(aset.id)
  }

  const simpanDemo = (hasilData) => {
    setDataDemo(hasilData)
    try { localStorage.setItem(`myduit:investasi-lokal:${uid}`, JSON.stringify(hasilData)) } catch { /* demo */ }
  }

  const simpan = async (e) => {
    e.preventDefault()
    if (menyimpan) return
    const jumlahSatuan = Number(String(isian.jumlah).replace(',', '.'))
    const hargaPerSatuan = Number(isian.harga)
    const fee = Number(isian.fee || 0)
    const tanggal = new Date().toISOString().slice(0, 10)
    const rekeningNama = akunOpsi.find((a) => a.value === isian.rekeningId)?.label || ''
    const aset = data.aset.find((a) => a.id === form.asetId)
    try {
      setMenyimpan(true)
      if (!demo) {
        if (form.mode === 'harga') {
          await facadeSupabase.perbaruiHargaInvestasi(uid, { asetId: aset.id, harga: hargaPerSatuan })
        } else if (form.mode === 'jual') {
          await facadeSupabase.jualInvestasi(uid, {
            asetId: aset.id, jumlah: jumlahSatuan, harga: hargaPerSatuan, fee, akunId: isian.rekeningId,
          })
        } else if (form.mode === 'tukar') {
          await facadeSupabase.tukarInvestasi(uid, {
            asetId: aset.id,
            asetTujuanId: isian.tujuanId || null,
            namaTujuan: isian.namaTujuan.trim() || tr(`investasi_jenis_${isian.jenisTujuan}`),
            jenisTujuan: isian.jenisTujuan, satuanTujuan: isian.satuanTujuan,
            jumlah: jumlahSatuan, harga: hargaPerSatuan,
            jumlahTujuan: Number(String(isian.jumlahTujuan).replace(',', '.')),
            hargaTujuan: Number(isian.hargaTujuan), fee, akunId: isian.rekeningId,
          })
        } else {
          await facadeSupabase.beliInvestasi(uid, {
            asetId: form.mode === 'beli-baru' ? null : aset.id,
            nama: form.mode === 'beli-baru'
              ? (isian.nama.trim() || tr(`investasi_jenis_${isian.jenis}`)) : aset.nama,
            jenis: form.mode === 'beli-baru' ? isian.jenis : aset.jenis,
            satuan: form.mode === 'beli-baru' ? isian.satuan : aset.satuan,
            jumlah: jumlahSatuan, harga: hargaPerSatuan, fee, akunId: isian.rekeningId,
          })
        }
      } else if (form.mode === 'harga') {
        const baru = perbaruiHarga(aset, hargaPerSatuan)
        simpanDemo({ ...data, aset: data.aset.map((a) => (a.id === baru.id ? baru : a)) })
      } else if (form.mode === 'jual') {
        const hasil = jualInvestasi(aset, { jumlahSatuan, hargaPerSatuan, fee, rekeningId: isian.rekeningId, tanggal })
        simpanDemo({
          aset: data.aset.map((a) => (a.id === hasil.aset.id ? hasil.aset : a)),
          transaksi: [...data.transaksi, { id: `inv-${Date.now()}`, asetId: aset.id, rekeningNama, ...hasil.transaksi }],
        })
      } else if (form.mode === 'tukar') {
        const tujuanLama = data.aset.find((a) => a.id === isian.tujuanId)
        const tujuanAwal = tujuanLama || {
          id: `inv-${Date.now()}`, nama: isian.namaTujuan.trim() || tr(`investasi_jenis_${isian.jenisTujuan}`),
          jenis: isian.jenisTujuan, satuan: isian.satuanTujuan, jumlah: 0, modalTotal: 0, hargaSekarang: 0,
        }
        const hasil = tukarInvestasi(aset, tujuanAwal, {
          jumlahSatuan, hargaPerSatuan,
          jumlahTujuan: Number(String(isian.jumlahTujuan).replace(',', '.')),
          hargaTujuan: Number(isian.hargaTujuan), fee, rekeningId: isian.rekeningId, tanggal,
        })
        simpanDemo({
          aset: [
            ...data.aset.map((a) => (a.id === aset.id ? hasil.aset
              : a.id === tujuanAwal.id ? hasil.asetTujuan : a)),
            ...(tujuanLama ? [] : [hasil.asetTujuan]),
          ],
          transaksi: [...data.transaksi, {
            id: `inv-${Date.now()}`, asetId: aset.id, asetTujuanId: tujuanAwal.id, rekeningNama, ...hasil.transaksi,
          }],
        })
      } else {
        const asetAwal = form.mode === 'beli-baru'
          ? {
            id: `inv-${Date.now()}`, nama: isian.nama.trim() || tr(`investasi_jenis_${isian.jenis}`),
            jenis: isian.jenis, satuan: isian.satuan, jumlah: 0, modalTotal: 0, hargaSekarang: 0,
          }
          : aset
        const hasil = beliInvestasi(asetAwal, { jumlahSatuan, hargaPerSatuan, fee, rekeningId: isian.rekeningId, tanggal })
        simpanDemo({
          aset: form.mode === 'beli-baru'
            ? [...data.aset, hasil.aset]
            : data.aset.map((a) => (a.id === hasil.aset.id ? hasil.aset : a)),
          transaksi: [...data.transaksi, { id: `inv-${Date.now()}`, asetId: hasil.aset.id, rekeningNama, ...hasil.transaksi }],
        })
        setDetailId(hasil.aset.id)
      }
      setForm(null)
    } catch (err) {
      const pesan = String(err?.message || '')
      setGalat(/saldo/i.test(pesan) ? tr('investasi_saldo_kurang')
        : /melebihi-milik/.test(pesan) ? tr('investasi_jual_melebihi')
          : tr('investasi_galat'))
    } finally {
      setMenyimpan(false)
    }
  }

  const labelSatuan = (s) => tr(`investasi_satuan_${s}`)
  const inputCls = 'clay-input field-md w-full rounded-2xl px-3.5 text-sm font-semibold text-slate-800'
  const labelCls = 'mb-0.5 block text-[11px] font-bold uppercase tracking-wide text-slate-500'

  const renderForm = (aset) => {
    if (!form || (aset ? form.asetId !== aset.id : form.mode !== 'beli-baru')) return null
    const satuan = aset?.satuan || isian.satuan
    const nilai = Math.round((Number(String(isian.jumlah).replace(',', '.')) || 0) * (Number(isian.harga) || 0))
    return (
      <form onSubmit={simpan} className="neu-inset mt-3 rounded-2xl p-3.5" data-form-investasi={form.mode}>
        {form.mode === 'beli-baru' && (
          <>
            <label className={labelCls}>{tr('investasi_nama_aset')}</label>
            <input value={isian.nama} onChange={(e) => setIsian({ ...isian, nama: e.target.value })}
              placeholder={tr('investasi_nama_contoh')} maxLength={60} className={`${inputCls} mb-3`} />
            <div className="mb-3 grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>{tr('investasi_jenis')}</label>
                <ClaySelect value={isian.jenis} onChange={(v) => setIsian({ ...isian, jenis: v })}
                  options={JENIS_INVESTASI.map((j) => ({ value: j, label: tr(`investasi_jenis_${j}`) }))} />
              </div>
              <div>
                <label className={labelCls}>{tr('investasi_satuan')}</label>
                <ClaySelect value={isian.satuan} onChange={(v) => setIsian({ ...isian, satuan: v })}
                  options={SATUAN_INVESTASI.map((s) => ({ value: s, label: labelSatuan(s) }))} />
              </div>
            </div>
          </>
        )}
        {form.mode !== 'harga' && (
          <>
            <label className={labelCls}>{tr('investasi_jumlah_satuan', { satuan: labelSatuan(satuan) })}</label>
            <input value={isian.jumlah} inputMode="decimal" placeholder="0,02"
              onChange={(e) => setIsian({ ...isian, jumlah: e.target.value })} className={`${inputCls} mb-3`} />
          </>
        )}
        <label className={labelCls}>
          {tr(form.mode === 'harga' ? 'investasi_harga_sekarang' : 'investasi_harga_per_satuan', { satuan: labelSatuan(satuan) })}
        </label>
        <input value={isian.harga} inputMode="numeric" placeholder="1000000"
          onChange={(e) => setIsian({ ...isian, harga: e.target.value.replace(/[^\d]/g, '') })} className={`${inputCls} mb-3`} />
        {form.mode === 'tukar' && (
          <>
            <label className={labelCls}>{tr('investasi_tukar_ke')}</label>
            <ClaySelect value={isian.tujuanId} onChange={(v) => setIsian({ ...isian, tujuanId: v })}
              options={[
                { value: '', label: tr('investasi_tukar_baru') },
                ...data.aset.filter((a) => !a.deleted && a.id !== aset?.id)
                  .map((a) => ({ value: a.id, label: a.nama })),
              ]} className="mb-3" />
            {!isian.tujuanId && (
              <>
                <label className={labelCls}>{tr('investasi_nama_aset')}</label>
                <input value={isian.namaTujuan} onChange={(e) => setIsian({ ...isian, namaTujuan: e.target.value })}
                  maxLength={60} className={`${inputCls} mb-3`} />
                <div className="mb-3 grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>{tr('investasi_jenis')}</label>
                    <ClaySelect value={isian.jenisTujuan} onChange={(v) => setIsian({ ...isian, jenisTujuan: v })}
                      options={JENIS_INVESTASI.map((j) => ({ value: j, label: tr(`investasi_jenis_${j}`) }))} />
                  </div>
                  <div>
                    <label className={labelCls}>{tr('investasi_satuan')}</label>
                    <ClaySelect value={isian.satuanTujuan} onChange={(v) => setIsian({ ...isian, satuanTujuan: v })}
                      options={SATUAN_INVESTASI.map((s) => ({ value: s, label: labelSatuan(s) }))} />
                  </div>
                </div>
              </>
            )}
            <label className={labelCls}>{tr('investasi_jumlah_tujuan', { satuan: labelSatuan(data.aset.find((a) => a.id === isian.tujuanId)?.satuan || isian.satuanTujuan) })}</label>
            <input value={isian.jumlahTujuan} inputMode="decimal" placeholder="300"
              onChange={(e) => setIsian({ ...isian, jumlahTujuan: e.target.value })} className={`${inputCls} mb-3`} />
            <label className={labelCls}>{tr('investasi_harga_tujuan', { satuan: labelSatuan(data.aset.find((a) => a.id === isian.tujuanId)?.satuan || isian.satuanTujuan) })}</label>
            <input value={isian.hargaTujuan} inputMode="numeric" placeholder="1000"
              onChange={(e) => setIsian({ ...isian, hargaTujuan: e.target.value.replace(/[^\d]/g, '') })} className={`${inputCls} mb-3`} />
            <p className="mb-3 text-[11px] leading-snug text-slate-500">{tr('investasi_tukar_definisi')}</p>
          </>
        )}
        {form.mode !== 'harga' && (
          <>
            <label className={labelCls}>{tr('investasi_fee')}</label>
            <input value={isian.fee} inputMode="numeric"
              onChange={(e) => setIsian({ ...isian, fee: e.target.value.replace(/[^\d]/g, '') })} className={`${inputCls} mb-3`} />
            <label className={labelCls}>{tr(form.mode === 'jual' ? 'investasi_ke_rekening' : 'investasi_dari_rekening')}</label>
            <ClaySelect value={isian.rekeningId} onChange={(v) => setIsian({ ...isian, rekeningId: v })}
              options={akunOpsi} className="mb-3" />
            {nilai > 0 && (
              <p className="mb-3 text-xs font-semibold text-slate-600">
                {formatRupiah(nilai)}{Number(isian.fee) > 0 ? ` + ${tr('investasi_fee_label', { nominal: formatRupiah(Number(isian.fee)) })}` : ''}
              </p>
            )}
          </>
        )}
        {galat && <p role="alert" className="mb-3 text-xs font-bold text-expenseText">{galat}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={menyimpan} className="clay-btn clay-key-blue solid-blue btn-md flex-1 px-4 text-xs font-extrabold text-white disabled:opacity-60">
            {tr(form.mode === 'jual' ? 'investasi_simpan_jual' : form.mode === 'tukar' ? 'investasi_simpan_tukar' : form.mode === 'harga' ? 'investasi_simpan_harga' : 'investasi_simpan_beli')}
          </button>
          <button type="button" onClick={() => setForm(null)}
            className="clay-chip clay-key-neutral rounded-full px-4 py-2 text-xs font-extrabold text-slate-700">
            {tr('batal')}
          </button>
        </div>
      </form>
    )
  }

  return (
    <section aria-label={tr('investasi_judul')} data-investasi-total={ringkas.totalNilai}
      className="inv-panel neu-card mt-2 rounded-2xl bg-[#E5E5E5] p-3 md:p-4">
      {/* Kartu total kompak seperti Rekening: nilai kiri, modal+untung
          kanan, penjelasan panjang dilipat di tombol info. */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="inv-panel-ikon material-symbols-outlined icon-sm" style={{ fontVariationSettings: "'FILL' 1" }} aria-hidden="true">
              trending_up
            </span>
            <h3 className="whitespace-nowrap text-[11px] font-bold uppercase tracking-wide text-slate-600 sm:text-xs">{tr('investasi_judul')}</h3>
            <button type="button" aria-expanded={infoBuka} aria-label={tr('investasi_info')}
              title={tr('investasi_info')} onClick={() => setInfoBuka(!infoBuka)}
              className="neu-btn flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E5E5E5] text-slate-500">
              <span className="material-symbols-outlined icon-sm" aria-hidden="true">info</span>
            </button>
          </div>
          <p className="mt-0.5 truncate font-mono text-xl font-black tracking-tight text-slate-900 tabular-nums md:text-2xl">
            {formatRupiah(ringkas.totalNilai)}
          </p>
          <p className="truncate text-[11px] font-medium text-slate-500">{tr('investasi_bukan_tunai')}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[11px] font-medium text-slate-500">{tr('investasi_total_modal')}</p>
          <p className="font-mono text-sm font-black text-slate-800 tabular-nums">{formatRupiah(ringkas.totalModal)}</p>
          <p className={`mt-0.5 font-mono text-sm font-black tabular-nums ${untung >= 0 ? 'text-incomeText' : 'text-expenseText'}`}>
            {tandaRp(untung)}
          </p>
          <p className="text-[11px] font-medium text-slate-500">
            {tr(untung >= 0 ? 'investasi_untung_belum' : 'investasi_rugi_belum')}
          </p>
        </div>
      </div>

      {infoBuka && (
        <p className="neu-inset mt-2.5 rounded-2xl p-3 text-[11px] leading-snug text-slate-600">{tr('investasi_definisi')}</p>
      )}

      {data.aset.length === 0 && (
        <p className="mt-3 text-xs font-semibold text-slate-600">{tr('investasi_kosong')}</p>
      )}

      <ul className="mt-2.5 space-y-2">
        {data.aset.filter((a) => !a.deleted).map((aset) => {
          const r = ringkasAset(aset)
          const buka = detailId === aset.id
          const riwayat = data.transaksi.filter((t) => t.asetId === aset.id || t.asetTujuanId === aset.id)
          return (
            <li key={aset.id} className="inv-aset-kartu neu-inset rounded-2xl p-3" data-aset-investasi={aset.nama}>
              <button type="button" aria-expanded={buka}
                onClick={() => setDetailId(buka ? null : aset.id)}
                className="flex w-full items-center gap-2 text-left">
                <span className="inv-aset-ikon clay-icon-tile flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">{IKON_JENIS[aset.jenis] || 'trending_up'}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span title={aset.nama} className="block truncate text-sm font-extrabold text-slate-800">
                    {aset.nama}
                  </span>
                  <span className="block truncate text-[11px] font-medium text-slate-500">
                    {tr('investasi_dimiliki', { jumlah: fmtJumlah(aset.jumlah), satuan: labelSatuan(aset.satuan) })}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-mono text-sm font-black text-slate-900 tabular-nums">{formatRupiah(r.nilaiSekarang)}</span>
                  <span className={`block font-mono text-xs font-extrabold tabular-nums ${r.untungRugiBelumTerealisasi >= 0 ? 'text-incomeText' : 'text-expenseText'}`}>
                    {tandaRp(r.untungRugiBelumTerealisasi)}
                  </span>
                </span>
                <span className="material-symbols-outlined icon-sm shrink-0 text-slate-400" aria-hidden="true">
                  {buka ? 'expand_less' : 'expand_more'}
                </span>
              </button>

              {buka && (
                <div className="mt-3 border-t border-slate-300/60 pt-3">
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="font-medium text-slate-500">{tr('investasi_harga_sekarang', { satuan: labelSatuan(aset.satuan) })}</dt>
                      <dd className="font-mono font-extrabold text-slate-800 tabular-nums">{formatRupiah(aset.hargaSekarang)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">{tr('investasi_rata_modal', { nominal: '', satuan: labelSatuan(aset.satuan) }).trim()}</dt>
                      <dd className="font-mono font-extrabold text-slate-800 tabular-nums">{formatRupiah(Math.round(r.rataRataModal))}</dd>
                    </div>
                  </dl>
                  {riwayat.length > 0 && (
                    <>
                      <p className="mt-3 text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('investasi_riwayat')}</p>
                      <ul className="mt-1 space-y-1 text-xs font-semibold text-slate-600">
                        {riwayat.map((t) => (
                          <li key={t.id} className="flex flex-wrap gap-x-2">
                            <span>{t.tanggal}</span>
                            <span>{t.tipe === 'tukar'
                              ? tr('investasi_tukar_label', {
                                jumlah: fmtJumlah(t.jumlahSatuan), satuan: labelSatuan(aset.satuan),
                                nominal: formatRupiah(t.nilaiTransaksi), tujuan: namaAset(t.asetTujuanId),
                              })
                              : tr(t.tipe === 'beli' ? 'investasi_beli_label' : 'investasi_jual_label', {
                                jumlah: fmtJumlah(t.jumlahSatuan), satuan: labelSatuan(aset.satuan),
                                nominal: formatRupiah(t.nilaiTransaksi),
                              })}</span>
                            {t.rekeningNama && <span>· {t.rekeningNama}</span>}
                            {t.fee > 0 && <span>· {tr('investasi_fee_label', { nominal: formatRupiah(t.fee) })}</span>}
                            {(t.tipe === 'jual' || t.tipe === 'tukar') && t.untungRugiTerealisasi != null && (
                              <span className={t.untungRugiTerealisasi >= 0 ? 'text-incomeText' : 'text-expenseText'}>
                                · {tr(t.untungRugiTerealisasi >= 0 ? 'investasi_untung_jual' : 'investasi_rugi_jual', { nominal: formatRupiah(Math.abs(t.untungRugiTerealisasi)) })}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => bukaForm('beli', aset)}
                      className="clay-chip clay-key-blue rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700">
                      {tr('investasi_beli_lagi')}
                    </button>
                    <button type="button" onClick={() => bukaForm('jual', aset)}
                      className="clay-chip clay-key-neutral rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700">
                      {tr('investasi_jual')}
                    </button>
                    <button type="button" onClick={() => bukaForm('tukar', aset)}
                      className="clay-chip clay-key-neutral rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700">
                      {tr('investasi_tukar')}
                    </button>
                    <button type="button" onClick={() => bukaForm('harga', aset)}
                      className="clay-chip clay-key-neutral rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700">
                      {tr('investasi_perbarui_harga')}
                    </button>
                  </div>
                  {renderForm(aset)}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <button type="button" onClick={() => bukaForm('beli-baru', null)}
        className="inv-cta clay-btn btn-md mt-2.5 flex w-full items-center justify-center gap-1.5 px-4 text-xs font-extrabold">
        <span className="material-symbols-outlined icon-sm" aria-hidden="true">add_circle</span>
        {tr('investasi_tambah')}
      </button>
      {renderForm(null)}
      {demo && <p className="mt-2 truncate text-[11px] italic text-slate-500">{tr('investasi_prototipe')}</p>}
    </section>
  )
}
