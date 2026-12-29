import { useEffect, useRef, useState } from 'react'
import { useDialogAkses } from '../../lib/aksesDialog.js'
import { formatInputTampil, formatRupiah, isoHariIni, jamSekarang, jamValid, konversiKeBasis, konversiUntukTampil, parseInputTampil, rasioKursTampil, sanitizeKetikNominal, simbolUang } from '../../lib/format.js'
import { bayarUtang, buatTransaksiId, simpanUtang } from '../../lib/db.js'
import { bacaBasisMataUang, buatSnapshotKurs } from '../../lib/kurs.js'
import { ClayDateInput, ClaySelect } from '../../components/clay-ui.jsx'
import ClayTimeInput from '../../components/ClayTimeInput.jsx'
import InfoLensaKurs from '../../components/InfoLensaKurs.jsx'
import { pesanErrorSimpan } from '../../lib/pesanError.js'
import { portalBody } from '../../lib/portal.js'
import { useBahasa } from '../../lib/i18n.js'
import { opsiAkunSaldo } from '../../lib/saldoAkun.js'
import PreviewSaldo from '../../components/PreviewSaldo.jsx'
import { EditorRincian } from './RincianUtang.jsx'
import { normalisasiRincian, rencanaRantai } from './rincian.js'

function isoTambahHari(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ===== FORM TAMBAH/EDIT UTANG =====
export function FormUtangModal({ open, onClose, uid, edit, mode = 'utang', akunList = [], utangList = [] }) {
  const { t: tr } = useBahasa()
  const [namaPihak, setNamaPihak] = useState('')
  const [arah, setArah] = useState('utang')
  const [tipe, setTipe] = useState('Utang')
  const [total, setTotal] = useState('')
  const [cicilan, setCicilan] = useState('')
  const [tgl, setTgl] = useState('')
  const [tglDiberikan, setTglDiberikan] = useState(isoHariIni())
  const [akunId, setAkunId] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [rincian, setRincian] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submittedRef = useRef(false)
  // Fase 6: Escape menutup, Tab terjebak di dalam dialog (lib/aksesDialog.js).
  const refDialog = useRef(null)
  useDialogAkses(refDialog, open, onClose)

  useEffect(() => {
    if (open) submittedRef.current = false
  }, [open, edit?.id, mode])

  // Reset isi form mengikuti kunci pembuka (id edit + mode).
  // kunciLama DIINISIASI null, BUKAN kunci: UtangView memakai `key`, jadi
  // instance modal selalu BARU tiap dibuka — dengan useState(kunci) kunci
  // selalu sama saat mount, reset tak pernah jalan, dan form edit terbuka
  // kosong. Dengan null, reset jalan tepat di render pertama (isi terisi
  // sebelum paint, tanpa kedip) sekaligus tetap menangani pergantian target
  // bila suatu saat `key` dilepas.
  const kunci = open ? `buka|${edit?.id ?? ''}|${mode}` : 'tutup'
  const [kunciLama, setKunciLama] = useState(null)
  if (kunci !== kunciLama) {
    setKunciLama(kunci)
    setNamaPihak(edit?.namaPihak ?? '')
    setArah(edit?.arah ?? (mode === 'piutang' ? 'piutang' : 'utang'))
    setTipe(edit?.tipe ?? (mode === 'cicilan' ? 'Cicilan' : 'Utang'))
    setTotal(edit?.total ? formatInputTampil(edit.total) : '')
    setCicilan(edit?.cicilanPerBulan ? formatInputTampil(edit.cicilanPerBulan) : '')
    // Jatuh tempo non-cicilan opsional: default kosong, bukan +30 hari.
    // Cicilan tetap seperti semula (tanggal bulanan, default +30 hari).
    setTgl(edit?.tglJatuhTempo ?? (mode === 'cicilan' ? isoTambahHari(30) : ''))
    // Piutang lama tanpa tanggal diberikan: kosong jujur, tidak dikarang.
    setTglDiberikan(edit ? (edit.tglDiberikan ?? '') : isoHariIni())
    setAkunId(akunList[0]?.id ?? '')
    setDeskripsi(edit?.deskripsi ?? '')
    setRincian(normalisasiRincian(edit?.rincian))
    setError('')
  }

  if (!open) return null

  const nominalBasis = konversiKeBasis(parseInputTampil(total))
  const akunSumber = akunList.find((a) => a.id === akunId)

  async function submit(e) {
    e.preventDefault()
    if (submittedRef.current) return
    const n = konversiKeBasis(parseInputTampil(total))
    if (!namaPihak.trim()) return setError(tr('nama_pihak_wajib'))
    if (n <= 0) return setError(tr('total_harus_positif'))
    const piutangBaru = !edit && arah === 'piutang'
    if (arah === 'piutang' && tglDiberikan) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tglDiberikan)) return setError(tr('tanggal_tidak_valid'))
      if (tglDiberikan > isoHariIni()) return setError(tr('err_tanggal_diberikan_masa_depan'))
    }
    const akunSumber = akunList.find((a) => a.id === akunId)
    if (piutangBaru && !akunSumber) return setError(tr('pilih_rekening_sumber_dana'))
    if (piutangBaru && (Number(akunSumber.saldo) || 0) < n) {
      return setError(tr('saldo_tidak_mencukupi', { nama: akunSumber.nama }))
    }
    submittedRef.current = true

    // Snapshot sebelum modal ditutup
    const editSnap = edit
    const namaSnap = namaPihak.trim()
    const deskSnap = deskripsi.trim()
    const rincianSnap = normalisasiRincian(rincian)
    const tipeSnap = tipe
    const arahSnap = arah
    const cicilanSnap = konversiKeBasis(parseInputTampil(cicilan))
    const tglSnap = tgl || null
    const tglDiberikanSnap = arahSnap === 'piutang' ? (tglDiberikan || null) : null
    const sumberDanaSnap = piutangBaru ? akunSumber.id : undefined

    // OPTIMISTIC: tutup modal sekarang, commit Firestore di background.
    setError('')
    setSaving(false)
    onClose()

    ;(async () => {
      try {
        const idTersimpan = await simpanUtang(uid, {
          id: editSnap?.id,
          namaPihak: namaSnap,
          deskripsi: deskSnap,
          rincian: rincianSnap,
          total: n,
          tipe: tipeSnap,
          arah: arahSnap,
          cicilanPerBulan: cicilanSnap,
          tglJatuhTempo: tglSnap,
          tglDiberikan: tglDiberikanSnap,
          sumberDanaId: sumberDanaSnap,
          sisaLama: editSnap?.sisa,
          totalLama: editSnap?.total,
        })
        // Rantai lanjutan Installment sampai full (Boss 28-29 Des 2026):
        // cek tagihan existing tiap bulan, total tidak dobel, anti-dobel,
        // simpan ulang menyembuhkan selisih duplikat lama.
        if (arahSnap === 'utang') {
          const rencana = rencanaRantai(
            { id: idTersimpan || editSnap?.id, namaPihak: namaSnap, arah: arahSnap, tipe: tipeSnap, tglJatuhTempo: tglSnap, rincian: rincianSnap },
            utangList,
          )
          for (const r of rencana) await simpanUtang(uid, r.utang)
        }
      } catch (e2) {
        console.warn('[utang-simpan] gagal:', e2?.message ?? e2)
        window.dispatchEvent(new CustomEvent('myduit:toast', { detail: { type: 'error', msg: pesanErrorSimpan(tr('menyimpan_utang'), e2) } }))
      }
    })()
  }

  return portalBody(
    <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <form ref={refDialog} role="dialog" aria-modal="true" aria-label={tr(edit ? (arah === 'piutang' ? 'edit_piutang' : 'edit_utang') : (arah === 'piutang' ? 'tambah_piutang' : 'tambah_utang'))} tabIndex={-1} onClick={(e) => e.stopPropagation()} onSubmit={submit} className="neu-card max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-3xl bg-[#E9EEF2] p-6 shadow-2xl border border-white/50">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-800">
            <span className={`material-symbols-outlined ${arah === 'piutang' ? 'text-primary' : 'text-danger'}`}>account_balance_wallet</span>
            {tr(edit ? (arah === 'piutang' ? 'edit_piutang' : 'edit_utang') : (arah === 'piutang' ? 'tambah_piutang' : 'tambah_utang'))}
          </h3>
          <button type="button" onClick={onClose} aria-label={tr('tutup_form_utang')} className="neu-btn flex h-8 w-8 items-center justify-center rounded-full bg-[#E9EEF2] text-slate-600 hover:text-slate-900 active:scale-95 transition-all">
            <span className="material-symbols-outlined icon-md">close</span>
          </button>
        </div>

        {/* Segmented Toggle Tipe Utang vs Cicilan */}
        <div className="mb-3.5">
          <div className="neu-inset flex items-center p-1 rounded-2xl bg-[#E9EEF2]">
            <button
              type="button"
              onClick={() => setTipe('Utang')}
              className={`flex flex-1 items-center justify-center gap-1.5 py-2 px-3 text-xs font-extrabold rounded-xl transition-all duration-200 touch-manipulation ${
                tipe === 'Utang'
                  ? `neu-btn bg-[#E9EEF2] shadow-sm ${arah === 'piutang' ? 'text-primary' : 'text-danger'}`
                  : 'text-slate-600 hover:text-slate-900 bg-transparent'
              }`}
            >
              <span className="material-symbols-outlined icon-sm">receipt_long</span>
              {tr(arah === 'piutang' ? 'piutang' : 'utang')}
            </button>
            <button
              type="button"
              onClick={() => { setTipe('Cicilan'); if (!tgl) setTgl(isoTambahHari(30)) }}
              className={`flex flex-1 items-center justify-center gap-1.5 py-2 px-3 text-xs font-extrabold rounded-xl transition-all duration-200 touch-manipulation ${
                tipe === 'Cicilan'
                  ? 'neu-btn bg-[#E9EEF2] text-info shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 bg-transparent'
              }`}
            >
              <span className="material-symbols-outlined icon-sm">calendar_month</span>
              {tr('cicilan')}
            </button>
          </div>
          <span className="sr-only font-medium text-slate-800">{tr(tipe === 'Cicilan' ? 'cicilan' : 'utang')}</span>
        </div>

        {/* Hero Nominal Total Display */}
        <div className="mb-3 flex flex-col gap-1">
          <label className="block text-[11px] font-bold tracking-wide uppercase text-slate-500">
            {tr('total_tipe', { tipe: arah === 'piutang' ? tr(tipe === 'Cicilan' ? 'cicilan_piutang' : 'piutang') : tr(tipe === 'Cicilan' ? 'cicilan' : 'utang'), symbol: simbolUang() })}
          </label>
          <div className="relative flex items-center">
            <span className={`pointer-events-none absolute left-3.5 text-base font-extrabold font-mono ${arah === 'piutang' ? 'text-primary' : 'text-danger'}`}>
              {simbolUang()}
            </span>
            <input
              value={total}
              onChange={(e) => setTotal(sanitizeKetikNominal(e.target.value))}
              inputMode="decimal"
              placeholder="0"
              required
              className={`clay-input field-lg w-full rounded-2xl pl-11 pr-4 text-xl font-black font-mono tracking-tight ${arah === 'piutang' ? 'tx-nominal-income !text-primary' : 'tx-nominal-expense !text-danger'}`}
            />
          </div>
          <InfoLensaKurs nilaiBasis={konversiKeBasis(parseInputTampil(total))} className="mt-1" />
        </div>

        <div className="mb-3">
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('nama_pihak')}</label>
          <input
            value={namaPihak}
            maxLength={150}
            onChange={(e) => setNamaPihak(e.target.value)}
            placeholder={tr('nama_pihak_contoh')}
            className="clay-input field-lg w-full rounded-2xl px-3 text-sm font-semibold"
          />
        </div>

        {!edit && arah === 'piutang' && (
          <div className="mb-3">
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('sumber_dana')}</label>
            <ClaySelect
              value={akunId}
              onChange={setAkunId}
              placeholder={tr('pilih_rekening')}
              options={opsiAkunSaldo(akunList, nominalBasis)}
            />
            <PreviewSaldo akun={akunSumber} nominal={nominalBasis} kata="beri piutang" />
          </div>
        )}

        {arah === 'piutang' && (
          <div className="mb-3">
            <label htmlFor="piutang-tanggal-diberikan" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('tanggal_diberikan')}</label>
            <ClayDateInput id="piutang-tanggal-diberikan" value={tglDiberikan} onChange={setTglDiberikan} maksHariIni />
          </div>
        )}

        {tipe === 'Cicilan' && (
          <div className="mb-3 flex flex-col gap-1">
            <label className="block text-[11px] font-bold tracking-wide uppercase text-slate-500">
              {tr('cicilan_per_bulan', { symbol: simbolUang() })}
            </label>
            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-3.5 text-base font-extrabold font-mono text-info">
                {simbolUang()}
              </span>
              <input
                value={cicilan}
                onChange={(e) => setCicilan(sanitizeKetikNominal(e.target.value))}
                inputMode="decimal"
                placeholder="0"
                className="clay-input field-lg w-full rounded-2xl pl-11 pr-4 text-base font-black font-mono tracking-tight !text-info"
              />
            </div>
          </div>
        )}

        <div className="mb-0.5 flex items-center justify-between gap-2">
          <label htmlFor="utang-jatuh-tempo" className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {tipe === 'Cicilan' ? tr('tanggal_jatuh_tempo_bulanan') : `${tr('jatuh_tempo')} (${tr('opsional')})`}
          </label>
          {tipe !== 'Cicilan' && tgl && (
            <button type="button" onClick={() => setTgl('')} className="shrink-0 text-[11px] font-bold text-primary active:scale-95 transition-all">
              {tr('tanpa_jatuh_tempo')}
            </button>
          )}
        </div>
        <div className="mb-3">
          <ClayDateInput id="utang-jatuh-tempo" value={tgl} onChange={setTgl} placeholder={tipe === 'Cicilan' ? undefined : tr('tanpa_jatuh_tempo')} />
        </div>

        <label className="mb-0.5 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('catatan')}</label>
        <input
          value={deskripsi}
          maxLength={500}
          onChange={(e) => setDeskripsi(e.target.value)}
          placeholder={tr('opsional')}
          className="clay-field mb-4 w-full rounded-xl px-3 py-2.5 text-sm font-semibold placeholder:font-normal placeholder:text-slate-500"
        />

        <EditorRincian rincian={rincian} setRincian={setRincian} totalUtang={nominalBasis} />

        {error && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{error}</p>}
        <button type="submit" disabled={saving} className={`${arah === 'piutang' ? 'neu-btn-primary solid-primary' : 'neu-btn-danger solid-danger'} btn-lg w-full rounded-2xl text-white font-extrabold text-sm active:scale-95 transition-all shadow-md disabled:opacity-60`}>
          {tr(saving ? 'menyimpan' : 'simpan')}
        </button>
      </form>
    </div>,
  )
}

// ===== MODAL BAYAR / LUNASIN =====
export function BayarUtangModal({ open, onClose, uid, utang, akunList, lunasin }) {
  const { t: tr } = useBahasa()
  const [jumlah, setJumlah] = useState('')
  const [potonganPenuh, setPotonganPenuh] = useState(false)
  const [tanggal, setTanggal] = useState(isoHariIni())
  const [jam, setJam] = useState(jamSekarang())
  const [akunId, setAkunId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submittedRef = useRef(false)
  // Fase 6: Escape menutup, Tab terjebak di dalam dialog (lib/aksesDialog.js).
  const refDialogBayar = useRef(null)
  useDialogAkses(refDialogBayar, open, onClose)
  // R01 (re-review 25 Nov 2026): ID dokumen dibuat sekali per sesi form dan
  // dipakai ulang bila submit diulang — retry memakai ID yang sama sehingga
  // bayarUtang mengenalinya sebagai retry (dokumen sudah ada = no-op).
  const docIdRef = useRef(null)

  useEffect(() => {
    if (open) {
      submittedRef.current = false
      docIdRef.current = null
    }
  }, [open, utang?.id, lunasin])

  // Sama seperti FormUtangModal: kunciLama mulai dari null supaya reset
  // berjalan saat mount (pemanggil memakai `key`, instance baru tiap buka).
  const kunci = open ? `bayar|${utang?.id ?? ''}|${lunasin ? 'l' : ''}` : 'tutup'
  const [kunciLama, setKunciLama] = useState(null)
  if (kunci !== kunciLama) {
    setKunciLama(kunci)
    const defaultNominal = utang ? (lunasin ? utang.sisa : utang.cicilanPerBulan || utang.sisa) : 0
    setJumlah(defaultNominal ? formatInputTampil(defaultNominal) : '')
    setPotonganPenuh(false)
    setTanggal(isoHariIni())
    setJam(jamSekarang())
    setAkunId(akunList[0]?.id ?? '')
    setError('')
  }

  if (!open || !utang) return null

  const piutang = utang.arah === 'piutang'
  const sisaAsli = Number(utang.sisa) || 0
  const nTampil = parseInputTampil(jumlah)
  const nRawBasis = konversiKeBasis(nTampil)
  const tepatSisa =
    rasioKursTampil() !== 1 &&
    nTampil > 0 &&
    (sanitizeKetikNominal(jumlah) === formatInputTampil(sisaAsli) ||
      (nRawBasis > sisaAsli && nTampil <= konversiUntukTampil(sisaAsli) + 0.005))
  const n = tepatSisa ? sisaAsli : nRawBasis
  const tagihan = lunasin ? sisaAsli : (utang.cicilanPerBulan || sisaAsli)
  const kredit = potonganPenuh && n > 0 && n < tagihan ? tagihan : n
  const sisaBaru = Math.max(0, sisaAsli - kredit)
  const akun = akunList.find((a) => a.id === akunId)

  async function submit(e) {
    e.preventDefault()
    if (submittedRef.current) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) return setError(tr('tanggal_tidak_valid'))
    if (!jamValid(jam)) return setError(tr('jam_tidak_valid'))
    if (n <= 0) return setError(tr('nominal_harus_positif'))
    if (!akun) return setError(tr(piutang ? 'pilih_rekening_tujuan' : 'pilih_rekening_sumber'))
    if (n > (utang.sisa || 0)) return setError(tr(piutang ? 'nominal_melebihi_sisa_piutang' : 'nominal_melebihi_sisa'))
    if (!piutang && (Number(akun.saldo) || 0) < n) {
      return setError(tr('saldo_tidak_mencukupi', { nama: akun.nama }))
    }
    submittedRef.current = true
    // Snapshot sebelum modal ditutup
    const utangSnap = utang
    const nSnap = n
    const kreditSnap = kredit
    const tanggalSnap = tanggal
    const jamSnap = jamValid(jam) || jamSekarang()
    const akunSnap = akun
    // ID sekali per sesi form (lihat docIdRef di atas) — retry pakai ID sama.
    const docId = (docIdRef.current ??= buatTransaksiId(uid))

    const optTx = {
      id: docId,
      jumlah: nSnap,
      jenis: piutang ? 'pemasukan' : 'pengeluaran',
      kategoriId: '',
      kategoriNama: piutang ? 'Piutang' : utangSnap.tipe === 'Cicilan' ? 'Cicilan' : 'Utang',
      akunId: akunSnap.id,
      akunNama: akunSnap.nama,
      tanggal: tanggalSnap,
      jam: jamSnap,
      catatan: piutang ? `Terima piutang ${utangSnap.namaPihak}` : `Bayar ${utangSnap.tipe === 'Cicilan' ? 'cicilan' : 'utang'} ${utangSnap.namaPihak}`,
      kursSnapshot: buatSnapshotKurs(bacaBasisMataUang() || 'IDR', tanggalSnap),
      deleted: false,
      createdAt: new Date().toISOString(),
    }

    // Sebarkan transaksi optimis seketika agar langsung tampil di riwayat transaksi
    window.dispatchEvent(new CustomEvent('myduit:transaksi-added', { detail: { item: optTx } }))

    // OPTIMISTIC: tutup modal sekarang, commit Firestore di background.
    setError('')
    setSaving(false)
    onClose()

    ;(async () => {
      try {
        await bayarUtang(uid, { id: docId, utang: utangSnap, jumlah: nSnap, kredit: kreditSnap, tanggal: tanggalSnap, jam: jamSnap, akun: akunSnap })
      } catch (e2) {
        console.warn('[utang-bayar] gagal:', e2?.message ?? e2)
        window.dispatchEvent(new CustomEvent('myduit:transaksi-deleted', { detail: { ids: [docId] } }))
        window.dispatchEvent(new CustomEvent('myduit:toast', { detail: { type: 'error', msg: pesanErrorSimpan(tr('menyimpan_pembayaran'), e2) } }))
      }
    })()
  }

  return portalBody(
    <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <form ref={refDialogBayar} role="dialog" aria-modal="true" aria-label={`${tr(lunasin ? (piutang ? 'terima_pelunasan' : utang.tipe === 'Cicilan' ? 'lunasi_cicilan' : 'lunasin') : piutang ? 'terima' : utang.tipe === 'Cicilan' ? 'bayar_cicilan' : 'bayar')} — ${utang.namaPihak}`} tabIndex={-1} onClick={(e) => e.stopPropagation()} onSubmit={submit} className="neu-card max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-3xl bg-[#E9EEF2] p-6 shadow-2xl border border-white/50">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-slate-800 tracking-tight">{tr(lunasin ? (piutang ? 'terima_pelunasan' : utang.tipe === 'Cicilan' ? 'lunasi_cicilan' : 'lunasin') : piutang ? 'terima' : utang.tipe === 'Cicilan' ? 'bayar_cicilan' : 'bayar')} — {utang.namaPihak}</h3>
          <button type="button" onClick={onClose} aria-label={tr('tutup_pembayaran')} className="neu-btn flex h-8 w-8 items-center justify-center rounded-full bg-[#E9EEF2] text-slate-600 hover:text-slate-900 active:scale-95 transition-all">
            <span className="material-symbols-outlined icon-md">close</span>
          </button>
        </div>

        <div className="neu-inset mb-3.5 flex items-center justify-between rounded-xl bg-[#E9EEF2] px-3.5 py-2 text-xs font-semibold text-slate-600">
          <span>{tr('sisa_saat_ini')}</span>
          <strong className="font-mono text-sm font-black text-slate-800 tabular-nums">{formatRupiah(utang.sisa || 0)}</strong>
        </div>

        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr(piutang ? 'nominal_diterima' : 'nominal_bayar')}</label>
        <div className="relative mb-3.5 flex items-center">
          <span className="pointer-events-none absolute left-3.5 font-mono text-base font-extrabold text-slate-500">
            {simbolUang()}
          </span>
          <input
            value={jumlah}
            onChange={(e) => setJumlah(sanitizeKetikNominal(e.target.value))}
            inputMode="decimal"
            placeholder="0"
            className="clay-input field-lg w-full rounded-2xl pl-11 pr-4 font-mono text-xl font-black text-slate-900 outline-none tabular-nums placeholder:text-slate-400"
          />
        </div>
        <InfoLensaKurs nilaiBasis={n} className="-mt-2 mb-3" />
        {n > 0 && n < tagihan && (
          <label className="mb-3.5 flex cursor-pointer items-start gap-2.5 rounded-xl bg-white/70 px-3 py-2.5 text-xs font-semibold leading-snug text-slate-700">
            <input type="checkbox" checked={potonganPenuh} onChange={(e) => setPotonganPenuh(e.target.checked)} className="mt-0.5" />
            <span>{tr('potongan_pelunasan', { potongan: formatRupiah(tagihan - n), sisa: formatRupiah(tagihan) })}</span>
          </label>
        )}

        <div className="mb-3.5 grid grid-cols-[1fr_96px] gap-2.5">
          <div className="min-w-0">
            <label htmlFor="bayar-tanggal" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('tanggal')}</label>
            <ClayDateInput id="bayar-tanggal" value={tanggal} onChange={setTanggal} />
          </div>
          <div>
            <label htmlFor="bayar-jam" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('jam')}</label>
            <ClayTimeInput id="bayar-jam" value={jam} onChange={setJam} />
          </div>
          <div className="col-span-2">
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr(piutang ? 'rekening_tujuan' : 'sumber_dana')}</label>
            <ClaySelect
              value={akunId}
              onChange={setAkunId}
              placeholder={tr('pilih_rekening')}
              options={piutang ? akunList.map((a) => ({ value: a.id, label: a.nama })) : opsiAkunSaldo(akunList, n)}
            />
            {!piutang && <PreviewSaldo akun={akun} nominal={n} />}
          </div>
        </div>

        {n > 0 && (
          <div className="neu-inset mb-4 flex items-center justify-between rounded-xl bg-[#E9EEF2] px-3.5 py-2 text-xs font-bold text-primary">
            <span>{piutang ? `${tr('sisa_setelah_terima')}: ${formatRupiah(sisaBaru)}` : tr('sisa_setelah_bayar', { nominal: formatRupiah(sisaBaru) })}</span>
            <span>{sisaBaru === 0 ? tr('lunas_badge') : ''}</span>
          </div>
        )}
        {error && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{error}</p>}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          {!lunasin && (
            <button
              type="button"
              onClick={() => setJumlah(formatInputTampil(utang.sisa || 0))}
              className="neu-btn btn-lg min-w-0 rounded-2xl bg-[#E9EEF2] px-2 text-center text-slate-700 font-extrabold text-xs leading-tight transition-all active:scale-95"
            >
              {tr(piutang ? 'terima_pelunasan' : utang.tipe === 'Cicilan' ? 'lunasi_cicilan' : 'lunasin')}
            </button>
          )}
          <button
            disabled={saving}
            className={`neu-btn-primary solid-primary btn-lg rounded-2xl text-white font-extrabold text-sm transition-all active:scale-95 shadow-md ${lunasin ? 'col-span-2' : ''}`}
          >
            {tr(saving ? 'menyimpan' : lunasin ? (piutang ? 'terima_pelunasan' : utang.tipe === 'Cicilan' ? 'lunasi_cicilan' : 'lunasin') : piutang ? 'terima' : utang.tipe === 'Cicilan' ? 'bayar_cicilan' : 'bayar')}
          </button>
        </div>
      </form>
    </div>,
  )
}
