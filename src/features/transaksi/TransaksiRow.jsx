import { memo, useState } from 'react'
import { formatNominal, konversiKeBasis, parseInputTampil, sanitizeKetikNominal, simbolUang, tanggalRelatifLabel } from '../../lib/format.js'
import { tambahAkun } from '../../lib/db.js'
import PenawaranMataUangAwal from '../../components/PenawaranMataUangAwal.jsx'
import { useBahasa } from '../../lib/i18n.js'


// Ikon SVG Investasi (font subset tak punya koin/panah tukar):
// beli/jual = koin emas (lingkaran + ring gerigi putus-putus khas
// tepi koin), tukar = panah ganda tembaga. Beda beli vs jual dibawa
// chip BELI/JUAL + judul, bukan ikon. Warna ikut currentColor ubin.
function IkonInv({ tipe }) {
  const d = tipe === 'tukar'
    ? <path d="M4 8h12M13 5l3 3-3 3M20 16H8M11 13l-3 3 3 3" />
    : <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="5.2" strokeDasharray="1.6 2.1" /><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" /></>
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
  )
}

// Form mini "buat rekening pertama" — modul rekening lengkap di Fase 3.
export function ChipAkunBaru({ uid }) {
  const { t: tr } = useBahasa()
  const [nama, setNama] = useState('')
  const [saldo, setSaldo] = useState('')
  const [selesai, setSelesai] = useState(false)

  function buat(e) {
    e.preventDefault()
    const namaBersih = nama.trim().slice(0, 120)
    if (!namaBersih) return
    const saldoAwal = konversiKeBasis(parseInputTampil(saldo))
    setSelesai(true)
    ;(async () => {
      try {
        await tambahAkun(uid, { nama: namaBersih, saldoAwal })
      } catch (err) {
        console.warn('[rekening-pertama] gagal:', err?.message ?? err)
        window.dispatchEvent(
          new CustomEvent('myduit:toast', {
            detail: { type: 'error', msg: tr('rekening_pertama_gagal') },
          }),
        )
      }
    })()
  }

  if (selesai) {
    return (
      <div className="clay-card p-6 text-center">
        <span className="material-symbols-outlined text-4xl text-incomeText">check_circle</span>
        <p className="mt-2 text-sm font-bold text-slate-700">{tr('rekening_dibuat')}</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PenawaranMataUangAwal uid={uid} />
      <div className="clay-card p-6">
      <h3 className="text-base font-extrabold text-slate-800">{tr('buat_rekening_pertama')}</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">
        {tr('rekening_pertama_desc')}
      </p>
      <form onSubmit={buat} className="mt-4 space-y-2">
        <input
          value={nama}
          maxLength={120}
          onChange={(e) => setNama(e.target.value)}
          placeholder={tr('nama_rekening')}
          className="clay-field w-full rounded-xl px-3 py-2.5 text-sm font-semibold"
        />
        <div className="clay-field flex items-center gap-2 rounded-xl px-3 py-2.5">
          <span className="text-sm font-bold text-slate-500">{simbolUang()}</span>
          <input
            value={saldo}
            onChange={(e) => setSaldo(sanitizeKetikNominal(e.target.value))}
            inputMode="decimal"
            placeholder={tr('saldo_awal_opsional')}
            className="w-full bg-transparent text-sm font-semibold outline-none placeholder:font-normal placeholder:text-slate-500"
          />
        </div>
        <button
          disabled={!nama.trim()}
          className="clay-btn-primary btn-lg w-full disabled:opacity-60"
        >
          {tr('buat_rekening')}
        </button>
      </form>
      </div>
    </div>
  )
}

// Satu kartu riwayat — markup & interaksi persis GAS renderRiwayatUI():
// klik = toggle tombol hapus, dblclick = edit; hue shadow ikut jenis
// (hijau Pemasukan / merah Pengeluaran / biru Pindah Saldo).
export const TransaksiRow = memo(function TransaksiRow({
  trans,
  bulkMode,
  selected,
  justAdded = false,
  currencySymbol,
  kursVer: _kursVer,
  onToggleSelect,
  deleteOpen,
  onToggleDelete,
  onEdit,
  onDelete,
  onSalin,
}) {
  const { t: tr } = useBahasa()
  const isPemasukan = trans.jenis === 'pemasukan'
  const isPindahSaldo = trans.jenis === 'pindah saldo'
  // Pembayaran dari menu Utang (utang biasa maupun cicilan) wajib tampil
  // sebagai transaksi berpenanda khusus, bukan pengeluaran biasa.
  // Penanda pembayaran utang murni dari tautan ID; data lama ditautkan
  // saat restore/backup dinormalisasi, bukan ditebak dari pola catatan.
  const isBayarUtang = Boolean(trans.pembayaranUtangId || trans.utangId)
  const labelUtang = tr(trans.jenis === 'pemasukan' ? 'piutang' : /^bayar cicilan/i.test(trans.catatan || '') ? 'cicilan' : 'utang')
  // Investasi (0043): label+ikon+bentuk khusus, bukan warna saja.
  // Pokok = modal pindah kantong (tanpa tanda +/- menyesatkan);
  // fee/hasil tetap arus bertanda hijau/merah.
  const invTipe = trans.investasiTipe || null
  const invPeran = trans.investasiPeran || null
  const isInvestasi = Boolean(trans.investasiTransaksiId && invTipe)
  const isTukar = isInvestasi && invTipe === 'tukar'
  const isPokokInv = isInvestasi && (invPeran === 'pokok' || invPeran === 'pokok_tujuan')
  // Chip kecil inline di subjudul (BELI/JUAL/TUKAR/FEE/UNTUNG/RUGI) —
  // label panjang lama bikin chip jatuh ke baris sendiri.
  const labelInvestasi = !isInvestasi ? null
    : invPeran === 'fee' ? tr('investasi_chip_fee')
      : invPeran === 'hasil' ? tr(isPemasukan ? 'investasi_chip_untung' : 'investasi_chip_rugi')
        : tr(`investasi_chip_${invTipe}`)
  // Judul pokok satu baris sependek baris biasa: "Beli Emas 0,8 gram",
  // "Jual Emas 0,2 gram", "Tukar Emas 0,3 gram → Reksadana" /
  // "Tukar Reksadana 300 unit". Murni tampilan dari catatan existing;
  // catatan utuh tetap di title. Fee/hasil catatannya sudah pendek.
  const judulInvestasi = (() => {
    if (!isPokokInv || !trans.catatan) return null
    const c = trans.catatan.replace(/\s*\(modal kembali\)\s*/i, '').replace(/\bgram\b/gi, 'g').trim()
    if (invTipe === 'tukar' && c.includes('→')) {
      const [asal, tujuan] = c.split('→').map((s) => s.trim())
      const [namaTujuan, jumlahTujuan] = tujuan.split(' · ')
      const isi = invPeran === 'pokok_tujuan'
        ? `${namaTujuan.split(' ')[0]}${jumlahTujuan ? ` ${jumlahTujuan}` : ''}`
        : `${asal.replace(' · ', ' ')} → ${namaTujuan.split(' ')[0]}`
      return tr('investasi_judul_tukar', { isi })
    }
    return tr(`investasi_judul_${invTipe}`, { isi: c.replace(' · ', ' ') })
  })()
  const sign = isPindahSaldo || isPokokInv ? '' : isPemasukan ? '+' : '-'
  const color = isPokokInv ? ''
    : isBayarUtang ? 'text-orange-600' : isPindahSaldo ? 'text-blue-600' : isPemasukan ? 'text-incomeText' : 'text-expenseText'
  const bg = isInvestasi ? ''
    : isBayarUtang ? 'bg-orange-100' : isPindahSaldo ? 'bg-blue-50' : isPemasukan ? 'bg-emerald-100' : 'bg-red-50'
  const icon = isInvestasi
    ? (invPeran === 'fee' ? 'receipt_long'
      : invPeran === 'hasil' ? (isPemasukan ? 'trending_up' : 'trending_down')
        : invTipe === 'tukar' ? 'swap_horiz' : invTipe === 'beli' ? 'monitoring' : 'insights')
    : isBayarUtang ? 'payments' : isPindahSaldo ? 'sync_alt' : isPemasukan ? 'trending_up' : 'trending_down'
  const clayKey = isInvestasi ? ''
    : isBayarUtang ? 'clay-key-orange' : isPindahSaldo ? 'clay-key-blue' : isPemasukan ? 'clay-key-primary' : 'clay-key-danger'
  // State "revealed" (klik kartu) — pendaran taktil clay per jenis tanpa garis border kasar
  const tintRevealed = isInvestasi
    ? 'tx-card-revealed'
    : isBayarUtang
    ? 'tx-card-revealed !bg-orange-50/80'
    : isPindahSaldo
    ? 'tx-card-revealed !bg-blue-50/70'
    : isPemasukan
      ? 'tx-card-revealed !bg-emerald-50/70'
      : 'tx-card-revealed !bg-red-50/70'
  const namaKategori = isPindahSaldo ? tr('pindah_saldo') : trans.kategoriNama
  const dipilih = typeof selected === 'boolean' ? selected : !!selected?.has(trans.id)
  const simbol = currencySymbol || simbolUang()

  function handleClick() {
    if (bulkMode) onToggleSelect?.(trans.id)
    else onToggleDelete?.(trans.id)
  }

  return (
    <div
      data-reveal=""
      onClick={handleClick}
      onDoubleClick={bulkMode || isInvestasi ? undefined : () => onEdit?.(trans)}
      className={`tx-card-item ${isBayarUtang ? 'tx-card-utang ' : ''}${isTukar ? 'tx-card-tukar ' : isInvestasi ? 'tx-card-investasi ' : ''}clay clay-card ${clayKey} relative p-3 sm:p-4 flex items-center justify-between gap-2.5 sm:gap-3 cursor-pointer select-none ${
        bulkMode ? `bulk-selectable ${dipilih ? 'bulk-selected' : ''}` : ''
      } ${!bulkMode && deleteOpen ? tintRevealed : ''} ${justAdded ? 'tx-card-just-added' : ''}`}
    >
      {bulkMode && (
        <span className="bulk-check w-6 h-6 rounded-full flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined icon-xs text-white">check</span>
        </span>
      )}
      <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
        <div className={`clay-icon-tile ${clayKey} ${isInvestasi ? `tx-icon-${invTipe}` : 'rounded-full'} w-9 h-9 sm:w-10 sm:h-10 ${bg} flex items-center justify-center shrink-0`}>
          {isPokokInv
            ? <IkonInv tipe={invTipe} />
            : <span className={`material-symbols-outlined ${color} icon-lg`}>{icon}</span>}
        </div>
        <div className="flex-1 min-w-0">
          <h3 title={trans.catatan || undefined}
            className="truncate font-semibold text-slate-800 text-[15px] mb-0.5">
            {judulInvestasi || trans.catatan || namaKategori || tr('tanpa_keterangan')}
          </h3>
          <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500">
            <span className={isInvestasi ? 'min-w-0 truncate font-medium' : 'shrink-0 whitespace-nowrap font-medium'}>
              {/* Investasi: tanggal saja, jam mengalah ke chip inline. */}
              {tanggalRelatifLabel(trans.tanggal)}{!isInvestasi && trans.jam ? ` · ${trans.jam}` : ''}
            </span>
            {isInvestasi ? (
              <span className={`${isTukar ? 'tx-badge-tukar' : 'tx-badge-investasi'} ${invPeran === 'fee' ? 'tx-badge-fee' : invPeran === 'hasil' ? (isPemasukan ? 'tx-badge-hasil-untung' : 'tx-badge-hasil-rugi') : `tx-badge-${invTipe}`} shrink-0`}>{labelInvestasi}</span>
            ) : isBayarUtang ? (
              <span className="tx-badge-utang shrink-0">{labelUtang}</span>
            ) : (
              <>
                <span className="w-1 h-1 rounded-full bg-slate-300 shrink-0"></span>
                <span className="min-w-0 truncate">{namaKategori || '-'}</span>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="text-right shrink-0 flex flex-col items-end">
        <p className={`font-bold ${color} ${isPokokInv ? (isTukar ? 'inv-nominal-tukar' : 'inv-nominal') : ''} text-[15px] mb-0.5`}>
          {sign}{simbol} {formatNominal(trans.jumlah || 0, { kursSnapshot: trans.kursSnapshot })}
        </p>
        <p className="text-[11px] text-slate-500 max-w-[130px] sm:max-w-[200px] truncate">
          {isPindahSaldo ? trans.akunNama : trans.akunNama || tr('tunai')}
        </p>
      </div>
      {!bulkMode && !isInvestasi && (
        <div className={deleteOpen ? 'flex items-center gap-1.5 ml-2 shrink-0' : 'hidden'}>
          {!isPindahSaldo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onSalin?.(trans)
              }}
              aria-label={tr('salin_transaksi')}
              title={tr('salin_transaksi')}
              className="tx-action-pop salin-btn-action neu-btn h-9 w-9 rounded-full bg-[var(--color-neu-bg)] text-primary hover:text-emerald-700 active:scale-90 flex items-center justify-center touch-manipulation"
            >
              <span className="material-symbols-outlined icon-md">content_copy</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onDelete?.(trans)
            }}
            aria-label={tr('hapus_transaksi')}
            title={tr('hapus_transaksi')}
            style={{ '--pop-delay': !isPindahSaldo ? '35ms' : '0ms' }}
            className="tx-action-pop delete-btn-action neu-btn h-9 w-9 rounded-full bg-[var(--color-neu-bg)] text-danger hover:text-red-700 active:scale-90 flex items-center justify-center touch-manipulation"
          >
            <span className="material-symbols-outlined icon-md" style={{ fontVariationSettings: "'FILL' 1" }}>delete</span>
          </button>
        </div>
      )}
    </div>
  )
})
