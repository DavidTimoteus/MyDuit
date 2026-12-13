import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatCurrency, formatNominal, formatRupiah, isoHariIni, konversiUntukTampil, simbolUang, tanggalTampil, uangAktif } from '../../lib/format.js'
import { gabungkanKoreksi, grupKoreksi, jamDariWaktu, ringkasKoreksi } from './mutasiKoreksi.js'
import { useMutasiLog } from './useMutasiLog.js'
import { labelTipeAkun, mutasiTerakhirPerAkun } from './riwayatSaldo.js'
import { hapusAkun } from '../../lib/db.js'
import { useAkunKategori } from '../../lib/useAkunKategori.js'
import { useKursVersi } from '../../lib/useKurs.js'
import { useBahasa } from '../../lib/i18n.js'
import { useTransaksi } from '../transaksi/useTransaksi.js'
import PenawaranMataUangAwal from '../../components/PenawaranMataUangAwal.jsx'
import FormRekeningModal from './FormRekeningModal.jsx'
import SisaAmanPanel from './SisaAmanPanel.jsx'
import { useInvestasiList } from '../investasi/useInvestasiList.js'
import { ringkasInvestasi } from '../investasi/investasi.js'
import RiwayatMutasiModal from './RiwayatMutasiModal.jsx'
import { portalBody } from '../../lib/portal.js'
import { geserUrutan, pindahUrutan, simpanUrutanRekening } from '../../lib/urutanRekening.js'

// Sub-tab Rekening: hero Total Saldo + pagination card-stack + daftar rekening.
// Paritas dengan GAS ViewBudget.html #budgetRekeningPanel + #rekeningPaginationControls.

function rangeBulanIni() {
  const d = new Date()
  const awal = new Date(d.getFullYear(), d.getMonth(), 1)
  const akhir = new Date(d.getFullYear(), d.getMonth() + 1, 0)
  const f = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  return { start: f(awal), end: f(akhir) }
}

// dd/MM/yyyy HH:mm (persis GAS). Firestore Timestamp punya .toDate(); serverTimestamp offline = null → skip.
function tanggalJam(at) {
  const d = at?.toDate ? at.toDate() : (at ? new Date(at) : null)
  if (!d || isNaN(d)) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

// { teks, warna } untuk box "Perubahan Terakhir" (mengikuti getLogWarna_ GAS).
function logMutasi(m, tr) {
  const delta = Number(m?.delta) || 0
  const ket = m?.keterangan || tr('perubahan')
  const tanda = delta >= 0 ? '+' : '-'
  const tglJam = m?.tanggal
    ? `${m.tanggal.slice(8, 10)}/${m.tanggal.slice(5, 7)}/${m.tanggal.slice(0, 4)}${m.jam && m.jam !== '00:00' ? ` ${m.jam}` : ''}`
    : tanggalJam(m?.at)
  // Nominal di depan: kotak kartu sempit + truncate, kategori/catatan
  // panjang tidak boleh menelan angkanya.
  const teks = `${tanda}${formatRupiah(Math.abs(delta))}${tglJam ? ` · ${tglJam}` : ''} — ${ket}`
  let warna = 'text-slate-600'
  if (/pindah|transfer/i.test(ket)) warna = 'text-info font-bold'
  else if (delta < 0) warna = 'text-danger font-bold'
  else if (delta > 0) warna = 'text-primary font-bold'
  return { teks, warna }
}

function getAkunVisual(tipe) {
  const t = (tipe || '').toLowerCase()
  if (t.includes('dompet') || t.includes('tunai') || t.includes('cash')) {
    return { icon: 'payments', bgCls: 'text-warning' }
  }
  if (t.includes('ewallet') || t.includes('e-wallet') || t.includes('gopay') || t.includes('ovo') || t.includes('dana') || t.includes('shopee')) {
    return { icon: 'smartphone', bgCls: 'text-primary' }
  }
  if (t.includes('investasi') || t.includes('saham') || t.includes('kripto') || t.includes('reksadana')) {
    return { icon: 'trending_up', bgCls: 'text-info' }
  }
  return { icon: 'account_balance', bgCls: 'text-info' }
}

// Ringkasan kecil investasi di Rekening: nilai saja + tautan ke
// sub-menu Investasi (halaman penuhnya di tab keempat, tidak dobel).
function RingkasanInvestasi({ uid }) {
  const { t: tr } = useBahasa()
  const { aset } = useInvestasiList(uid)
  const ringkas = ringkasInvestasi(aset)
  return (
    <button type="button" data-ringkasan-investasi={ringkas.totalNilai}
      onClick={() => window.dispatchEvent(new CustomEvent('myduit:buka-investasi'))}
      className="neu-card mt-2.5 flex w-full items-center gap-2.5 rounded-2xl bg-[var(--color-neu-bg)] p-3 text-left">
      <span className="inv-ringkasan-ikon clay-icon-tile flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
        <span className="material-symbols-outlined icon-md" aria-hidden="true">trending_up</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-bold uppercase tracking-wider text-slate-600">{tr('investasi_judul')}</span>
        <span className="block truncate text-[11px] font-medium text-slate-500">{tr('investasi_bukan_tunai')}</span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-mono text-sm font-black text-slate-900 tabular-nums">{formatRupiah(ringkas.totalNilai)}</span>
        <span className="inv-ringkasan-tautan block text-[11px] font-bold">{tr('investasi_lihat_semua')} →</span>
      </span>
    </button>
  )
}

export default function RekeningPanel({ uid, transBulan: propTransBulan }) {
  const { t: tr, bahasa } = useBahasa()
  const { akunList, kategoriList } = useAkunKategori(uid)
  const katById = useMemo(() => Object.fromEntries(kategoriList.map((k) => [k.id, k.nama])), [kategoriList])
  const rangeBulan = useMemo(rangeBulanIni, [])

  const kursVer = useKursVersi()
  const { currency, locale } = uangAktif()

  // Arus kas bulan berjalan — pakai propTransBulan dari BudgetView jika ada agar sinkron penuh dengan Statistik
  // dan tidak membuka listener useTransaksi tambahan yang mubazir.
  const { docs: fallbackTrans } = useTransaksi(propTransBulan ? null : uid, { range: rangeBulan, jenis: 'semua' })
  const transBulan = propTransBulan || fallbackTrans
  const arusBulan = useMemo(() => {
    void kursVer
    let masuk = 0, keluar = 0
    for (const t of transBulan) {
      const jml = konversiUntukTampil(Number(t.jumlah) || 0, t.kursSnapshot)
      if (t.jenis === 'pemasukan') masuk += jml
      else if (t.jenis === 'pengeluaran') keluar += jml
    }
    return { masuk, keluar }
  }, [transBulan, kursVer])

  // "Perubahan Terakhir" diturunkan dari transaksi (sumber + batas 200 yang
  // sama dengan modal detail), BUKAN akun.mutasiTerakhir — field Firestore
  // itu tidak ada di baris akun Supabase. mutasiTerakhir hanya fallback lama.
  const { docs: transTerakhir } = useTransaksi(uid, { jenis: 'semua', pageSize: 200 })
  const terakhirPerAkun = useMemo(
    () => {
      void bahasa // label mutasi di riwayatSaldo.js ikut bahasa aktif
      return mutasiTerakhirPerAkun(transTerakhir, akunList, katById)
    },
    [transTerakhir, akunList, katById, bahasa],
  )
  const logAkun = (a) => {
    const m = terakhirPerAkun[a.id] || a.mutasiTerakhir
    return m ? logMutasi(m, tr) : null
  }

  const [modal, setModal] = useState({ open: false, edit: null })

  // Listen event buka tambah rekening dari FAB bottom nav
  useEffect(() => {
    const handler = () => setModal({ open: true, edit: null })
    window.addEventListener('myduit:buka-tambah-rekening', handler)
    return () => window.removeEventListener('myduit:buka-tambah-rekening', handler)
  }, [])
  const [hapusTarget, setHapusTarget] = useState(null)
  // Detail perubahan (riwayat mutasi) per rekening — simpan id saja, akun
  // di-resolve ulang dari akunList supaya saldo yang dipakai selalu terkini.
  const [riwayatId, setRiwayatId] = useState(null)
  const akunRiwayat = useMemo(
    () => (riwayatId ? akunList.find((a) => a.id === riwayatId) ?? null : null),
    [riwayatId, akunList],
  )
  const [halaman, setHalaman] = useState(1)
  const [modeAtur, setModeAtur] = useState(false)
  const [urutanLokal, setUrutanLokal] = useState([])
  const seretId = useRef(null)
  const [seretAktif, setSeretAktif] = useState(null)
  const [targetSeret, setTargetSeret] = useState(null)
  const daftarAturRef = useRef(null)
  const rectAturRef = useRef(new Map())
  // FLIP: item lain meluncur ke posisi baru (transform saja, 180ms),
  // bukan melompat seketika saat urutan berubah.
  useLayoutEffect(() => {
    const el = daftarAturRef.current
    if (!el) { rectAturRef.current.clear(); return }
    const kurangiGerak = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const baru = new Map()
    for (const li of el.querySelectorAll('[data-atur-id]')) {
      const r = li.getBoundingClientRect()
      baru.set(li.dataset.aturId, r.top)
      const lama = rectAturRef.current.get(li.dataset.aturId)
      if (!kurangiGerak && lama != null && Math.abs(lama - r.top) > 1) {
        li.animate(
          [{ transform: `translateY(${lama - r.top}px)` }, { transform: 'translateY(0)' }],
          { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        )
      }
    }
    rectAturRef.current = baru
  }, [urutanLokal, modeAtur])
  const akunById = useMemo(() => Object.fromEntries(akunList.map((a) => [a.id, a])), [akunList])
  function mulaiAtur() { setUrutanLokal(akunList.map((a) => a.id)); setModeAtur(true) }
  function terapkanUrutan(ids) { setUrutanLokal(ids); simpanUrutanRekening(uid, ids) }
  function seretKe(e) {
    if (!seretId.current) return
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-atur-id]')
    const target = el?.dataset?.aturId
    // Tukar hanya sesudah pointer melewati tengah item target — tanpa ini
    // urutan bolak-balik cepat dan motion terasa kasar.
    const r = el?.getBoundingClientRect()
    const lewatTengah = r && Math.abs(e.clientY - (r.top + r.height / 2)) < r.height / 2
    if (target && target !== seretId.current && lewatTengah) {
      setUrutanLokal((ids) => pindahUrutan(ids, seretId.current, target))
    }
  }

  // Listen event global
  useEffect(() => {
    function onAdd() {
      setModal({ open: true, edit: null })
    }
    window.addEventListener('myduit:rekening-add', onAdd)
    return () => window.removeEventListener('myduit:rekening-add', onAdd)
  }, [])

  const total = akunList.reduce((s, a) => s + (Number(a.saldo) || 0), 0)
  const totalCards = akunList.length
  const activeIdx = halaman - 1

  // Koreksi saldo: satu entri log per kali edit (append-only) + fallback legacy.
  const logsKoreksi = useMutasiLog(uid)
  const daftarKoreksi = useMemo(
    () => gabungkanKoreksi(logsKoreksi, akunList),
    [logsKoreksi, akunList],
  )
  const ringkasanKoreksi = useMemo(() => ringkasKoreksi(daftarKoreksi), [daftarKoreksi])
  const grupKoreksiHari = useMemo(() => grupKoreksi(daftarKoreksi), [daftarKoreksi])
  const namaAkunKoreksi = useMemo(
    () => Object.fromEntries(akunList.map((a) => [a.id, a.nama])),
    [akunList],
  )
  const [riwayatKoreksiOpen, setRiwayatKoreksiOpen] = useState(false)

  // Gesture Touch / Swipe untuk card-stack mobile (persis GAS handleRekeningTouch)
  const touchStartY = useRef(null)
  const touchStartX = useRef(null)

  const handleTouchStart = (e) => {
    touchStartY.current = e.touches[0].clientY
    touchStartX.current = e.touches[0].clientX
  }

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null || touchStartY.current === null) return
    const diffY = e.changedTouches[0].clientY - touchStartY.current
    const diffX = e.changedTouches[0].clientX - touchStartX.current
    touchStartY.current = null
    touchStartX.current = null

    // Hanya ganti kartu bila gesture benar-benar horizontal yang disengaja.
    // Jika pergerakan vertikal lebih dominan, biarkan layar scroll bebas (tidak intercept).
    if (Math.abs(diffX) > 32 && Math.abs(diffX) > Math.abs(diffY) * 1.2) {
      if (diffX < 0) {
        setHalaman((h) => (h < totalCards ? h + 1 : 1))
      } else {
        setHalaman((h) => (h > 1 ? h - 1 : totalCards))
      }
    }
  }

  async function konfirmHapus() {
    if (!hapusTarget) return
    const target = hapusTarget
    setHapusTarget(null)
    try {
      await hapusAkun(uid, target.id)
    } catch (e) {
      console.warn('[rekening-hapus] gagal:', e?.message ?? e)
      window.dispatchEvent(new CustomEvent('myduit:toast', { detail: { type: 'error', msg: tr('gagal_hapus_rekening') } }))
    }
  }

  return (
    <div>
      {/* Total Semua Saldo — kartu CLAY (bukan gradient biru).
          `bg-blue-600 text-white` dulu menimpa .clay dan merusak claymorphism
          (menjadi blok rata tanpa inset) serta berisiko white-on-white bila
          utility lain ikut menimpa. Sekarang identitas warna dibawa hero-blue
          (strip aksen) sementara teks tetap gelap di atas putih. */}
      <div className="neu-card mt-1 rounded-2xl p-3.5 md:p-4 md:flex md:items-center md:justify-between md:gap-6 bg-[var(--color-neu-bg)]">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2">
            <span
              className="material-symbols-outlined icon-md text-info"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              account_balance_wallet
            </span>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-600 sm:text-sm">
              {tr('total_semua_saldo')}
            </p>
          </div>
          <p className="font-mono mb-1 text-[28px] leading-tight font-black tracking-tight text-slate-900 tabular-nums md:text-3xl brand-title-embossed">
            {formatRupiah(total)}
          </p>
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <span className="material-symbols-outlined icon-xs text-slate-500">schedule</span>
            <span>
              {tr('terakhir_diperbarui')}{tanggalTampil(isoHariIni())} {' '}
              {new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        </div>
        {/* Arus kas bulan berjalan — Pemasukan/Pengeluaran */}
        <div className="mt-2.5 flex shrink-0 flex-wrap gap-x-4 gap-y-1 md:mt-0 md:flex-col md:items-end md:text-right">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500">{tr('pemasukan_bulan_ini')}</p>
            <p className="font-mono text-sm font-black text-primary tabular-nums mt-0.5">
              {formatCurrency(arusBulan.masuk, currency, locale)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500">{tr('pengeluaran_bulan_ini')}</p>
            <p className="font-mono text-sm font-black text-danger tabular-nums mt-0.5">
              {formatCurrency(arusBulan.keluar, currency, locale)}
            </p>
          </div>
        </div>
      </div>

      <SisaAmanPanel uid={uid} akunList={akunList} />

      <RingkasanInvestasi uid={uid} />

      {daftarKoreksi.length > 0 && (
        <button
          type="button"
          onClick={() => setRiwayatKoreksiOpen(true)}
          aria-label={tr('lihat_koreksi')}
          className="neu-inset mt-3 flex w-full items-center gap-3 rounded-[20px] px-3.5 py-3 text-left transition-transform active:scale-[0.99]"
        >
          <span className="clay-icon-tile clay-key-amber flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <span className="material-symbols-outlined icon-md">tune</span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-slate-700">{tr('penyesuaian_saldo')}</p>
            <p className="truncate text-[10px] font-medium text-slate-500">
              {tr('koreksi_ringkasan', { n: ringkasanKoreksi.jumlah, akun: ringkasanKoreksi.akunCount })}
            </p>
          </div>
          <span className={`shrink-0 font-mono text-xs font-extrabold ${ringkasanKoreksi.total >= 0 ? 'text-incomeText' : 'text-expenseText'}`}>
            {ringkasanKoreksi.total >= 0 ? '+' : '−'}{simbolUang()} {formatNominal(Math.abs(ringkasanKoreksi.total))}
          </span>
          <span className="material-symbols-outlined icon-sm shrink-0 text-slate-400">chevron_right</span>
        </button>
      )}

      {/* Pager horizontal — MOBILE ONLY.
          Di web rekening dirender sebagai grid penuh (lihat blok `rekeningList`
          di bawah: `hidden md:grid`), jadi pengguna sudah melihat SEMUA kartu
          tanpa perlu berpindah halaman. Pager "Halaman 1/7" di desktop hanya
          ruang kosong yang membingungkan — tombol panah dipakai tapi tidak ada
          "halaman" berikutnya karena semuanya sudah tampil. Swipe/gesture juga
          tidak ada di desktop (hanya touch), jadi paginator jadi
          one-way trap.
          Di mobile card-stack 1-kartu-per-layar, swipe adalah cara navigasi
          utama — pager menjadi penanda posisi yang berguna.
          Breakpoint: `md` (768px), sama dengan grid rekening. */}
      <div className="mt-3 hidden justify-end md:flex xl:hidden">
        <button type="button" onClick={() => setModal({ open: true, edit: null })}
          className="clay-btn clay-key-blue solid-blue btn-md flex items-center gap-1.5 px-4 text-xs font-extrabold text-white">
          <span className="material-symbols-outlined icon-sm">add_circle</span>
          {tr('tambah_rekening')}
        </button>
      </div>
      {totalCards > 1 && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="min-w-0 text-[11px] font-medium text-slate-500">{modeAtur ? tr('petunjuk_atur_urutan') : ''}</p>
          <button type="button" onClick={() => (modeAtur ? setModeAtur(false) : mulaiAtur())}
            className="clay-chip clay-key-neutral shrink-0 rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700">
            {modeAtur ? tr('selesai_atur_urutan') : tr('atur_urutan')}
          </button>
        </div>
      )}
      {modeAtur && (
        <ul ref={daftarAturRef} className="mt-2 space-y-2" aria-label={tr('atur_urutan')}>
          {urutanLokal.map((id, i) => {
            const a = akunById[id]
            if (!a) return null
            return (
              <li key={id} data-atur-id={id}
                className={`neu-card flex items-center gap-2.5 rounded-2xl bg-[var(--color-neu-bg)] px-3 py-2.5 transition-[opacity,box-shadow] duration-150 ${seretAktif === id ? 'relative z-10 opacity-90 shadow-[0_10px_24px_rgba(120,150,130,0.18)]' : ''}`}>
                <span role="button" aria-label={`${tr('atur_urutan')} ${a.nama}`} tabIndex={0}
                  className="flex h-9 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-slate-400 active:cursor-grabbing"
                  onPointerDown={(e) => { seretId.current = id; setSeretAktif(id); e.currentTarget.setPointerCapture(e.pointerId) }}
                  onPointerMove={seretKe}
                  onPointerUp={() => { seretId.current = null; setSeretAktif(null); simpanUrutanRekening(uid, urutanLokal) }}
                  onPointerCancel={() => { seretId.current = null; setSeretAktif(null) }}>
                  <span aria-hidden="true" className="grid grid-cols-2 gap-[3px]">
                    {Array.from({ length: 6 }).map((_, k) => <span key={k} className="h-1 w-1 rounded-full bg-current" />)}
                  </span>
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-800">{a.nama}</span>
                <span className="shrink-0 font-mono text-xs font-extrabold text-slate-600">{formatRupiah(a.saldo)}</span>
                <button type="button" aria-label={`${tr('naikkan')} ${a.nama}`} disabled={i === 0}
                  onClick={() => terapkanUrutan(geserUrutan(urutanLokal, id, -1))}
                  className="neu-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-500 disabled:opacity-30">
                  <span className="material-symbols-outlined icon-xs">expand_less</span>
                </button>
                <button type="button" aria-label={`${tr('turunkan')} ${a.nama}`} disabled={i === urutanLokal.length - 1}
                  onClick={() => terapkanUrutan(geserUrutan(urutanLokal, id, 1))}
                  className="neu-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-500 disabled:opacity-30">
                  <span className="material-symbols-outlined icon-xs">expand_more</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {!modeAtur && totalCards > 1 && (
        <div className="mt-2 mb-1.5 flex items-center justify-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setHalaman((h) => (h > 1 ? h - 1 : totalCards))}
            aria-label={tr('halaman_sebelumnya')}
            className="clay-pagination-arrow flex h-8 w-8 items-center justify-center rounded-full shrink-0 aspect-square bg-surfaceContainerLowest text-blue-700 shadow-sm transition-all active:scale-95"
          >
            <span className="material-symbols-outlined icon-md">chevron_left</span>
          </button>
          <span className="min-w-[84px] text-center text-[11px] font-semibold text-slate-600">{tr('halaman', { page: halaman, total: totalCards })}</span>
          <button
            type="button"
            onClick={() => setHalaman((h) => (h < totalCards ? h + 1 : 1))}
            aria-label={tr('halaman_berikutnya')}
            className="clay-pagination-arrow flex h-8 w-8 items-center justify-center rounded-full shrink-0 aspect-square bg-surfaceContainerLowest text-blue-700 shadow-sm transition-all active:scale-95"
          >
            <span className="material-symbols-outlined icon-md">chevron_right</span>
          </button>
        </div>
      )}

      {/* ===== MOBILE ONLY: CARD-STACK SLIDER (Persis ViewBudget.html GAS #rekeningList) ===== */}
      {/* Wrapper card-stack: tinggi OTOMATIS mengikuti kartu TERDALAM
          (paling depan di stack), bukan angka tetap. Fixed 225px memotong
          kartu saat isi kartu tumbuh (nama panjang / saldo besar / log
          mutasi banyak baris) —card terdalam translateY(24px) sehingga butuh
          height = tinggiKartu + offsetStack. min-height tetap dipakai sebagai
          lantai supaya area tidak kolaps saat data kosong. */}
      <div
        id="rekeningList"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`rekening-stack-wrap relative mt-1 min-h-[210px] md:hidden ${modeAtur ? 'hidden' : ''}`}
        style={{ touchAction: 'pan-y' }}
      >
        {akunList.length === 0 ? (
          <div className="space-y-3">
            <PenawaranMataUangAwal uid={uid} />
            <div className="clay-card-soft flex flex-col items-center px-6 py-10 text-center">
              <span className="material-symbols-outlined mb-2 text-5xl text-primary/30">account_balance_wallet</span>
              <p className="text-sm font-bold text-slate-700">{tr('belum_ada_rekening')}</p>
              <p className="mt-1 text-xs text-slate-500">{tr('rekening_kosong_plus')}</p>
            </div>
          </div>
        ) : (
          akunList.map((a, i) => {
            let delta = i - activeIdx
            if (totalCards > 2) {
              if (delta > totalCards / 2) delta -= totalCards
              if (delta < -totalCards / 2) delta += totalCards
            }

            // Semua cabang di bawah menetapkan transform/opacity/zIndex, jadi
            // nilai awalnya tidak pernah terbaca — cukup deklarasikan tanpa
            // inisialisasi. pointerEvents TIDAK selalu ditetapkan (cabang
            // delta<0 memakai default), jadi ia tetap butuh nilai awal.
            let transform
            let opacity
            let zIndex
            let pointerEvents = 'none'

            if (delta < 0) {
                      transform = 'translateX(-110%) rotate(-3deg) scale(0.95)'
                      opacity = 0
                      zIndex = 10
                    } else if (delta === 0) {
                      transform = 'translateX(0px) translateY(0px) rotate(0deg) scale(1)'
                      opacity = 1
                      zIndex = 30
                      pointerEvents = 'auto'
                    } else if (delta <= 3) {
                      transform = `translateY(${delta * 12}px) scale(${1 - delta * 0.035})`
                      opacity = 1
                      zIndex = 30 - delta
                    } else {
                      transform = `translateY(${3 * 12}px) scale(${1 - 3 * 0.035})`
                      opacity = 0
                      zIndex = 1
                    }

            const negatif = (Number(a.saldo) || 0) < 0
            const log = logAkun(a)

            return (
              <div
                key={a.id}
                className={`rekening-stack-card clay clay-card ${
                  negatif ? 'clay-key-danger' : 'clay-key-blue'
                } ${delta === 0 ? 'relative' : 'absolute'} inset-x-1.5 top-1.5 rounded-[22px] bg-[var(--color-neu-bg)] p-3.5 select-none min-h-[195px]`}
                style={{
                  transform,
                  opacity,
                  zIndex,
                  pointerEvents,
                  willChange: 'transform, opacity',
                  transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 300ms ease',
                  boxShadow:
                    delta === 0
                      ? '-6px -6px 14px rgba(255, 255, 255, 0.85), 6px 6px 16px rgba(120, 150, 130, 0.15)'
                      : '-3px -3px 8px rgba(255, 255, 255, 0.70), 3px 3px 8px rgba(120, 150, 130, 0.10)',
                }}
              >
                {delta === 0 ? (
                  <>
                    {/* Header Kartu — Ikon bank kecil bulat biru + nama + badge tipe + aksi */}
                    <div className="flex items-center gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className="clay-icon-tile flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] shrink-0">
                          <span className={`material-symbols-outlined icon-xs ${getAkunVisual(a.tipe).bgCls}`} style={{ fontVariationSettings: "'FILL' 1" }}>
                            {getAkunVisual(a.tipe).icon}
                          </span>
                        </div>
                        <span className="min-w-0"><span className="block font-bold text-base leading-tight text-slate-800 break-words">{a.nama}</span>{a.tipe && <span className="neu-inset mt-1 inline-block text-[11px] px-2.5 py-0.5 rounded-full font-bold text-info whitespace-nowrap bg-[var(--color-neu-bg)]">{labelTipeAkun(a.tipe, tr)}</span>}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setRiwayatId(a.id) }}
                        title={tr('detail_perubahan')}
                        aria-label={tr('detail_perubahan_nama', { nama: a.nama })}
                        className="neu-btn w-8 h-8 rounded-xl flex items-center justify-center text-slate-500 hover:text-info bg-[var(--color-neu-bg)] transition-all shrink-0 active:scale-95"
                      >
                        <span className="material-symbols-outlined icon-xs">history</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setModal({ open: true, edit: a }) }}
                        title={tr('edit_rekening')}
                        aria-label={tr('edit_rekening')}
                        className="neu-btn w-8 h-8 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 bg-[var(--color-neu-bg)] transition-all shrink-0 active:scale-95"
                      >
                        <span className="material-symbols-outlined icon-xs">edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setHapusTarget(a) }}
                        title={tr('hapus_rekening')}
                        aria-label={tr('hapus_rekening')}
                        className="neu-btn w-8 h-8 rounded-xl flex items-center justify-center text-slate-500 hover:text-danger bg-[var(--color-neu-bg)] transition-all shrink-0 active:scale-95"
                      >
                        <span className="material-symbols-outlined icon-xs">delete</span>
                      </button>
                    </div>

                    {/* Saldo Akhir */}
                    <div className="mb-2">
                      <p className="text-xs text-slate-500">{tr('saldo_akhir')}</p>
                      <p className={`font-mono text-xl font-black ${negatif ? 'text-danger' : 'text-slate-900'}`}>
                        {formatRupiah(a.saldo)}
                      </p>
                    </div>

                    {/* Perubahan Terakhir (full width box persis GAS rek-last-change-box).
                        Kotak ini sekaligus tombol -> buka detail riwayat mutasi rekening. */}
                    <button
                      type="button"
                      onClick={() => setRiwayatId(a.id)}
                      aria-label={tr('lihat_detail_perubahan', { nama: a.nama })}
                      className="neu-well block w-full rounded-xl bg-[var(--color-neu-bg)] p-2.5 text-left transition-all active:scale-[0.99] focus:outline-none"
                    >
                      <span className="block text-xs font-semibold text-slate-500 mb-1">{tr('perubahan_terakhir')}</span>
                      {log ? (
                        <>
                          <span className={`block text-xs ${log.warna} font-mono truncate`}>{log.teks}</span>
                          <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-info/90 font-medium">
                            <span className="flex items-center gap-0.5 truncate"><span className="material-symbols-outlined icon-2xs">touch_app</span>{tr('ketuk_riwayat')}</span>
                            <span className="flex items-center gap-0.5 shrink-0 text-slate-400"><span className="material-symbols-outlined icon-2xs">swipe</span>{tr('geser_kartu')}</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="block text-[10px] text-slate-500">{tr('belum_ada_riwayat')}</span>
                          <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-info/90 font-medium">
                            <span className="flex items-center gap-0.5 truncate"><span className="material-symbols-outlined icon-2xs">history</span>{tr('lihat_detail_rekening')}</span>
                            <span className="flex items-center gap-0.5 shrink-0 text-slate-400"><span className="material-symbols-outlined icon-2xs">swipe</span>{tr('geser_kartu')}</span>
                          </div>
                        </>
                      )}
                    </button>
                  </>
                ) : (
                  <div className="h-full min-h-[160px] w-full select-none" aria-hidden="true" />
                )}
              </div>
            )
          })
        )}
      </div>

      {/* ===== DESKTOP ONLY: REFINED NEUMORPHIC GRID LIST ===== */}
      <div className={`${modeAtur ? 'hidden' : 'hidden md:grid'} gap-3 mt-3 min-[1500px]:grid-cols-2`}>
        {akunList.length === 0 && (
          <div className="lg:col-span-2 space-y-3">
            <PenawaranMataUangAwal uid={uid} />
          </div>
        )}
        {akunList.map((a) => {
          const negatif = (Number(a.saldo) || 0) < 0
          const log = logAkun(a)
          const visual = getAkunVisual(a.tipe)
          return (
            <div
              key={a.id}
              data-reveal=""
              onDragOver={(e) => e.preventDefault()}
              onDragEnter={() => { if (seretAktif && seretAktif !== a.id) setTargetSeret(a.id) }}
              onDragLeave={() => setTargetSeret((t) => (t === a.id ? null : t))}
              onDrop={(e) => {
                e.preventDefault()
                const dari = e.dataTransfer.getData('text/plain')
                if (dari && dari !== a.id) {
                  simpanUrutanRekening(uid, pindahUrutan(akunList.map((x) => x.id), dari, a.id)); setTargetSeret(null)
                }
              }}
              className={`neu-card rounded-2xl p-4 bg-[var(--color-neu-bg)] transition-[opacity,transform,box-shadow] duration-150 ${seretAktif === a.id ? 'scale-[0.98] opacity-50' : ''} ${targetSeret === a.id ? 'shadow-[inset_0_0_0_2px_var(--color-neu-income)]' : ''}`}
            >
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="clay-icon-tile flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-neu-bg)]">
                    <span className={`material-symbols-outlined icon-md ${visual.bgCls}`} style={{ fontVariationSettings: "'FILL' 1" }}>
                      {visual.icon}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-base leading-tight text-slate-800" title={a.nama}>{a.nama}</p>
                    {a.tipe && (
                      <span className="neu-inset text-[10px] px-2.5 py-0.5 rounded-full bg-[var(--color-neu-bg)] font-bold text-slate-600 inline-block mt-0.5">
                        {labelTipeAkun(a.tipe, tr)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                  <span draggable role="button" tabIndex={0} aria-label={`${tr('atur_urutan')} ${a.nama}`}
                    title={tr('atur_urutan')}
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', a.id); e.dataTransfer.effectAllowed = 'move'; setSeretAktif(a.id) }}
                    onDragEnd={() => { setSeretAktif(null); setTargetSeret(null) }}
                    className="flex h-8 w-6 cursor-grab items-center justify-center rounded-lg text-slate-400 active:cursor-grabbing">
                    <span aria-hidden="true" className="grid grid-cols-2 gap-[3px]">
                      {Array.from({ length: 6 }).map((_, k) => <span key={k} className="h-1 w-1 rounded-full bg-current" />)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRiwayatId(a.id)}
                    aria-label={tr('detail_perubahan_nama', { nama: a.nama })}
                    title={tr('detail_mutasi')}
                    className="neu-btn flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-500 hover:text-slate-800 active:scale-95 transition-all"
                  >
                    <span className="material-symbols-outlined icon-xs">history</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModal({ open: true, edit: a })}
                    aria-label={tr('edit_rekening')}
                    title={tr('edit_rekening')}
                    className="neu-btn flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-500 hover:text-slate-800 active:scale-95 transition-all"
                  >
                    <span className="material-symbols-outlined icon-xs">edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHapusTarget(a)}
                    aria-label={tr('hapus_rekening')}
                    title={tr('hapus_rekening')}
                    className="neu-btn flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-500 hover:text-danger active:scale-95 transition-all"
                  >
                    <span className="material-symbols-outlined icon-xs">delete</span>
                  </button>
                </div>
              </div>
              <div className="mb-2.5">
                <p className="text-xs font-semibold text-slate-500">{tr('saldo_akhir')}</p>
                <p className={`font-mono text-xl font-extrabold tracking-tight ${negatif ? 'text-danger' : 'text-slate-800'}`}>
                  {formatRupiah(a.saldo)}
                </p>
              </div>
              {/* Kotak "Perubahan Terakhir" sekaligus tombol detail riwayat mutasi */}
              <button
                type="button"
                onClick={() => setRiwayatId(a.id)}
                aria-label={tr('lihat_detail_perubahan', { nama: a.nama })}
                className="neu-well block w-full rounded-xl bg-[var(--color-neu-bg)] p-2.5 text-left transition-all active:scale-[0.99] focus:outline-none"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr('perubahan_terakhir')}</span>
                  <span className="material-symbols-outlined icon-2xs text-slate-400">history</span>
                </div>
                <div className={`text-xs font-mono font-bold truncate ${log ? log.warna : 'text-slate-400'}`}>
                  {log ? log.teks : tr('belum_ada_riwayat')}
                </div>
              </button>
            </div>
          )
        })}
      </div>

      <FormRekeningModal
        open={modal.open}
        edit={modal.edit}
        uid={uid}
        onClose={() => setModal({ open: false, edit: null })}
      />

      {/* Detail perubahan rekening — mount hanya saat terbuka (state filter
          segar tiap kali dibuka, tanpa jebakan key+useState). */}
      {akunRiwayat && (
        <RiwayatMutasiModal
          uid={uid}
          akun={akunRiwayat}
          kategoriById={katById}
          onClose={() => setRiwayatId(null)}
        />
      )}

      {hapusTarget && portalBody(
        <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/40 p-5 backdrop-blur-sm" onClick={() => setHapusTarget(null)}>
          <div className="clay-card clay-sheet w-full max-w-xs rounded-[24px] p-5 text-center" onClick={(e) => e.stopPropagation()}>
            <span className="material-symbols-outlined text-4xl text-expenseText">delete</span>
            <p className="mt-2 text-sm font-bold text-slate-800">{tr('hapus_rekening_konfirm', { nama: hapusTarget.nama })}</p>
            <p className="mt-1 text-xs text-slate-500">{tr('riwayat_tetap_tersimpan')}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={() => setHapusTarget(null)} className="clay-btn-soft btn-md text-xs font-bold text-slate-600">{tr('batal')}</button>
              <button onClick={konfirmHapus} className="clay-btn-danger btn-md text-xs font-bold">{tr('hapus')}</button>
            </div>
          </div>
        </div>,
      )}

      {riwayatKoreksiOpen && portalBody(
        <div
          className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-end justify-center bg-slate-900/50 backdrop-blur-sm"
          onClick={() => setRiwayatKoreksiOpen(false)}
        >
          <div
            className="clay-sheet clay-key-amber flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 pb-3 pt-4">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-slate-800">{tr('penyesuaian_saldo')}</h3>
                <p className="mt-0.5 text-[11px] font-medium text-textSecondary">
                  {tr('koreksi_ringkasan', { n: ringkasanKoreksi.jumlah, akun: ringkasanKoreksi.akunCount })} · {tr('bukan_transaksi')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRiwayatKoreksiOpen(false)}
                aria-label={tr('tutup')}
                className="clay-chip clay-key-neutral flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500"
              >
                <span className="material-symbols-outlined icon-md">close</span>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              {grupKoreksiHari.map((g) => (
                <div key={g.key} className="mb-4">
                  <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">{g.label}</p>
                  <div className="space-y-2">
                    {g.items.map((r) => {
                      const jam = jamDariWaktu(r.waktu)
                      return (
                        <div key={r.id} className="flex items-center gap-2.5 rounded-[16px] bg-surfaceContainerLowest px-3 py-2.5">
                          <span className="clay-icon-tile clay-key-amber flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                            <span className="material-symbols-outlined icon-sm">tune</span>
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-slate-700">{namaAkunKoreksi[r.akunId] || tr('rekening')}</p>
                            <p className="truncate text-[10px] font-medium text-slate-500">
                              {jam ? `${jam} · ` : ''}{r.sumber === 'legacy' ? tr('koreksi_legacy') : tr('koreksi_manual')}
                            </p>
                          </div>
                          <span className={`shrink-0 font-mono text-xs font-extrabold ${r.delta >= 0 ? 'text-incomeText' : 'text-expenseText'}`}>
                            {r.delta >= 0 ? '+' : '−'}{simbolUang()} {formatNominal(Math.abs(r.delta))}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>,
      )}
    </div>
  )
}
