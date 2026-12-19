import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatRupiah, isoHariIni, jamSekarang } from '../../lib/format.js'
import { useBahasa } from '../../lib/i18n.js'
import { IS_DEMO_UID } from '../../lib/mockData.js'
import { ClayDateInput, ClaySelect } from '../../components/clay-ui.jsx'
import { facadeSupabase } from '../../lib/supabaseFacade.js'
import { useInvestasiList } from './useInvestasiList.js'
import {
  JENIS_INVESTASI, SATUAN_INVESTASI,
  beliInvestasi, jualInvestasi, koreksiAsetInvestasi, koreksiInvestasi,
  asetRupiah, hargaEfektif, perbaruiHarga, pratinjauTukar, ringkasAset, ringkasInvestasi, tukarInvestasi,
  tunaiDeltaInvestasi, urutInvestasiTransaksi,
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
  const [konfirmasiHapus, setKonfirmasiHapus] = useState(null)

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
      jumlah: '', harga: aset && mode !== 'beli-baru' ? String(hargaEfektif(aset)) : '',
      fee: '0', rekeningId: akunOpsi[0]?.value || '',
      tujuanId: mode === 'tukar' ? (data.aset.find((a) => !a.deleted && a.id !== aset?.id)?.id || '') : '',
      namaTujuan: '', jenisTujuan: 'reksadana', satuanTujuan: 'unit',
      jumlahTujuan: '', hargaTujuan: '', tanggal: isoHariIni(),
    })
    if (aset) setDetailId(aset.id)
  }

  const bukaEditTransaksi = (asetDetail, t) => {
    setGalat('')
    setForm({ mode: 'edit-transaksi', asetId: asetDetail.id, transaksiId: t.id })
    setIsian({
      nama: '', jenis: 'emas', satuan: asetDetail.satuan,
      jumlah: String(t.jumlahSatuan).replace('.', ','),
      harga: String(t.hargaPerSatuan), fee: String(t.fee || 0),
      rekeningId: t.akunId || akunOpsi[0]?.value || '',
      tujuanId: t.asetTujuanId || '', namaTujuan: '',
      jenisTujuan: 'reksadana', satuanTujuan: 'unit',
      jumlahTujuan: t.jumlahTujuan == null ? '' : String(t.jumlahTujuan).replace('.', ','),
      hargaTujuan: t.hargaTujuan == null ? '' : String(t.hargaTujuan),
      tanggal: t.tanggal,
    })
    setDetailId(asetDetail.id)
  }

  const bukaEditAset = (aset) => {
    setGalat('')
    setForm({ mode: 'edit-aset', asetId: aset.id })
    setIsian({
      nama: aset.nama, jenis: aset.jenis, satuan: aset.satuan,
      jumlah: '', harga: '', fee: '0', rekeningId: akunOpsi[0]?.value || '',
      tujuanId: '', namaTujuan: '', jenisTujuan: 'reksadana', satuanTujuan: 'unit',
      jumlahTujuan: '', hargaTujuan: '', tanggal: isoHariIni(),
    })
    setDetailId(aset.id)
  }

  const pesanGalat = (err) => {
    const pesan = String(err?.message || '')
    if (pesan === tr('investasi_koreksi_merusak') || /koreksi-merusak/.test(pesan)) {
      return tr('investasi_koreksi_merusak')
    }
    if (pesan === tr('investasi_aset_masih_riwayat') || /aset-masih-punya/.test(pesan)) {
      return tr('investasi_aset_masih_riwayat')
    }
    if (/saldo/i.test(pesan)) return tr('investasi_saldo_kurang')
    if (/melebihi-milik/.test(pesan)) return tr('investasi_jual_melebihi')
    return tr('investasi_galat')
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
    const tanggal = isian.tanggal || isoHariIni()
    const jam = tanggal === isoHariIni() ? jamSekarang() : '00:00'
    const rekeningNama = akunOpsi.find((a) => a.value === isian.rekeningId)?.label || ''
    const aset = data.aset.find((a) => a.id === form.asetId)
    // Tukar sederhana: harga dua sisi otomatis dari harga sekarang.
    const tujuanTukar = form.mode === 'tukar'
      ? data.aset.find((a) => a.id === isian.tujuanId) : null
    const pratinjau = tujuanTukar ? pratinjauTukar(aset, tujuanTukar, jumlahSatuan) : null
    if (form.mode === 'tukar' && (!tujuanTukar || !(pratinjau.jumlahTujuan > 0))) {
      setGalat(tr('investasi_tukar_tanpa_tujuan')); return
    }
    // Guard harga lompat >10x: konfirmasi sekali lagi sebelum simpan.
    if (form.mode === 'harga' && aset && !asetRupiah(aset) && hargaEfektif(aset) > 0
      && (hargaPerSatuan > hargaEfektif(aset) * 10 || hargaPerSatuan < hargaEfektif(aset) / 10)
      && !isian.konfirmasiHarga) {
      setIsian({ ...isian, konfirmasiHarga: true })
      setGalat(tr('investasi_harga_lompat', {
        lama: formatRupiah(hargaEfektif(aset)), baru: formatRupiah(hargaPerSatuan),
      }))
      return
    }
    try {
      setMenyimpan(true)
      if (!demo) {
        if (form.mode === 'edit-transaksi') {
          await facadeSupabase.editInvestasiTransaksi(uid, {
            investasiId: form.transaksiId,
            jumlah: jumlahSatuan, harga: hargaPerSatuan, fee,
            akunId: isian.rekeningId, tanggal,
            jumlahTujuan: Number(String(isian.jumlahTujuan).replace(',', '.')) || undefined,
            hargaTujuan: Number(isian.hargaTujuan) || undefined,
          })
        } else if (form.mode === 'edit-aset') {
          await facadeSupabase.editInvestasiAset(uid, {
            asetId: aset.id, nama: isian.nama.trim(),
            jenis: isian.jenis, satuan: isian.satuan,
          })
        } else if (form.mode === 'harga') {
          await facadeSupabase.perbaruiHargaInvestasi(uid, { asetId: aset.id, harga: hargaPerSatuan })
        } else if (form.mode === 'jual') {
          await facadeSupabase.jualInvestasi(uid, {
            asetId: aset.id, jumlah: jumlahSatuan, harga: hargaPerSatuan, fee,
            akunId: isian.rekeningId, tanggal, jam,
          })
        } else if (form.mode === 'tukar') {
          await facadeSupabase.tukarInvestasi(uid, {
            asetId: aset.id,
            asetTujuanId: tujuanTukar.id,
            namaTujuan: tujuanTukar.nama,
            jenisTujuan: tujuanTukar.jenis, satuanTujuan: tujuanTukar.satuan,
            jumlah: jumlahSatuan, harga: pratinjau.hargaAsal,
            jumlahTujuan: pratinjau.jumlahTujuan,
            hargaTujuan: pratinjau.hargaTujuan, fee: 0, akunId: isian.rekeningId,
            tanggal, jam,
          })
        } else {
          await facadeSupabase.beliInvestasi(uid, {
            asetId: form.mode === 'beli-baru' ? null : aset.id,
            nama: form.mode === 'beli-baru'
              ? (isian.nama.trim() || tr(`investasi_jenis_${isian.jenis}`)) : aset.nama,
            jenis: form.mode === 'beli-baru' ? isian.jenis : aset.jenis,
            satuan: form.mode === 'beli-baru' ? isian.satuan : aset.satuan,
            jumlah: jumlahSatuan, harga: hargaPerSatuan, fee, akunId: isian.rekeningId,
            tanggal, jam,
          })
        }
      } else if (form.mode === 'edit-transaksi') {
        const hasil = koreksiInvestasi({
          asetList: data.aset, transaksiList: data.transaksi,
          targetId: form.transaksiId, aksi: 'edit',
          perubahan: {
            jumlahSatuan, hargaPerSatuan, fee, akunId: isian.rekeningId, tanggal,
            jumlahTujuan: Number(String(isian.jumlahTujuan).replace(',', '.')) || undefined,
            hargaTujuan: Number(isian.hargaTujuan) || undefined,
          },
        })
        const berubah = new Map(hasil.transaksiBerubah.map((t) => [t.id, t]))
        simpanDemo({
          aset: data.aset.map((a) =>
            hasil.asetTerdampak.find((x) => x.id === a.id) || a),
          transaksi: data.transaksi.map((t) => {
            const baru = berubah.get(t.id)
            return baru ? { ...t, ...baru, rekeningNama: t.id === form.transaksiId ? rekeningNama : t.rekeningNama } : t
          }).sort(urutInvestasiTransaksi),
        })
      } else if (form.mode === 'edit-aset') {
        const hasil = koreksiAsetInvestasi({
          asetList: data.aset, transaksiList: data.transaksi,
          asetId: aset.id, aksi: 'edit',
          perubahan: { nama: isian.nama.trim(), jenis: isian.jenis, satuan: isian.satuan },
        })
        simpanDemo({
          ...data,
          aset: data.aset.map((a) => (a.id === hasil.aset.id ? hasil.aset : a)),
        })
      } else if (form.mode === 'harga') {
        const baru = perbaruiHarga(aset, hargaPerSatuan)
        simpanDemo({ ...data, aset: data.aset.map((a) => (a.id === baru.id ? baru : a)) })
      } else if (form.mode === 'jual') {
        const hasil = jualInvestasi(aset, { jumlahSatuan, hargaPerSatuan, fee, rekeningId: isian.rekeningId, tanggal })
        simpanDemo({
          aset: data.aset.map((a) => (a.id === hasil.aset.id ? hasil.aset : a)),
          transaksi: [...data.transaksi, { id: `inv-${Date.now()}`, asetId: aset.id, akunId: isian.rekeningId, jam, createdAt: new Date().toISOString(), rekeningNama, ...hasil.transaksi }],
        })
      } else if (form.mode === 'tukar') {
        const tujuanLama = tujuanTukar
        const tujuanAwal = tujuanTukar
        const hasil = tukarInvestasi(aset, tujuanAwal, {
          jumlahSatuan, hargaPerSatuan: pratinjau.hargaAsal,
          jumlahTujuan: pratinjau.jumlahTujuan,
          hargaTujuan: pratinjau.hargaTujuan, fee: 0, rekeningId: isian.rekeningId, tanggal,
        })
        simpanDemo({
          aset: [
            ...data.aset.map((a) => (a.id === aset.id ? hasil.aset
              : a.id === tujuanAwal.id ? hasil.asetTujuan : a)),
            ...(tujuanLama ? [] : [hasil.asetTujuan]),
          ],
          transaksi: [...data.transaksi, {
            id: `inv-${Date.now()}`, asetId: aset.id, asetTujuanId: tujuanAwal.id,
            akunId: isian.rekeningId, jam, createdAt: new Date().toISOString(),
            rekeningNama, ...hasil.transaksi,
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
          transaksi: [...data.transaksi, { id: `inv-${Date.now()}`, asetId: hasil.aset.id, akunId: isian.rekeningId, jam, createdAt: new Date().toISOString(), rekeningNama, ...hasil.transaksi }],
        })
        setDetailId(hasil.aset.id)
      }
      setForm(null)
    } catch (err) {
      setGalat(pesanGalat(err))
    } finally {
      setMenyimpan(false)
    }
  }

  const jalankanHapus = async () => {
    if (!konfirmasiHapus || menyimpan) return
    try {
      setMenyimpan(true)
      setGalat('')
      if (konfirmasiHapus.jenis === 'aset') {
        if (!demo) {
          await facadeSupabase.hapusInvestasiAset(uid, { asetId: konfirmasiHapus.aset.id })
        } else {
          koreksiAsetInvestasi({
            asetList: data.aset, transaksiList: data.transaksi,
            asetId: konfirmasiHapus.aset.id, aksi: 'hapus',
          })
          simpanDemo({
            ...data,
            aset: data.aset.filter((a) => a.id !== konfirmasiHapus.aset.id),
          })
        }
        setDetailId(null)
      } else if (!demo) {
        await facadeSupabase.hapusInvestasiTransaksi(uid, {
          investasiId: konfirmasiHapus.transaksi.id,
        })
      } else {
        const hasil = koreksiInvestasi({
          asetList: data.aset, transaksiList: data.transaksi,
          targetId: konfirmasiHapus.transaksi.id, aksi: 'hapus',
        })
        const berubah = new Map(hasil.transaksiBerubah.map((t) => [t.id, t]))
        simpanDemo({
          aset: data.aset.map((a) =>
            hasil.asetTerdampak.find((x) => x.id === a.id) || a),
          transaksi: data.transaksi
            .filter((t) => t.id !== konfirmasiHapus.transaksi.id)
            .map((t) => (berubah.has(t.id) ? { ...t, ...berubah.get(t.id) } : t))
            .sort(urutInvestasiTransaksi),
        })
      }
      setKonfirmasiHapus(null)
      setForm(null)
    } catch (err) {
      setGalat(pesanGalat(err))
      setKonfirmasiHapus(null)
    } finally {
      setMenyimpan(false)
    }
  }

  const labelSatuan = (s) => tr(`investasi_satuan_${s}`)
  const inputCls = 'clay-input field-lg w-full rounded-2xl px-3 text-sm font-semibold'
  const labelCls = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500'

  const renderForm = (aset) => {
    if (!form || (aset ? form.asetId !== aset.id : form.mode !== 'beli-baru')) return null
    const transaksiEdit = form.mode === 'edit-transaksi'
      ? data.transaksi.find((t) => t.id === form.transaksiId) : null
    const asetAsal = transaksiEdit
      ? data.aset.find((a) => a.id === transaksiEdit.asetId) : aset
    const satuan = asetAsal?.satuan || isian.satuan
    const satuanTujuanEdit = transaksiEdit?.asetTujuanId
      ? data.aset.find((a) => a.id === transaksiEdit.asetTujuanId)?.satuan : null
    const nilai = Math.round((Number(String(isian.jumlah).replace(',', '.')) || 0) * (Number(isian.harga) || 0))
    const judulForm = form.mode === 'edit-transaksi' ? tr('investasi_edit_transaksi')
      : form.mode === 'edit-aset' ? tr('investasi_edit_aset')
        : form.mode === 'jual' ? `${tr('investasi_jual')} ${aset?.nama || ''}`.trim()
          : form.mode === 'tukar' ? `${tr('investasi_tukar')} ${aset?.nama || ''}`.trim()
            : form.mode === 'harga' ? tr('investasi_perbarui_harga')
              : form.mode === 'beli' ? `${tr('investasi_beli_lagi')} ${aset?.nama || ''}`.trim()
                : tr('investasi_tambah')
    // Portal ke body (pola ClaySelect existing): backdrop fixed tidak
    // kepotong transform induk panel.
    return createPortal(
      <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
        onClick={() => setForm(null)}>
      <form onSubmit={simpan} onClick={(e) => e.stopPropagation()}
        className="neu-card flex max-h-[92dvh] w-full max-w-sm flex-col overflow-hidden rounded-3xl border border-white/50 bg-[#E9EEF2] shadow-2xl"
        data-form-investasi={form.mode}>
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 pb-2 pt-4">
          <h4 className="text-base font-extrabold tracking-tight text-slate-800">{judulForm}</h4>
          <button type="button" aria-label={tr('batal')} onClick={() => setForm(null)}
            className="neu-btn flex h-8 w-8 items-center justify-center rounded-full bg-[#E9EEF2] text-slate-600 transition-all hover:text-slate-900 active:scale-95">
            <span className="material-symbols-outlined icon-md" aria-hidden="true">close</span>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4">
        {(form.mode === 'beli-baru' || form.mode === 'edit-aset') && (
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
        {form.mode !== 'harga' && form.mode !== 'edit-aset' && form.mode !== 'tukar' && (
          <>
            <label className={labelCls}>{tr(form.mode === 'tukar' ? 'investasi_jumlah_pindah' : 'investasi_jumlah_satuan', { satuan: labelSatuan(satuan) })}</label>
            <input value={isian.jumlah} inputMode="decimal" placeholder="0,02"
              onChange={(e) => setIsian({ ...isian, jumlah: e.target.value })} className={`${inputCls} mb-3`} />
          </>
        )}
        {form.mode !== 'edit-aset' && form.mode !== 'tukar' && (
          <>
            <label className={labelCls}>
              {tr(form.mode === 'harga' ? 'investasi_harga_sekarang' : 'investasi_harga_per_satuan', { satuan: labelSatuan(satuan) })}
            </label>
            <input value={isian.harga} inputMode="numeric" placeholder="1000000"
              onChange={(e) => setIsian({ ...isian, harga: e.target.value.replace(/[^\d]/g, '') })} className={`${inputCls} mb-3`} />
          </>
        )}
        {form.mode === 'edit-transaksi' && transaksiEdit?.tipe === 'tukar' && (
          <>
            <label className={labelCls}>{tr('investasi_tukar_ke')}</label>
            <p className="neu-inset mb-1 rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-slate-700">
              {namaAset(transaksiEdit.asetTujuanId)}
            </p>
            <p className="mb-3 text-[11px] leading-snug text-slate-500">{tr('investasi_tujuan_terkunci')}</p>
            <label className={labelCls}>{tr('investasi_jumlah_tujuan', { satuan: labelSatuan(satuanTujuanEdit || isian.satuanTujuan) })}</label>
            <input value={isian.jumlahTujuan} inputMode="decimal" placeholder="300"
              onChange={(e) => setIsian({ ...isian, jumlahTujuan: e.target.value })} className={`${inputCls} mb-3`} />
            <label className={labelCls}>{tr('investasi_harga_tujuan', { satuan: labelSatuan(satuanTujuanEdit || isian.satuanTujuan) })}</label>
            <input value={isian.hargaTujuan} inputMode="numeric" placeholder="1000"
              onChange={(e) => setIsian({ ...isian, hargaTujuan: e.target.value.replace(/[^\d]/g, '') })} className={`${inputCls} mb-3`} />
          </>
        )}
        {form.mode === 'tukar' && (() => {
          const tujuan = data.aset.find((a) => a.id === isian.tujuanId)
          const jumlahPindah = Number(String(isian.jumlah).replace(',', '.')) || 0
          const pratinjau = tujuan ? pratinjauTukar(aset, tujuan, jumlahPindah) : null
          return (
          <>
            <label className={labelCls}>{tr('investasi_dari_aset')}</label>
            <p className="neu-inset mb-3 rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-slate-700">
              {aset?.nama} · {tr('investasi_dimiliki', { jumlah: fmtJumlah(aset?.jumlah || 0), satuan: labelSatuan(satuan) })}
            </p>
            <label className={labelCls}>{tr('investasi_tukar_ke')}</label>
            <ClaySelect value={isian.tujuanId} onChange={(v) => setIsian({ ...isian, tujuanId: v })}
              options={data.aset.filter((a) => !a.deleted && a.id !== aset?.id)
                .map((a) => ({ value: a.id, label: a.nama }))} className="mb-3" />
            <label className={labelCls}>{tr('investasi_jumlah_pindah', { satuan: labelSatuan(satuan) })}</label>
            <input value={isian.jumlah} inputMode="decimal" placeholder="57000"
              onChange={(e) => setIsian({ ...isian, jumlah: e.target.value })} className={`${inputCls} mb-3`} />
            {pratinjau && jumlahPindah > 0 && (
              <p className="neu-inset mb-3 rounded-2xl bg-[#E9EEF2] px-3.5 py-2.5 text-sm font-bold text-slate-700" data-pratinjau-tukar>
                {tr('investasi_terima_pratinjau', {
                  jumlah: fmtJumlah(pratinjau.jumlahTujuan),
                  satuan: labelSatuan(tujuan.satuan), nama: tujuan.nama,
                  harga: formatRupiah(pratinjau.hargaTujuan),
                  nilai: formatRupiah(pratinjau.nilai),
                })}
              </p>
            )}
            <label className={labelCls}>{tr('investasi_tanggal')}</label>
            <div className="mb-3">
              <ClayDateInput id="investasi-tanggal-tukar" value={isian.tanggal || ''}
                onChange={(v) => setIsian({ ...isian, tanggal: v })} maksHariIni />
            </div>
          </>
          )
        })()}
        {form.mode !== 'harga' && form.mode !== 'edit-aset' && form.mode !== 'tukar' && (
          <>
            <label className={labelCls}>{tr('investasi_fee')}</label>
            <input value={isian.fee} inputMode="numeric"
              onChange={(e) => setIsian({ ...isian, fee: e.target.value.replace(/[^\d]/g, '') })} className={`${inputCls} mb-3`} />
            <label className={labelCls}>{tr(form.mode === 'jual' || transaksiEdit?.tipe === 'jual' ? 'investasi_ke_rekening' : 'investasi_dari_rekening')}</label>
            <ClaySelect value={isian.rekeningId} onChange={(v) => setIsian({ ...isian, rekeningId: v })}
              options={akunOpsi} className="mb-3" />
            <label className={labelCls}>{tr('investasi_tanggal')}</label>
            <div className="mb-3">
              <ClayDateInput id="investasi-tanggal" value={isian.tanggal || ''}
                onChange={(v) => setIsian({ ...isian, tanggal: v })} maksHariIni />
            </div>
            {nilai > 0 && (
              <p className="neu-inset mb-3.5 flex items-center justify-between rounded-xl bg-[#E9EEF2] px-3.5 py-2 text-xs font-semibold text-slate-600">
                <span>{formatRupiah(nilai)}</span>
                {Number(isian.fee) > 0 && <span>+ {tr('investasi_fee_label', { nominal: formatRupiah(Number(isian.fee)) })}</span>}
              </p>
            )}
          </>
        )}
        {galat && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{galat}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2 px-5 pb-5 pt-3">
          <button type="submit" disabled={menyimpan} className="inv-cta btn-lg flex-1 rounded-2xl text-sm font-extrabold shadow-md transition-all active:scale-95 disabled:opacity-60">
            {tr(form.mode === 'edit-transaksi' ? 'investasi_simpan_edit' : form.mode === 'edit-aset' ? 'investasi_simpan_aset' : form.mode === 'jual' ? 'investasi_simpan_jual' : form.mode === 'tukar' ? 'investasi_simpan_tukar' : form.mode === 'harga' ? 'investasi_simpan_harga' : 'investasi_simpan_beli')}
          </button>
          <button type="button" onClick={() => setForm(null)}
            className="clay-chip clay-key-neutral inline-flex min-h-11 items-center rounded-full px-3.5 text-[11px] font-semibold text-slate-600">
            {tr('batal')}
          </button>
        </div>
      </form>
      </div>, document.body,
    )
  }

  return (
    <section aria-label={tr('investasi_judul')} data-investasi-total={ringkas.totalNilai}
      className="inv-panel neu-card mt-2 rounded-2xl bg-[#E9EEF2] p-3 md:p-4">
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
              className="neu-btn flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E9EEF2] text-slate-500">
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
                <div className="mt-3 pt-1">
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="font-medium text-slate-500">{tr('investasi_harga_sekarang', { satuan: labelSatuan(aset.satuan) })}</dt>
                      <dd className="font-mono font-extrabold text-slate-800 tabular-nums">{formatRupiah(hargaEfektif(aset))}</dd>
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
                          <li key={t.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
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
                            <span className="ml-auto flex shrink-0 gap-1">
                              <button type="button" data-edit-investasi={t.id}
                                aria-label={tr('investasi_edit_aria', { label: `${t.tanggal} ${t.tipe}` })}
                                title={tr('investasi_edit_transaksi')}
                                onClick={() => bukaEditTransaksi(aset, t)}
                                className="neu-btn flex h-7 w-7 items-center justify-center rounded-full bg-[#E9EEF2] text-slate-600">
                                <span className="material-symbols-outlined icon-sm" aria-hidden="true">edit</span>
                              </button>
                              <button type="button" data-hapus-investasi={t.id}
                                aria-label={tr('investasi_hapus_aria', { label: `${t.tanggal} ${t.tipe}` })}
                                title={tr('investasi_hapus_transaksi')}
                                onClick={() => { setGalat(''); setKonfirmasiHapus({ jenis: 'transaksi', aset, transaksi: t }) }}
                                className="neu-btn flex h-7 w-7 items-center justify-center rounded-full bg-[#E9EEF2] text-danger">
                                <span className="material-symbols-outlined icon-sm" aria-hidden="true">delete</span>
                              </button>
                            </span>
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
                    {!asetRupiah(aset) && (
                    <button type="button" onClick={() => bukaForm('harga', aset)}
                      className="clay-chip clay-key-neutral rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700">
                      {tr('investasi_perbarui_harga')}
                    </button>
                    )}
                    <button type="button" data-edit-aset-investasi={aset.id}
                      onClick={() => bukaEditAset(aset)}
                      className="clay-chip clay-key-neutral rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700">
                      {tr('investasi_edit_aset')}
                    </button>
                    {riwayat.length === 0 && (
                      <button type="button" data-hapus-aset-investasi={aset.id}
                        onClick={() => { setGalat(''); setKonfirmasiHapus({ jenis: 'aset', aset }) }}
                        className="clay-chip clay-key-neutral rounded-full px-3 py-1.5 text-xs font-extrabold text-danger">
                        {tr('investasi_hapus_aset')}
                      </button>
                    )}
                  </div>
                  {renderForm(aset)}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <button type="button" onClick={() => bukaForm('beli-baru', null)}
        className="inv-cta btn-lg mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-2xl text-sm font-extrabold shadow-md transition-all active:scale-95">
        <span className="material-symbols-outlined icon-sm" aria-hidden="true">add_circle</span>
        {tr('investasi_tambah')}
      </button>
      {renderForm(null)}
      {demo && <p className="mt-2 truncate text-[11px] italic text-slate-500">{tr('investasi_prototipe')}</p>}
      {galat && !form && <p role="alert" className="mt-2 text-xs font-bold text-expenseText">{galat}</p>}
      {konfirmasiHapus && createPortal(
        <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setKonfirmasiHapus(null)}>
          <div role="dialog" aria-modal="true"
            aria-label={tr(konfirmasiHapus.jenis === 'aset'
              ? 'investasi_konfirmasi_hapus_aset_judul' : 'investasi_konfirmasi_hapus_judul')}
            onClick={(e) => e.stopPropagation()}
            className="neu-card w-full max-w-sm rounded-3xl border border-white/50 bg-[#E9EEF2] p-6 shadow-2xl">
            <h4 className="text-base font-extrabold tracking-tight text-slate-800">
              {tr(konfirmasiHapus.jenis === 'aset'
                ? 'investasi_konfirmasi_hapus_aset_judul' : 'investasi_konfirmasi_hapus_judul')}
            </h4>
            {konfirmasiHapus.jenis === 'aset' ? (
              <p className="mt-2 text-xs leading-snug text-slate-600">
                {konfirmasiHapus.aset.nama} · {tr('investasi_hapus_aset_isi')}
              </p>
            ) : (
              <>
                <p className="mt-2 text-xs leading-snug text-slate-600">
                  {konfirmasiHapus.transaksi.tanggal} · {konfirmasiHapus.aset.nama} ·{' '}
                  {formatRupiah(konfirmasiHapus.transaksi.nilaiTransaksi)}
                </p>
                <p className="mt-1 text-xs font-semibold leading-snug text-slate-700">
                  {tr('investasi_hapus_dampak_saldo', {
                    nominal: tandaRp(-tunaiDeltaInvestasi(konfirmasiHapus.transaksi)),
                  })}
                </p>
                <p className="mt-1 text-xs leading-snug text-slate-600">
                  {tr('investasi_hapus_dampak_riwayat')}
                </p>
              </>
            )}
            <div className="mt-4 flex items-center gap-2">
              <button type="button" disabled={menyimpan} onClick={jalankanHapus}
                className="neu-btn-danger solid-danger btn-lg flex-1 rounded-2xl text-sm font-extrabold text-white shadow-md transition-all active:scale-95 disabled:opacity-60">
                {tr('hapus')}
              </button>
              <button type="button" onClick={() => setKonfirmasiHapus(null)}
                className="clay-chip clay-key-neutral inline-flex min-h-11 items-center rounded-full px-3.5 text-[11px] font-semibold text-slate-600">
                {tr('batal')}
              </button>
            </div>
          </div>
        </div>, document.body,
      )}
    </section>
  )
}
