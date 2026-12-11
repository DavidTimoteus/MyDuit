import { IS_DEMO_UID, MOCK_PEMBAYARAN_UTANG, MOCK_UTANG } from '../../lib/mockData.js';
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { formatRupiah, tanggalPendek } from '../../lib/format.js'
import { ambilDocsCacheDulu, hapusUtang } from '../../lib/db.js'
import { getFirebase } from '../../lib/firebase.js'
import { useAkunKategori } from '../../lib/useAkunKategori.js'
import { useKursVersi } from '../../lib/useKurs.js'
import { useScrollReveal } from '../../lib/useScrollEffects.js'
import { portalBody } from '../../lib/portal.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { barisKePembayaran, barisKeUtang } from '../../lib/supabaseDb.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'
import { kirimRingkasanPanel } from '../../lib/ringkasanPanel.js'
import { t as tTerjemah, useBahasa } from '../../lib/i18n.js'
import { BayarUtangModal, FormUtangModal } from './UtangModals.jsx'
import UtangMobile from './UtangMobile.jsx'
import LabelJenisUtang from './LabelJenisUtang.jsx'
import { hitungJatuhTempoBulanan, opsiDariUtang, selisihHari } from './cicilan.js'

export { hitungJatuhTempoBulanan, selisihHari } from './cicilan.js'

const FILTERS = [
  { id: 'semua' },
  { id: 'utang' },
  { id: 'piutang' },
  { id: 'aktif' },
  { id: 'lunas' },
  { id: 'terlambat' },
]

function useUtangList(uid) {
  const [list, setList] = useState([])
  useEffect(() => {
    if (!uid) return
    if (IS_DEMO_UID(uid)) {
      const muatDemo = () => setList(MOCK_UTANG.map((u) => ({ ...u, _pembayaran: MOCK_PEMBAYARAN_UTANG.filter((b) => b.utangId === u.id) })));
      muatDemo();
      const acaraDemo = ['myduit:transaksi-added', 'myduit:transaksi-updated', 'myduit:transaksi-deleted'];
      window.addEventListener('myduit:utang-changed', muatDemo);
      acaraDemo.forEach((a) => window.addEventListener(a, muatDemo));
      return () => {
        window.removeEventListener('myduit:utang-changed', muatDemo);
        acaraDemo.forEach((a) => window.removeEventListener(a, muatDemo));
      };
    }
    if (konfigurasiSupabase().aktif) {
      let hidup = true
      const muat = () => Promise.all([daftarBarisLokal('utang', uid), daftarBarisLokal('pembayaran_utang', uid)])
        .then(([utang, bayar]) => {
          if (!hidup) return
          const perUtang = new Map()
          for (const b of bayar.map(barisKePembayaran)) {
            if (!perUtang.has(b.utangId)) perUtang.set(b.utangId, [])
            perUtang.get(b.utangId).push(b)
          }
          setList(utang.map(barisKeUtang).map((u) => {
            const pembayaran = perUtang.get(u.id) || []
            const terakhirBayar = pembayaran.reduce(
              (maks, b) => (b.tanggal && b.tanggal > maks ? b.tanggal : maks), '')
            return { ...u, terakhirBayar: terakhirBayar || undefined, _pembayaran: pembayaran }
          }))
        })
        .catch(() => { if (hidup) setList([]) })
      muat()
      window.addEventListener('myduit:data-lokal-berubah', muat)
      return () => { hidup = false; window.removeEventListener('myduit:data-lokal-berubah', muat) }
    }
    const { db } = getFirebase()
    const q = query(
      collection(db, 'users', uid, 'utang'),
      where('deleted', '==', false),
      orderBy('createdAt', 'desc'),
    )
    // Riwayat pembayaran ikut dimuat: tempo cicilan dihitung dari alokasi
    // pembayaran ke periode bulanan (bayar 2x bulan ini = bulan ini + depan
    // lunas), bukan hanya dari tanggal terakhirBayar.
    const qBayar = query(
      collection(db, 'users', uid, 'pembayaranUtang'),
      where('deleted', '==', false),
    )
    let utangDocs = null
    let bayarDocs = []
    const gabung = () => {
      if (!utangDocs) return
      const perUtang = new Map()
      for (const b of bayarDocs) {
        if (!perUtang.has(b.utangId)) perUtang.set(b.utangId, [])
        perUtang.get(b.utangId).push(b)
      }
      setList(utangDocs.map((u) => ({ ...u, _pembayaran: perUtang.get(u.id) || [] })))
    }
    const unsubUtang = onSnapshot(
      q,
      (snap) => { utangDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() })); gabung() },
      () => setList([]),
    )
    // Pembayaran cache-first: riwayat tidak butuh realtime, listener utang
    // yang kecil tetap live. Muat ulang saat transaksi berubah di perangkat ini.
    let hidup = true
    const muatBayar = () => ambilDocsCacheDulu(qBayar)
      .then((snap) => { if (hidup) { bayarDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() })); gabung() } })
      .catch(() => { if (hidup) { bayarDocs = []; gabung() } })
    muatBayar()
    const acara = ['myduit:transaksi-added', 'myduit:transaksi-updated', 'myduit:transaksi-deleted']
    acara.forEach((a) => window.addEventListener(a, muatBayar))
    return () => { hidup = false; unsubUtang(); acara.forEach((a) => window.removeEventListener(a, muatBayar)) }
  }, [uid])
  return list
}

function infoJatuhTempo(iso, tipe, terakhirBayar, nowRef = new Date(), precomputedHari, tr = tTerjemah, opsi = {}) {
  if (!iso) return { teks: tr('tanpa_jatuh_tempo'), cls: 'text-slate-500', hari: null }
  const d = precomputedHari !== undefined ? precomputedHari : selisihHari(iso, tipe, terakhirBayar, nowRef, opsi)
  const tglRef = new Date(`${iso}T00:00:00`)
  const hariTgl = !isNaN(tglRef.getTime()) ? tglRef.getDate() : ''

  if (tipe === 'Cicilan') {
    const info = hitungJatuhTempoBulanan(iso, terakhirBayar, nowRef, opsi)
    if (info?.sudahBayarBulanIni) {
      const now = new Date(nowRef)
      const ymKini = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      if (info.lunasSampai && info.lunasSampai > ymKini) {
        const t = info.target
        const tanggalTempo = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
        return { teks: tr('lunas_sampai_tempo', { sampai: info.lunasSampai, tanggal: tanggalTempo, d }), cls: 'text-incomeText font-bold', hari: d }
      }
      return { teks: tr('bulan_ini_lunas_tempo', { hari: hariTgl, d }), cls: 'text-incomeText font-bold', hari: d }
    }
    const awalan = tr('tempo_tgl', { hari: hariTgl })
    if (d < 0) return { teks: `${awalan} · ${tr('telat_n_hari', { n: -d })}`, cls: 'text-expenseText font-bold', hari: d }
    if (d === 0) return { teks: `${awalan} · ${tr('hari_ini_penuh')}`, cls: 'text-expenseText font-bold', hari: d }
    if (d <= 7) return { teks: `${awalan} · ${tr('h_min', { n: d })}`, cls: 'text-warning font-bold', hari: d }
    return { teks: `${awalan} · ${tr('n_hari_lagi', { n: d })}`, cls: 'text-slate-500', hari: d }
  }

  const awalan = tanggalPendek(iso)
  if (d < 0) return { teks: `${awalan} · ${tr('telat_n_hari', { n: -d })}`, cls: 'text-expenseText font-bold', hari: d }
  if (d === 0) return { teks: `${awalan} · ${tr('hari_ini_penuh')}`, cls: 'text-expenseText font-bold', hari: d }
  if (d <= 7) return { teks: `${awalan} · ${tr('h_min', { n: d })}`, cls: 'text-warning font-bold', hari: d }
  return { teks: `${awalan} · ${tr('n_hari_lagi', { n: d })}`, cls: 'text-slate-500', hari: d }
}

export function cekLunasUtang(t) {
  if (!t) return false
  return String(t.status || '').trim().toLowerCase() === 'lunas' || (Number(t.sisa) || 0) <= 0
}

/**
 * Pre-komputasi metadata status/jatuh tempo utang & cicilan 1× per item (O(N))
 * agar filter, sort O(N log N), dan render kartu tidak mengulang Date math ratusan kali.
 */
export function perkayaUtangList(list, nowRef = new Date(), tr = tTerjemah) {
  const now = new Date(nowRef)
  now.setHours(0, 0, 0, 0)
  return (list || []).map((t) => {
    const lunas = cekLunasUtang(t)
    if (lunas) {
      return {
        ...t,
        _lunas: true,
        _hari: null,
        _jatuh: { teks: tr('sudah_lunas'), cls: 'text-slate-500', hari: null },
      }
    }
    const opsi = opsiDariUtang(t)
    const hari = selisihHari(t.tglJatuhTempo, t.tipe, t.terakhirBayar, now, opsi)
    const jatuh = infoJatuhTempo(t.tglJatuhTempo, t.tipe, t.terakhirBayar, now, hari, tr, opsi)
    return {
      ...t,
      _lunas: false,
      _hari: hari,
      _jatuh: jatuh,
    }
  })
}

export function filterDanUrutUtang(enrichedList, filter = 'semua', sembunyiLunas = false) {
  let tampil = enrichedList || []
  // Sembunyikan lunas hanya di Semua/Utang/Piutang; filter Lunas tetap menampilkan.
  if (sembunyiLunas && ['semua', 'utang', 'piutang'].includes(filter)) tampil = tampil.filter((t) => !t._lunas)
  if (filter === 'utang') tampil = tampil.filter((t) => t.arah !== 'piutang')
  else if (filter === 'piutang') tampil = tampil.filter((t) => t.arah === 'piutang')
  else if (filter === 'aktif') tampil = tampil.filter((t) => !t._lunas)
  else if (filter === 'lunas') tampil = tampil.filter((t) => t._lunas)
  else if (filter === 'terlambat') tampil = tampil.filter((t) => !t._lunas && t._hari !== null && t._hari < 0)

  const bobot = (t) => {
    if (t._lunas) return 3
    if (t._hari === null || t._hari === undefined) return 2
    if (t._hari < 0) return 0
    return 1
  }

  return [...tampil].sort((a, b) => {
    const ba = bobot(a), bb = bobot(b)
    if (ba !== bb) return ba - bb
    const ha = a._hari, hb = b._hari
    if (ha !== null && hb !== null && ha !== hb) return ha - hb
    if (ha !== null && hb === null) return -1
    if (ha === null && hb !== null) return 1
    return (b.sisa || 0) - (a.sisa || 0)
  })
}

export function hitungRingkasanUtang(listEnriched) {
  let totalSisa=0,totalAwal=0,cicilanAktif=0,lunasCount=0,totalLunasNominal=0,totalCicilanPerBulan=0
  let piutangSisa=0,piutangAktifCount=0,piutangLunasCount=0
  const aktif=[]
  for (const t of listEnriched||[]) {
    const tot=Math.max(0,Number(t.total)||0), sisa=Math.max(0,Number(t.sisa)||0)
    if (t.arah==='piutang') { if(t._lunas) piutangLunasCount++; else {piutangSisa+=sisa;piutangAktifCount++} continue }
    totalAwal+=tot
    if(t._lunas){lunasCount++;totalLunasNominal+=tot}else{totalSisa+=sisa;aktif.push(t);if(t.tipe==='Cicilan'){cicilanAktif++;totalCicilanPerBulan+=Math.max(0,Number(t.cicilanPerBulan)||0)}}
  }
  const terbayar=Math.max(0,totalAwal-totalSisa)
  return {totalSisa,totalAwal,terbayar,persenLunas:totalAwal>0?Math.min(100,Math.round(terbayar/totalAwal*100)):0,cicilanAktif,lunasCount,totalLunasNominal,aktifCount:aktif.length,totalCicilanPerBulan,rataPerBulan:cicilanAktif?Math.round(totalCicilanPerBulan/cicilanAktif):0,piutangSisa,piutangAktifCount,piutangLunasCount,jatuhTempo:aktif.filter(t=>t.tglJatuhTempo&&t._hari!==null).map(t=>({id:t.id,nama:t.namaPihak,sisa:Math.max(0,Number(t.sisa)||0),hari:t._hari})).sort((a,b)=>a.hari-b.hari),aktif}
}

export const KartuUtang = memo(function KartuUtang({ t, currencyTag: _currencyTag, onBayar, onLunasin, onEdit, onHapus }) {
  const { t: tr } = useBahasa()
  const lunas = t._lunas !== undefined ? t._lunas : cekLunasUtang(t)
  const totalUtang = Math.max(0, Number(t.total) || 0)
  const sisaUtang = lunas ? 0 : Math.max(0, Number(t.sisa) || 0)
  const terbayar = Math.max(0, totalUtang - sisaUtang)
  const persen = totalUtang > 0 ? Math.min(100, Math.round((terbayar / totalUtang) * 100)) : 0
  const hari = lunas ? null : (t._hari !== undefined ? t._hari : selisihHari(t.tglJatuhTempo, t.tipe, t.terakhirBayar, new Date(), opsiDariUtang(t)))
  const terlambat = hari !== null && hari < 0
  const mendekati = hari !== null && hari >= 0 && hari <= 7
  const jatuh = lunas
    ? { teks: tr('sudah_lunas'), cls: 'text-slate-500' }
    : (t._jatuh || infoJatuhTempo(t.tglJatuhTempo, t.tipe, t.terakhirBayar, new Date(), undefined, tr, opsiDariUtang(t)))

  const piutang = t.arah === 'piutang'
  const labelStatus = lunas ? tr('lunas') : terlambat ? tr('terlambat') : mendekati ? tr('segera') : tr('aktif')
  const badgeCls = lunas
    ? 'solid-primary text-white'
    : terlambat
      ? 'text-danger bg-red-50'
      : mendekati
        ? 'text-warning bg-amber-50'
        : 'text-info bg-blue-50'

  return (
    <div
      data-reveal=""
      className={`neu-card relative flex h-full flex-col rounded-2xl bg-[#E5E5E5] p-5 ${lunas ? 'is-lunas' : ''}`}
    >
      {/* Header: nama + badge status + edit/hapus, satu baris sejajar */}
      <div className="flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-[15px] font-extrabold leading-snug text-slate-800" title={t.namaPihak}>{t.namaPihak}</p>
        <span className={`neu-chip inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${badgeCls}`}>
          {lunas && <span className="material-symbols-outlined text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>}
          {labelStatus}
        </span>
        <button onClick={() => onEdit?.(t)} aria-label={tr(piutang ? 'edit_piutang_aria' : 'edit_utang_aria')} className="neu-btn flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-xl bg-[#E5E5E5] text-slate-600 transition-[color,transform,box-shadow] duration-150 hover:text-slate-900 active:scale-95">
          <span className="material-symbols-outlined icon-xs">edit</span>
        </button>
        <button onClick={() => onHapus?.(t)} aria-label={tr(piutang ? 'hapus_piutang_aria' : 'hapus_utang_aria')} className="neu-btn flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-xl bg-[#E5E5E5] text-slate-600 transition-[color,transform,box-shadow] duration-150 hover:text-danger active:scale-95">
          <span className="material-symbols-outlined icon-xs">delete</span>
        </button>
      </div>
      <p className="mt-1.5 flex min-w-0 items-center gap-2">
        <LabelJenisUtang t={t} />
        {t.tipe === 'Cicilan' && t.cicilanPerBulan > 0 && (
          <span className="truncate text-[11px] font-semibold text-slate-600">{formatRupiah(t.cicilanPerBulan)}{tr('per_bulan_singkat')}</span>
        )}
      </p>

      {/* Sisa utang */}
      <div className="mt-4">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr(piutang ? 'sisa_piutang' : 'sisa_utang')}</p>
        <p className={`mt-0.5 whitespace-nowrap font-mono text-2xl font-black leading-none tracking-tight tabular-nums ${lunas ? 'text-primary' : 'text-slate-800'}`}>
          {formatRupiah(sisaUtang)}
        </p>
        <p className="mt-1 whitespace-nowrap text-[11px] font-semibold text-slate-500">{tr('dari')} {formatRupiah(totalUtang)}</p>
      </div>

      {/* Progres */}
      <div className="mt-4">
        <div className="neu-inset h-1.5 w-full overflow-hidden rounded-full bg-[#E5E5E5]">
          <div
            className={`progress-bar-fill h-full w-full rounded-full ${lunas ? 'bg-[#36AE7C]' : terlambat ? 'bg-red-500' : 'bg-blue-500'}`}
            style={{ transform: `scaleX(${Math.min(1, Math.max(0, persen / 100))}` }}
          />
        </div>
        <p className="mt-1.5 truncate text-[11px] font-medium text-slate-500">{tr(piutang ? 'diterima_nominal' : 'terbayar_nominal', { nominal: formatRupiah(terbayar), persen })}{t.tipe === 'Cicilan' && !lunas ? ` · ${tr('sisa_persen_lunas', { persen: 100 - persen })}` : ''}</p>
      </div>

      {/* Footer: tempo kiri, tombol kanan — selalu di dasar, sama tinggi semua kartu */}
      <div className="mt-auto flex min-h-9 items-center justify-between gap-2 pt-4">
        <span className={`inline-flex min-w-0 items-center gap-0.5 truncate text-[11px] font-bold ${lunas ? 'text-primary' : jatuh.cls}`}>
          {terlambat && <span className="material-symbols-outlined icon-xs shrink-0">error</span>}
          {lunas && <span className="material-symbols-outlined shrink-0 text-[13px]" style={{ fontVariationSettings: "'FILL' 1" }}>task_alt</span>}
          <span className="truncate">{lunas ? tr('sudah_lunas') : jatuh.teks}</span>
        </span>
        {!lunas && (
          <div className="flex shrink-0 items-center gap-2">
            <button onClick={() => onLunasin?.(t)} className="neu-btn h-9 whitespace-nowrap rounded-xl bg-[#E5E5E5] px-3.5 text-xs font-bold text-slate-700 transition-[color,transform,box-shadow] duration-150 active:scale-95">{tr(piutang ? 'terima_pelunasan' : t.tipe === 'Cicilan' ? 'lunasi_cicilan' : 'lunasin')}</button>
            <button onClick={() => onBayar?.(t)} className="neu-btn-primary solid-primary h-9 whitespace-nowrap rounded-xl px-4 text-xs font-bold text-white transition-[transform,box-shadow,filter] duration-150 active:scale-95">{tr(piutang ? 'terima' : t.tipe === 'Cicilan' ? 'bayar_cicilan' : 'bayar')}</button>
          </div>
        )}
      </div>
    </div>
  )
})

export default function UtangView({ user }) {
  const { t: tr, bahasa } = useBahasa()
  // `tr` dari useBahasa() dibuat ulang tiap render; turunkan fungsi stabil yang
  // hanya berubah saat bahasa berubah supaya useMemo/effect tidak jalan sia-sia.
  const trStabil = useMemo(() => (kunci, params) => tTerjemah(kunci, params, bahasa), [bahasa])
  const uid = user.uid
  const list = useUtangList(uid)
  const { akunList } = useAkunKategori(uid)
  const [filter, setFilter] = useState('semua')
  const [sembunyiLunas, setSembunyiLunas] = useState(() => { try { return localStorage.getItem('myduit:sembunyi-lunas') === '1' } catch { return false } })
  const ubahSembunyiLunas = (v) => { setSembunyiLunas(v); try { localStorage.setItem('myduit:sembunyi-lunas', v ? '1' : '0') } catch { /* abaikan */ } }
  const kursVer = useKursVersi()
  const [formModal, setFormModal] = useState({ open: false, edit: null, mode: 'utang' })

  // Listen event dari FAB bottom nav (Tambah Utang)
  useEffect(() => {
    const handler = () => setFormModal({ open: true, edit: null, mode: 'utang' })
    window.addEventListener('myduit:buka-tambah-utang', handler)
    return () => window.removeEventListener('myduit:buka-tambah-utang', handler)
  }, [])
  const [bayarModal, setBayarModal] = useState({ open: false, utang: null, lunasin: false })
  const [hapusTarget, setHapusTarget] = useState(null)

  // Event dari panel kanan Aksi Cepat
  useEffect(() => {
    function onAdd(e) {
      setFormModal({ open: true, edit: null, mode: e.detail?.mode ?? 'utang' })
    }
    window.addEventListener('myduit:utang-add', onAdd)
    return () => window.removeEventListener('myduit:utang-add', onAdd)
  }, [])

  const listEnriched = useMemo(() => perkayaUtangList(list, undefined, trStabil), [list, trStabil])
  const terurut = useMemo(() => filterDanUrutUtang(listEnriched, filter, sembunyiLunas), [listEnriched, filter, sembunyiLunas])

  const ringkasan = useMemo(() => hitungRingkasanUtang(listEnriched), [listEnriched])

  // Emit ke sidebar kanan + sidebar kiri
  useEffect(() => {
    kirimRingkasanPanel('myduit:utang-update', uid, ringkasan)

    // Perkiraan Bebas Utang (formula GAS): totalSisa / totalCicilanPerBulan
    let bulanEstimasi
    let perkiraan
    if (ringkasan.aktifCount === 0) {
      perkiraan = trStabil('perkiraan_tidak_ada')
    } else if (ringkasan.totalCicilanPerBulan > 0) {
      bulanEstimasi = Math.max(1, Math.ceil(ringkasan.totalSisa / ringkasan.totalCicilanPerBulan))
      const d = new Date()
      d.setMonth(d.getMonth() + bulanEstimasi)
      perkiraan = `≈ ${d.toLocaleString(bahasa === 'en' ? 'en-US' : 'id-ID', { month: 'long', year: 'numeric' })}`
    } else {
      perkiraan = trStabil('perkiraan_butuh_cicilan')
    }
    const terbesar = ringkasan.aktif.slice().sort((a, b) => (b.sisa || 0) - (a.sisa || 0))[0] || null
    window.dispatchEvent(new CustomEvent('myduit:sidebar-utang-update', {
      detail: {
        bulanEstimasi,
        perkiraan,
        terbesar: terbesar ? { nama: terbesar.namaPihak, sisa: terbesar.sisa || 0, jatuh: terbesar.tglJatuhTempo } : null,
      },
    }))
  }, [ringkasan, trStabil, uid, bahasa])

  async function konfirmHapus() {
    if (!hapusTarget) return
    const target = hapusTarget
    setHapusTarget(null)
    try {
      await hapusUtang(uid, target.id)
    } catch (e) {
      console.warn('[utang-hapus] gagal:', e?.message ?? e)
      window.dispatchEvent(new CustomEvent('myduit:toast', { detail: { type: 'error', msg: tr('gagal_hapus_utang') } }))
    }
  }

  // Aksi bersama untuk kartu desktop maupun mobile — stabil lewat useMemo
  // agar memo(KartuUtang) & memo(KartuUtangMobile) tidak re-render sia-sia.
  const aksiKartu = useMemo(() => ({
    onBayar: (t) => setBayarModal({ open: true, utang: t, lunasin: false }),
    onLunasin: (t) => setBayarModal({ open: true, utang: t, lunasin: true }),
    onEdit: (t) => setFormModal({ open: true, edit: t, mode: t.tipe === 'Cicilan' ? 'cicilan' : 'utang' }),
    onHapus: (t) => setHapusTarget(t),
  }), [])
  const desktopSectionRef = useRef(null)
  useScrollReveal(desktopSectionRef, [filter, terurut.length])

  return (
    <>
      {/* ===== TAMPILAN MOBILE (dipisah, pakai pager 1 kartu/halaman) =====
          Desain berbeda dari desktop dengan sengaja: di mobile layar sempit,
          jadi daftar memakai penggal supaya seluruh layar pas tanpa scroll. */}
      <UtangMobile
        ringkasan={ringkasan}
        terurut={terurut}
        filter={filter}
        setFilter={setFilter}
        sembunyiLunas={sembunyiLunas}
        setSembunyiLunas={ubahSembunyiLunas}
        onBayar={aksiKartu.onBayar}
        onLunasin={aksiKartu.onLunasin}
        onEdit={aksiKartu.onEdit}
        onHapus={aksiKartu.onHapus}
      />

      {/* ===== TAMPILAN DESKTOP (grid 2 kolom, semua kartu tampil) ===== */}
      <section ref={desktopSectionRef} className="view-panel-enter mx-auto hidden max-w-3xl px-5 pb-20 pt-4 md:block">
      {/* Aksi utama selalu terlihat di desktop. Panel kanan hanya tampil xl,
          jadi mengandalkan panel itu membuat Utang/Piutang tidak bisa dibuat
          pada lebar web 768-1279px. */}
      <div className="mb-4 flex flex-wrap justify-end gap-2 xl:hidden">
        <button type="button" onClick={() => setFormModal({ open: true, edit: null, mode: 'utang' })} className="neu-btn min-h-11 rounded-xl bg-[#E5E5E5] px-4 text-xs font-bold text-danger">
          + {tr('tambah_utang')}
        </button>
        <button type="button" onClick={() => setFormModal({ open: true, edit: null, mode: 'cicilan' })} className="neu-btn min-h-11 rounded-xl bg-[#E5E5E5] px-4 text-xs font-bold text-danger">
          + {tr('tambah_cicilan')}
        </button>
        <button type="button" onClick={() => setFormModal({ open: true, edit: null, mode: 'piutang' })} className="neu-btn min-h-11 rounded-xl bg-[#E5E5E5] px-4 text-xs font-bold text-primary">
          + {tr('tambah_piutang')}
        </button>
      </div>
      {/* Ringkasan 3 kartu (desktop) */}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div data-reveal="" className="neu-card rounded-2xl p-4 bg-[#E5E5E5]">
          <div className="mb-2 flex items-center justify-between"><div className="flex items-center gap-2"><div className="clay-icon-tile flex h-8 w-8 items-center justify-center rounded-xl bg-[#E5E5E5] text-danger"><span className="material-symbols-outlined icon-md" style={{ fontVariationSettings: "'FILL' 1" }}>receipt_long</span></div><p className="text-xs font-bold uppercase tracking-wider text-slate-600">{tr('total_utang')}</p></div><span className="neu-inset text-[10px] font-bold px-2 py-0.5 rounded-full text-danger bg-[#E5E5E5]">{tr('item_aktif_count', { n: ringkasan.aktifCount })}</span></div>
          <p className="font-mono text-xl font-black tracking-tight text-danger tabular-nums lg:text-2xl mt-1">{formatRupiah(ringkasan.totalSisa)}</p>

        </div>
        <div data-reveal="" className="neu-card rounded-2xl p-4 bg-[#E5E5E5]">
          <div className="mb-2 flex items-center justify-between"><div className="flex items-center gap-2"><div className="clay-icon-tile flex h-8 w-8 items-center justify-center rounded-xl bg-[#E5E5E5] text-primary"><span className="material-symbols-outlined icon-md" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span></div><p className="text-xs font-bold uppercase tracking-wider text-slate-600">{tr('lunas')}</p></div><span className="neu-inset text-[10px] font-bold px-2 py-0.5 rounded-full text-primary bg-[#E5E5E5]">{tr('item_lunas_count', { n: ringkasan.lunasCount })}</span></div>
          <p className="font-mono text-xl font-black tracking-tight text-primary tabular-nums lg:text-2xl mt-1">{formatRupiah(ringkasan.totalLunasNominal)}</p>

        </div>
        <div data-reveal="" className="neu-card rounded-2xl p-4 bg-[#E5E5E5]">
          <div className="mb-2 flex items-center justify-between"><div className="flex items-center gap-2"><div className="clay-icon-tile flex h-8 w-8 items-center justify-center rounded-xl bg-[#E5E5E5] text-info"><span className="material-symbols-outlined icon-md" style={{ fontVariationSettings: "'FILL' 1" }}>schedule</span></div><p className="text-xs font-bold uppercase tracking-wider text-slate-600">{tr('cicilan_aktif')}</p></div><span className="neu-inset text-[10px] font-bold px-2 py-0.5 rounded-full text-info bg-[#E5E5E5]">{formatRupiah(ringkasan.totalCicilanPerBulan)}{tr('per_bulan_singkat')}</span></div>
          <p className="font-mono text-xl font-black tracking-tight text-info tabular-nums lg:text-2xl mt-1">{ringkasan.cicilanAktif}</p>

        </div>
      </div>

      <div className="neu-card mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#E5E5E5] px-4 py-3">
        <span className="text-xs font-bold uppercase tracking-wider text-primary">{tr('total_piutang')}</span>
        <span className="font-mono text-lg font-black text-primary">{formatRupiah(ringkasan.piutangSisa)}</span>
        <span className="text-[11px] font-bold text-slate-500">{tr('item_aktif_count', { n: ringkasan.piutangAktifCount })}</span>
      </div>
      {/* Filter desktop + mobile */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => {
          const active = filter === f.id
          return (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`h-8.5 px-3.5 text-xs font-bold rounded-xl transition-[color,transform,box-shadow] duration-150 ${active ? 'neu-well' : 'neu-btn bg-[#E5E5E5] hover:brightness-95 active:scale-95'}`}
             
            >
              <span className={({ aktif: 'text-[#145E7A]', lunas: 'text-[#1E6B48]', terlambat: 'text-[#A92E2E]' }[f.id] || (active ? 'text-[#1E6B48]' : 'text-slate-600'))}>{tr(f.id)}</span>
            </button>
          )
        })}
      </div>

      <label className="mb-4 flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
        <input type="checkbox" checked={sembunyiLunas} onChange={(e) => ubahSembunyiLunas(e.target.checked)} className="shrink-0" />
        {tr('sembunyikan_lunas')}
      </label>
      {/* Daftar utang (desktop): 2 kolom. Tampilan mobile ada di
          UtangMobile.jsx — sengaja dipisah karena di mobile memakai pager
          satu-kartu-per-halaman agar seluruh layar pas tanpa scroll. */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {terurut.length === 0 ? (
          <div className="clay-card-soft flex flex-col items-center px-6 py-14 text-center col-span-2">
            <span className="material-symbols-outlined mb-2 text-5xl text-primary/30">payments</span>
            <p className="text-sm font-bold text-slate-700">{tr(filter === 'piutang' ? 'belum_ada_piutang' : 'belum_ada_utang')}</p>
            <p className="mt-1 text-xs text-slate-500">{tr('utang_empty_desc')}</p>
          </div>
        ) : (
          terurut.map((t) => (
            <KartuUtang
              key={t.id}
              t={t}
              currencyTag={kursVer}
              onBayar={aksiKartu.onBayar}
              onLunasin={aksiKartu.onLunasin}
              onEdit={aksiKartu.onEdit}
              onHapus={aksiKartu.onHapus}
            />
          ))
        )}
      </div>
    </section>

      {/* Modal & dialog dipakai BERSAMA oleh tampilan mobile dan desktop,
          jadi letaknya di luar <section> desktop. */}
      <FormUtangModal
        key={`utang-form-${formModal.open ? formModal.edit?.id ?? formModal.mode : 'closed'}`}
        open={formModal.open}
        edit={formModal.edit}
        mode={formModal.mode}
        uid={uid}
        akunList={akunList}
        onClose={() => setFormModal({ open: false, edit: null, mode: 'utang' })}
      />
      <BayarUtangModal
        key={`utang-bayar-${bayarModal.open ? bayarModal.utang?.id ?? 'open' : 'closed'}`}
        open={bayarModal.open}
        utang={bayarModal.utang}
        lunasin={bayarModal.lunasin}
        uid={uid}
        akunList={akunList}
        onClose={() => setBayarModal({ open: false, utang: null, lunasin: false })}
      />

      {hapusTarget && portalBody(
        <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={() => setHapusTarget(null)}>
          <div className="neu-card w-full max-w-xs rounded-3xl bg-[#E5E5E5] p-5 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl neu-inset text-danger">
              <span className="material-symbols-outlined text-3xl">delete</span>
            </div>
            <p className="mt-3 text-sm font-extrabold text-slate-800">{tr('hapus_utang_konfirm', { nama: hapusTarget.namaPihak })}</p>
            <p className="mt-1 text-xs text-slate-500">{tr('riwayat_pembayaran_tetap')}</p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button onClick={() => setHapusTarget(null)} className="neu-btn btn-md text-xs font-bold text-slate-700 bg-[#E5E5E5] rounded-xl active:scale-95">{tr('batal')}</button>
              <button onClick={konfirmHapus} className="neu-btn-danger btn-md text-xs font-bold rounded-xl active:scale-95">{tr('hapus')}</button>
            </div>
          </div>
        </div>,
      )}
    </>
  )
}
