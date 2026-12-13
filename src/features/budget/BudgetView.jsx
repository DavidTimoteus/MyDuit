import { useEffect, useMemo, useRef, useState } from 'react'
import { query, where, orderBy, limit as fbLimit, collection } from 'firebase/firestore'
import { getFirebase } from '../../lib/firebase.js'
import { IS_DEMO_UID, MOCK_TRANSAKSI } from '../../lib/mockData.js'
import { formatRupiah } from '../../lib/format.js'
import { BATAS_DOKUMEN_QUERY, ambilDocsCacheDulu, enrichTransaksi } from '../../lib/db.js'
import { useAkunKategori } from '../../lib/useAkunKategori.js'
import { useKursVersi } from '../../lib/useKurs.js'
import { useBahasa } from '../../lib/i18n.js'
import { useScrollReveal } from '../../lib/useScrollEffects.js'
import { useBudgetBulan } from './useBudgetBulan.js'
import { useRolloverMasuk } from './useRollover.js'
import { hitungZeroBased, ringkasArusSejati, sisaKategori } from './anggaranZero.js'
import { kirimRingkasanPanel } from '../../lib/ringkasanPanel.js'
import { ambilTransaksiBudgetBulan } from './dataBudget.js'
import BudgetPanel from './BudgetPanel.jsx'
import ZeroBasedPanel from './ZeroBasedPanel.jsx'
import FormBudgetModal from './FormBudgetModal.jsx'
import KategoriPanel from './KategoriPanel.jsx'
import RekeningPanel from './RekeningPanel.jsx'
import InvestasiPanel from '../investasi/InvestasiPanel.jsx'

function rangeBulan(tahun, bulanIdx) {
  const awal = new Date(tahun, bulanIdx, 1)
  const akhir = new Date(tahun, bulanIdx + 1, 0)
  const f = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { start: f(awal), end: f(akhir) }
}

function labelPeriode(bulan, tahun, tr) {
  return `${tr(`bulan_${String(bulan + 1).padStart(2, '0')}`)} ${tahun}`
}

// Tab Budget = sub-tab Rekening | Budget | Kategori (pola ViewBudget.html GAS).
// Layout mengikuti ViewBudget.html + DesktopPrototype-Budget.html:
// - Header mobile (md:hidden): logo savings biru + judul "Rekening" (placeholder sesuai GAS)
// - Sub-tab toggle pill (Rekening | Budget) — aktif = inset shadow
// - Hero "Total Saldo" (gradient biru) atau "Total Budget" (gradient biru)
// - Daftar (Rekening list atau Budget list)
export default function BudgetView({ user, indikatorSync = null }) {
  useKursVersi()
  const { t: tr } = useBahasa()
  const uid = user.uid
  const [sub, setSub] = useState('rekening')

  // State periode untuk sub-tab Budget
  const [bulan, setBulan] = useState(new Date().getMonth())
  const [tahun, setTahun] = useState(new Date().getFullYear())
  const today = useMemo(() => new Date(), [])

  // Data bersama
  const range = useMemo(() => rangeBulan(tahun, bulan), [bulan, tahun])
  const budgets = useBudgetBulan(uid, bulan, tahun)
  // Rollover turunan dari anggaran+transaksi bulan-bulan lalu (tanpa data baru).
  const { perKategori: rolloverPerKategori, gagal: rolloverGagal } = useRolloverMasuk(uid, bulan, tahun)

  // Query transaksi bulanan TANPA batas pageSize — identik dengan pola StatistikView
  // sehingga totalPengeluaran/totalPemasukan di menu Budget selalu identik 100%
  // dengan angka "Total Pengeluaran/Pemasukan" di menu Statistik.
  const [transBulan, setTransBulan] = useState([])
  useEffect(() => {
    if (!uid) return
    if (IS_DEMO_UID(uid)) {
      setTransBulan(
        MOCK_TRANSAKSI.filter(
          (t) => !t.deleted && t.tanggal >= range.start && t.tanggal <= range.end,
        ),
      )
      return
    }
    let hidup = true
    const muat = async () => {
      try {
        // Mode Supabase: baris lokal per-UID, tanpa menyentuh Firestore.
        const lokal = await ambilTransaksiBudgetBulan(uid, {
          start: range.start, end: range.end, batas: BATAS_DOKUMEN_QUERY,
        })
        if (lokal) {
          if (hidup) setTransBulan(lokal)
          return
        }
        const { db } = getFirebase()
        const q = query(
          collection(db, 'users', uid, 'transaksi'),
          where('deleted', '==', false),
          where('tanggal', '>=', range.start),
          where('tanggal', '<=', range.end),
          orderBy('tanggal', 'desc'),
          // R-03 Fase 5: rentang bulan tanpa limit menarik sebulan penuh dokumen
          // dalam satu snapshot. 1000 dokumen terbaru jauh di atas pemakaian wajar.
          fbLimit(BATAS_DOKUMEN_QUERY),
        )
        const snap = await ambilDocsCacheDulu(q)
        if (hidup) setTransBulan(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
      } catch {
        if (hidup) setTransBulan([])
      }
    }
    muat()
    const acara = ['myduit:transaksi-added', 'myduit:transaksi-updated', 'myduit:transaksi-deleted']
    acara.forEach((a) => window.addEventListener(a, muat))
    return () => { hidup = false; acara.forEach((a) => window.removeEventListener(a, muat)) }
  }, [uid, range.start, range.end])

  const { akunList, kategoriList } = useAkunKategori(uid)
  const akunById = useMemo(() => Object.fromEntries(akunList.map((a) => [a.id, a])), [akunList])
  const katById = useMemo(() => Object.fromEntries(kategoriList.map((k) => [k.id, k.nama])), [kategoriList])
  const transEnriched = useMemo(() => enrichTransaksi(transBulan, akunById, katById), [transBulan, akunById, katById])

  // Modal Budget
  const [modal, setModal] = useState({ open: false, edit: null })
  const [hapusTarget, setHapusTarget] = useState(null)

  // Listen event dari FAB bottom nav (buka Tambah Rekening / Tambah Budget /
  // Tambah Kategori — sesuai sub-tab yang aktif).
  useEffect(() => {
    const handler = () => {
      if (sub === 'budget') {
        setModal({ open: true, edit: null })
      } else if (sub === 'kategori') {
        window.dispatchEvent(new CustomEvent('myduit:kategori-add'))
      } else if (sub === 'investasi') {
        window.dispatchEvent(new CustomEvent('myduit:investasi-add'))
      } else {
        window.dispatchEvent(new CustomEvent('myduit:buka-tambah-rekening'))
      }
    }
    window.addEventListener('myduit:buka-tambah-budget-rekening', handler)
    return () => window.removeEventListener('myduit:buka-tambah-budget-rekening', handler)
  }, [sub])

  // Tombol "Aksi Cepat" di panel kanan (BudgetAsidePanel) mengirim event ini.
  // BUG LAMA: eventnya tidak punya pendengar SATU PUN sehingga kedua tombol
  // diam saat diklik. Modal rekening dimiliki RekeningPanel (hanya mount di
  // sub-tab Rekening) dan modal budget dimiliki komponen ini, jadi handlernya
  // harus di sini — lengkap dengan penyesuaian sub-tab dulu bila perlu.
  const [tambahRekeningTertunda, setTambahRekeningTertunda] = useState(false)
  useEffect(() => {
    function onTambahRekening() {
      if (sub === 'rekening') {
        window.dispatchEvent(new CustomEvent('myduit:buka-tambah-rekening'))
      } else {
        setSub('rekening')
        setTambahRekeningTertunda(true)
      }
    }
    function onTambahBudget() {
      setSub('budget')
      setModal({ open: true, edit: null })
    }
    window.addEventListener('myduit:budget-add-rekening', onTambahRekening)
    window.addEventListener('myduit:budget-add-budget', onTambahBudget)
    return () => {
      window.removeEventListener('myduit:budget-add-rekening', onTambahRekening)
      window.removeEventListener('myduit:budget-add-budget', onTambahBudget)
    }
  }, [sub])

  // Ringkasan investasi di Rekening menaut ke sub-menu keempat.
  useEffect(() => {
    const handler = () => setSub('investasi')
    window.addEventListener('myduit:buka-investasi', handler)
    return () => window.removeEventListener('myduit:buka-investasi', handler)
  }, [])

  // RekeningPanel baru mount SETELAH sub-tab berganti, jadi event buka modal
  // ditunda sampai sub-tab 'rekening' aktif (kalau tidak, eventnya hilang
  // karena pendengarnya belum terpasang).
  useEffect(() => {
    if (!tambahRekeningTertunda || sub !== 'rekening') return
    setTambahRekeningTertunda(false)
    window.dispatchEvent(new CustomEvent('myduit:buka-tambah-rekening'))
  }, [tambahRekeningTertunda, sub])

  // Hitung agregat budget (mirip dengan yang lama, untuk kirim ke panel kanan)
  const ringkasan = useMemo(() => {
    const terpakaiPerKategori = {}
    // Pemasukan/pengeluaran sejati (kelasArus sama dengan Analisis/
    // Statistik): pinjaman masuk & terima piutang bukan pemasukan bebas
    // alokasi zero-based; bayar utang/beri piutang bukan pengeluaran.
    const arusSejati = ringkasArusSejati(transEnriched, (t) => katById[t.kategoriId] || t.kategoriNama || '')
    const totalPemasukan = arusSejati.pemasukan
    const totalPengeluaran = arusSejati.pengeluaran
    for (const t of transEnriched) {
      const jml = Number(t.jumlah) || 0
      if (t.jenis !== 'pengeluaran') continue
      // Hanya pengeluaran BERKATEGORI yang menagih budget; pindah saldo punya
      // kategoriId '' (falsy) dan tetap terlewati.
      if (t.kategoriId) terpakaiPerKategori[t.kategoriId] = (terpakaiPerKategori[t.kategoriId] || 0) + jml
    }
    // Dedupe defensif per kategoriId agar dokumen ganda tidak menggandakan total budget/terpakai.
    const seenKat = new Set()
    const budgetsUnik = []
    for (const b of budgets) {
      const key = b.kategoriId || b.id
      if (seenKat.has(key)) continue
      seenKat.add(key)
      budgetsUnik.push(b)
    }
    const list = budgetsUnik.map((b) => {
      const terpakai = terpakaiPerKategori[b.kategoriId] || 0
      const limit = Math.max(0, Number(b.limitNominal) || 0)
      const rollover = rolloverPerKategori[b.kategoriId] || 0
      // Tersedia = batas + rollover masuk - terpakai; persen terhadap
      // jatah efektif supaya kartu, panel samping, dan sisa aman konsisten.
      const { jatahEfektif, tersedia, persen, lewat } =
        sisaKategori({ limitNominal: limit, rollover, terpakai })
      const hampirHabis = persen >= 80
      const kategoriNama = b.kategoriNama ?? katById[b.kategoriId] ?? '?'
      return {
        ...b, limitNominal: limit, kategoriNama, terpakai, rollover,
        jatahEfektif, tersedia, persen, hampirHabis, lewat,
      }
    })
    // Hanya pengeluaran pada kategori YANG DIANGGARKAN yang dihitung sebagai
    // pemakaian budget total agar pengeluaran non-budget tidak mendistorsi progres budget.
    const totalTerpakai = list.reduce((s, b) => s + (b.terpakai || 0), 0)
    const zero = hitungZeroBased({ pemasukan: totalPemasukan, list })
    const totalLimit = zero.totalLimit
    const sisa = zero.sisaTersedia
    const persen = zero.jatahEfektif > 0
      ? Math.min(999, Math.round((totalTerpakai / zero.jatahEfektif) * 100))
      : (sisa < 0 ? 100 : 0)
    const akhirBulan = new Date(tahun, bulan + 1, 0).getDate()
    const isBulanIni = tahun === today.getFullYear() && bulan === today.getMonth()
    const isBulanLalu = tahun < today.getFullYear() || (tahun === today.getFullYear() && bulan < today.getMonth())
    const hariBerjalan = isBulanIni ? Math.max(1, today.getDate()) : isBulanLalu ? akhirBulan : 1
    const hariTersisa = isBulanIni ? Math.max(1, akhirBulan - today.getDate() + 1) : isBulanLalu ? 0 : akhirBulan
    const burnPerHari = totalTerpakai > 0 ? Math.round(totalTerpakai / hariBerjalan) : 0
    const hampirHabis = list.filter((b) => b.hampirHabis).map((b) => ({
      kategoriId: b.kategoriId,
      nama: b.kategoriNama,
      terpakai: b.terpakai,
      limit: b.jatahEfektif,
      persen: b.persen,
    }))
    return { totalLimit, totalTerpakai, sisa, persen, lewat: sisa < 0, hariTersisa, burnPerHari, hampirHabis, list, totalPemasukan, totalPengeluaran, zero }
  }, [budgets, transEnriched, katById, tahun, bulan, today, rolloverPerKategori])

  // Emit ringkasan ke panel kanan Budget.
  // TANPA guard `sub === 'budget'`: panel kanan ikut tampil saat sub-tab
  // Rekening (Shell merendernya per TAB), jadi tanpa emit di sini panel
  // menampilkan angka placeholder Rp0 sampai user berpindah sub-tab.
  useEffect(() => {
    kirimRingkasanPanel('myduit:budget-update', uid, {
      totalLimit: ringkasan.zero.jatahEfektif,
      terpakai: ringkasan.totalTerpakai,
      sisa: ringkasan.sisa,
      persen: ringkasan.persen,
      lewat: ringkasan.lewat,
      hariTersisa: ringkasan.hariTersisa,
      burnPerHari: ringkasan.burnPerHari,
      hampirHabis: ringkasan.hampirHabis,
      akunList: akunList.length,
    })
  }, [sub, ringkasan, akunList, uid])

  // Emit ringkasan ke sidebar kiri (Insight Budget) — juga tanpa guard sub-tab
  // karena sidebar kiri dirender per TAB, bukan per sub-tab.
  useEffect(() => {
    const event = new CustomEvent('myduit:sidebar-insight-budget', {
      detail: {
        kategoriTerdikit: ringkasan.hampirHabis[0] || null,
        totalLimit: ringkasan.zero.jatahEfektif,
        totalTerpakai: ringkasan.totalTerpakai,
        persen: ringkasan.persen,
      },
    })
    window.dispatchEvent(event)
  }, [sub, ringkasan])

  // Navigate periode (bulan/tahun), pola sama dengan tab Statistik — retensi 1 tahun
  function navigatePeriode(dir) {
    let b = bulan + dir
    let th = tahun
    if (b < 0) { b = 11; th-- }
    else if (b > 11) { b = 0; th++ }
    // Cegah masa depan & hanya boleh mundur 1 tahun
    if (th > today.getFullYear() || (th === today.getFullYear() && b > today.getMonth())) return
    if (th < today.getFullYear() - 1) return
    setBulan(b)
    setTahun(th)
  }

  const bisaMundur = !(bulan === 0 && tahun === today.getFullYear() - 1)
  const bisaMaju = !(tahun === today.getFullYear() && bulan >= today.getMonth())
  const sectionRef = useRef(null)
  useScrollReveal(sectionRef, [sub, bulan, tahun, ringkasan.list.length, akunList.length, kategoriList.length])

  // Sub-tab Rekening: hero Total Saldo + daftar rekening
  // Sub-tab Budget: navigator + hero Total Budget + daftar budget
  return (
    <section ref={sectionRef} className="view-panel-enter mx-auto max-w-3xl px-4 sm:px-5 pb-2 md:pb-6">
      {/* Header mobile (md:hidden) — logo savings emerald + judul */}
      <header className="flex items-center gap-2 pt-1 pb-2.5 md:hidden">
        <div className="flex min-w-0 items-center gap-2">
        <div className="clay-icon-tile clay-key-primary solid-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white">
          <span className="material-symbols-outlined icon-lg" style={{ fontVariationSettings: "'FILL' 1" }}>savings</span>
        </div>
        <h2 className="brand-title-embossed truncate font-display text-xl font-extrabold leading-tight">
          {sub === 'budget' ? tr('nav_budget') : sub === 'kategori' ? tr('kategori') : sub === 'investasi' ? tr('investasi_judul') : tr('rekening')}
        </h2>
        </div>
        <div className="ml-auto">{indikatorSync}</div>
      </header>

      {/* Sub-tab toggle pill (Rekening | Budget | Kategori) — Tactile Segmented Track */}
      <div className="mb-3">
        <div className="clay-segmented-track subtab-4">
          <button
            type="button"
            onClick={() => setSub('rekening')}
            aria-pressed={sub === 'rekening'}
            className={`clay-segment-item ${sub === 'rekening' ? 'is-active' : ''}`}
          >
            <span className="material-symbols-outlined icon-sm" style={{ fontVariationSettings: sub === 'rekening' ? "'FILL' 1" : "'FILL' 0" }}>wallet</span>
            <span className="subtab-label">{tr('rekening')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSub('budget')}
            aria-pressed={sub === 'budget'}
            className={`clay-segment-item ${sub === 'budget' ? 'is-active' : ''}`}
          >
            <span className="material-symbols-outlined icon-sm" style={{ fontVariationSettings: sub === 'budget' ? "'FILL' 1" : "'FILL' 0" }}>savings</span>
            <span className="subtab-label">{tr('nav_budget')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSub('kategori')}
            aria-pressed={sub === 'kategori'}
            className={`clay-segment-item ${sub === 'kategori' ? 'is-active' : ''}`}
          >
            <span className="material-symbols-outlined icon-sm" style={{ fontVariationSettings: sub === 'kategori' ? "'FILL' 1" : "'FILL' 0" }}>category</span>
            <span className="subtab-label">{tr('kategori')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSub('investasi')}
            aria-pressed={sub === 'investasi'}
            data-subtab="investasi"
            className={`clay-segment-item ${sub === 'investasi' ? 'is-active' : ''}`}
          >
            <span className="material-symbols-outlined icon-sm" style={{ fontVariationSettings: sub === 'investasi' ? "'FILL' 1" : "'FILL' 0" }}>trending_up</span>
            <span className="subtab-label">{tr('investasi_judul')}</span>
          </button>
        </div>
      </div>

      {sub === 'rekening' ? (
        <div key="sub-rekening" className="view-panel-enter">
          <RekeningPanel uid={uid} transBulan={transBulan} />
        </div>
      ) : sub === 'kategori' ? (
        <div key="sub-kategori" className="view-panel-enter">
          <KategoriPanel uid={uid} kategoriList={kategoriList} />
        </div>
      ) : sub === 'investasi' ? (
        <div key="sub-investasi" className="view-panel-enter">
          <InvestasiPanel uid={uid} akunList={akunList} />
        </div>
      ) : (
        <div key="sub-budget" className="view-panel-enter">
          {/* Period Navigator (bulan/tahun) */}
          <div className="mb-3 flex shrink-0 items-center justify-center gap-3">
            <button
              onClick={() => navigatePeriode(-1)}
              disabled={!bisaMundur}
              aria-label={tr('periode_sebelumnya')}
              className="clay-pagination-arrow clay-key-neutral flex h-9 w-9 items-center justify-center rounded-full shrink-0 aspect-square bg-surfaceContainerLowest"
            >
              <span className="material-symbols-outlined icon-md text-slate-600">chevron_left</span>
            </button>
            <span className="min-w-[140px] text-center text-sm font-bold text-slate-800">{labelPeriode(bulan, tahun, tr)}</span>
            <button
              onClick={() => navigatePeriode(1)}
              disabled={!bisaMaju}
              aria-label={tr('periode_berikutnya')}
              className="clay-pagination-arrow clay-key-neutral flex h-9 w-9 items-center justify-center rounded-full shrink-0 aspect-square bg-surfaceContainerLowest"
            >
              <span className="material-symbols-outlined icon-md text-slate-600">chevron_right</span>
            </button>
          </div>

          {/* Total Budget — kartu clay (bukan gradient biru).
              Aksen warna dibawa .hero-blue; teks tetap gelap di atas putih
              supaya kontrasnya terukur dan tidak pernah white-on-white. */}
          <div className="neu-card mb-3 shrink-0 rounded-2xl p-4 bg-[var(--color-neu-bg)]">
            <div className="mb-2 flex items-center gap-2.5">
              <span
                className="material-symbols-outlined icon-md text-info"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                wallet
              </span>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-600 sm:text-sm">
                {tr('total_budget')}
              </p>
            </div>
            <p className="font-mono mb-2 text-2xl font-black tracking-tight text-slate-900 tabular-nums lg:text-3xl brand-title-embossed">
              {formatRupiah(ringkasan.zero.jatahEfektif)}
            </p>
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
              <span>{tr('terpakai')}: {formatRupiah(ringkasan.totalTerpakai)}</span>
              <span className={ringkasan.sisa < 0 ? 'font-bold text-danger' : ''}>{tr('sisa')}: {formatRupiah(ringkasan.sisa)}</span>
            </div>
            <div className="neu-inset mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--color-neu-bg)]">
              <div
                className={`progress-bar-fill h-full rounded-full ${ringkasan.lewat ? 'bg-[var(--color-neu-expense-mid)]' : 'bg-[var(--color-neu-info)]'}`}
                style={{ width: `${Math.min(100, ringkasan.persen)}%` }}
              />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 pt-1">
              <div className="neu-inset rounded-xl p-2.5 min-w-0">
                <p className="text-[10px] font-medium text-slate-500">{tr('pemasukan_bulan_ini')}</p>
                <p className="font-mono truncate text-sm font-black text-primary tabular-nums mt-0.5">
                  {formatRupiah(ringkasan.totalPemasukan)}
                </p>
              </div>
              <div className="neu-inset rounded-xl p-2.5 min-w-0">
                <p className="text-[10px] font-medium text-slate-500">{tr('pengeluaran_bulan_ini')}</p>
                <p className="font-mono truncate text-sm font-black text-danger tabular-nums mt-0.5">
                  {formatRupiah(ringkasan.totalPengeluaran)}
                </p>
              </div>
            </div>
          </div>

          {rolloverGagal && (
            <p role="alert" className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              {tr('rollover_gagal_muat')}
            </p>
          )}
          {/* Zero-based: belum dialokasikan + rollover + jatah efektif */}
          <ZeroBasedPanel zero={ringkasan.zero} />

          {/* Daftar budget */}
          <BudgetPanel
            uid={uid}
            kategoriList={kategoriList}
            budgets={ringkasan.list}
            setModal={setModal}
            hapusTarget={hapusTarget}
            setHapusTarget={setHapusTarget}
          />
        </div>
      )}

      {/* Modal Form Budget */}
      <FormBudgetModal
        open={modal.open}
        edit={modal.edit}
        uid={uid}
        kategoriList={kategoriList}
        existing={ringkasan.list}
        bulan={bulan}
        tahun={tahun}
        onClose={() => setModal({ open: false, edit: null })}
      />
    </section>
  )
}
