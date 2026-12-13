import { useEffect, useMemo, useState } from 'react'
import { collection, limit as fbLimit, orderBy, query, where } from 'firebase/firestore'
import { IS_DEMO_UID, MOCK_TRANSAKSI } from '../../lib/mockData.js'
import { BATAS_DOKUMEN_QUERY, ambilDocsCacheDulu } from '../../lib/db.js'
import { getFirebase } from '../../lib/firebase.js'
import { formatRupiah, tanggalPendek } from '../../lib/format.js'
import { useBahasa } from '../../lib/i18n.js'
import { useAkunKategori } from '../../lib/useAkunKategori.js'
import { ambilTransaksiBudgetBulan } from './dataBudget.js'
import { useBudgetBulan } from './useBudgetBulan.js'
import { useRolloverMasuk } from './useRollover.js'
import { hitungSisaAman } from './sisaAman.js'
import { useUtangList } from '../utang/useUtangList.js'
import LabelJenisUtang from '../utang/LabelJenisUtang.jsx'

// Panel "Sisa Aman Belanja" di layar Rekening: satu angka aman belanja
// bulan ini + jatah aman harian + strip tagihan terdekat. Definisi persis
// ada di sisaAman.js dan ditampilkan apa adanya di UI; rincian komponen
// bisa dibuka agar angkanya bisa diaudit. Data dimuat sendiri untuk bulan
// BERJALAN (bukan periode yang sedang dipilih di sub-tab Anggaran).

function rangeBulanIni(now) {
  const awal = new Date(now.getFullYear(), now.getMonth(), 1)
  const akhir = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  const f = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { start: f(awal), end: f(akhir) }
}

function useTransaksiBulanIni(uid, range) {
  const [list, setList] = useState([])
  useEffect(() => {
    if (!uid) return
    if (IS_DEMO_UID(uid)) {
      setList(MOCK_TRANSAKSI.filter((t) => !t.deleted && t.tanggal >= range.start && t.tanggal <= range.end))
      return
    }
    let hidup = true
    const muat = async () => {
      try {
        const lokal = await ambilTransaksiBudgetBulan(uid, {
          start: range.start, end: range.end, batas: BATAS_DOKUMEN_QUERY,
        })
        if (lokal) {
          if (hidup) setList(lokal)
          return
        }
        const { db } = getFirebase()
        const q = query(
          collection(db, 'users', uid, 'transaksi'),
          where('deleted', '==', false),
          where('tanggal', '>=', range.start),
          where('tanggal', '<=', range.end),
          orderBy('tanggal', 'desc'),
          fbLimit(BATAS_DOKUMEN_QUERY),
        )
        const snap = await ambilDocsCacheDulu(q)
        if (hidup) setList(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
      } catch {
        if (hidup) setList([])
      }
    }
    muat()
    const acara = ['myduit:transaksi-added', 'myduit:transaksi-updated', 'myduit:transaksi-deleted', 'myduit:data-lokal-berubah']
    acara.forEach((a) => window.addEventListener(a, muat))
    return () => { hidup = false; acara.forEach((a) => window.removeEventListener(a, muat)) }
  }, [uid, range.start, range.end])
  return list
}

function teksTempo(entri, tr) {
  if (entri.tanpaTempo) return tr('tanpa_jatuh_tempo')
  const tgl = tanggalPendek(entri.tanggal)
  if (entri.hari < 0) return `${tgl} · ${tr('telat_n_hari', { n: -entri.hari })}`
  if (entri.hari === 0) return `${tgl} · ${tr('hari_ini_penuh')}`
  return `${tgl} · ${tr('n_hari_lagi', { n: entri.hari })}`
}

function BarisTagihan({ entri, tr }) {
  return (
    <li className="flex items-center gap-2.5 py-1.5 min-w-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 min-w-0">
          <LabelJenisUtang t={entri} />
          <span className="truncate text-sm font-bold text-slate-800">{entri.nama}</span>
        </div>
        <p className={`mt-0.5 flex items-center gap-1 text-[11px] font-medium ${entri.lewatTempo ? 'text-expenseText font-bold' : 'text-slate-500'}`}>
          {entri.lewatTempo && (
            <span className="material-symbols-outlined icon-xs" aria-hidden="true">warning</span>
          )}
          <span>{teksTempo(entri, tr)}</span>
        </p>
      </div>
      <div className="shrink-0 text-left min-[480px]:text-right">
        <p className="font-mono text-sm font-black text-slate-900 tabular-nums">{formatRupiah(entri.nominal)}</p>
        {entri.sisa !== entri.nominal && (
          <p className="text-[11px] font-medium text-slate-500">
            {tr('sisa_tagihan', { nominal: formatRupiah(entri.sisa) })}
          </p>
        )}
      </div>
    </li>
  )
}

export default function SisaAmanPanel({ uid, akunList: akunProp }) {
  const { t: tr } = useBahasa()
  const now = useMemo(() => new Date(), [])
  const range = useMemo(() => rangeBulanIni(now), [now])
  const { akunList: akunHook, kategoriList } = useAkunKategori(uid)
  const akunList = akunProp || akunHook
  const budgets = useBudgetBulan(uid, now.getMonth(), now.getFullYear())
  const { perKategori: rolloverPerKategori, gagal: rolloverGagal } = useRolloverMasuk(uid, now.getMonth(), now.getFullYear())
  const transaksiBulan = useTransaksiBulanIni(uid, range)
  const utangList = useUtangList(uid)
  const [rincianBuka, setRincianBuka] = useState(false)

  const hasil = useMemo(
    () => hitungSisaAman({ akunList, utangList, budgets, rolloverPerKategori, transaksiBulan, kategoriList, now }),
    [akunList, utangList, budgets, rolloverPerKategori, transaksiBulan, kategoriList, now],
  )
  const minus = hasil.sisaAman < 0

  return (
    <section
      aria-label={tr('sisa_aman_judul')}
      data-sisa-aman={hasil.sisaAman}
      className="neu-card mt-2.5 rounded-2xl p-3.5 md:p-4 bg-[var(--color-neu-bg)]"
    >
      <div className="flex flex-col gap-2 min-[480px]:flex-row min-[480px]:items-start min-[480px]:justify-between min-[480px]:gap-3">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2">
            <span className="material-symbols-outlined icon-md text-primary" style={{ fontVariationSettings: "'FILL' 1" }} aria-hidden="true">
              savings
            </span>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 sm:text-sm">
              {tr('sisa_aman_judul')}
            </h3>
          </div>
          <p className={`font-mono text-xl font-black tracking-tight tabular-nums md:text-2xl brand-title-embossed ${minus ? 'text-expenseText' : 'text-slate-900'}`}>
            {minus ? `−${formatRupiah(Math.abs(hasil.sisaAman))}` : formatRupiah(hasil.sisaAman)}
          </p>
        </div>
        <div className="shrink-0 text-left min-[480px]:text-right">
          <p className="flex items-center justify-start min-[480px]:justify-end gap-1 text-[11px] font-medium text-slate-500">
            <span className="material-symbols-outlined icon-xs" aria-hidden="true">today</span>
            {tr('jatah_aman_harian')}
          </p>
          <p className="font-mono text-base font-black text-primary tabular-nums mt-0.5" data-jatah-harian={hasil.jatahHarian}>
            {tr('jatah_aman_per_hari', { nominal: formatRupiah(hasil.jatahHarian) })}
          </p>
          <p className="text-[11px] font-medium text-slate-500">
            {tr('sisa_hari_termasuk_hari_ini', { n: hasil.sisaHari })}
          </p>
        </div>
      </div>

      {rolloverGagal && (
        <p role="alert" className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          {tr('rollover_gagal_muat')}
        </p>
      )}
      {minus && (
        <p className="mt-2 flex items-start gap-1.5 text-xs font-bold text-expenseText">
          <span className="material-symbols-outlined icon-xs shrink-0" aria-hidden="true">warning</span>
          <span>{tr('sisa_aman_kurang', { nominal: formatRupiah(hasil.kekurangan) })}</span>
        </p>
      )}
      <button
        type="button"
        onClick={() => setRincianBuka((b) => !b)}
        aria-expanded={rincianBuka}
        className="clay-chip clay-key-neutral mt-2 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700"
      >
        {tr(rincianBuka ? 'sembunyikan_rincian_sisa_aman' : 'lihat_rincian_sisa_aman')}
        <span className="material-symbols-outlined icon-xs" aria-hidden="true">
          {rincianBuka ? 'expand_less' : 'expand_more'}
        </span>
      </button>

      {rincianBuka && (
        <div className="neu-inset mt-2.5 rounded-xl p-3">
          <p className="mb-2 text-[11px] leading-relaxed font-medium text-slate-500">{tr('sisa_aman_definisi')}</p>
          <dl className="space-y-1.5 text-xs font-medium text-slate-600">
            <div className="flex items-baseline justify-between gap-3">
              <dt>{tr('komponen_total_saldo')}</dt>
              <dd className="font-mono font-extrabold text-slate-800 tabular-nums">{formatRupiah(hasil.totalSaldo)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt>− {tr('komponen_kewajiban_bulan_ini')}</dt>
              <dd className="font-mono font-extrabold text-slate-800 tabular-nums">{formatRupiah(hasil.kewajibanBulanIni)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt>− {tr('komponen_sisa_anggaran')}</dt>
              <dd className="font-mono font-extrabold text-slate-800 tabular-nums">{formatRupiah(hasil.sisaAnggaran)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-slate-300/60 pt-1.5">
              <dt className="font-extrabold text-slate-800">= {tr('sisa_aman_judul')}</dt>
              <dd className={`font-mono font-black tabular-nums ${minus ? 'text-expenseText' : 'text-slate-900'}`}>
                {minus ? `−${formatRupiah(Math.abs(hasil.sisaAman))}` : formatRupiah(hasil.sisaAman)}
              </dd>
            </div>
          </dl>
          {hasil.totalRollover !== 0 && (
            <p className="mt-2 text-[11px] leading-relaxed font-medium text-slate-500">
              {tr('sisa_termasuk_rollover', { nominal: formatRupiah(hasil.totalRollover, { tanda: true }) })}
            </p>
          )}
          {hasil.anggaranTumpangTindih > 0 && (
            <p className="mt-2 text-[11px] leading-relaxed font-medium text-slate-500">
              {tr('anggaran_utang_dikecualikan', {
                mentah: formatRupiah(hasil.sisaAnggaranMentah),
                nominal: formatRupiah(hasil.anggaranTumpangTindih),
              })}
            </p>
          )}
          {!hasil.adaAnggaran && (
            <p className="mt-2 text-[11px] leading-relaxed font-medium text-slate-500">
              {tr('belum_ada_anggaran_bulan_ini')}
            </p>
          )}
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed font-medium text-slate-500">
            <span className="material-symbols-outlined icon-xs shrink-0" aria-hidden="true">calendar_month</span>
            <span>{tr('forecast_kewajiban_bulan_depan', { nominal: formatRupiah(hasil.kewajibanBulanDepan) })}</span>
          </p>
        </div>
      )}

      <h4 className="mt-3 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
        <span className="material-symbols-outlined icon-sm" aria-hidden="true">event_available</span>
        {tr('tagihan_terdekat')}
      </h4>
      {hasil.tagihanTerdekat.length === 0 ? (
        <p className="py-2 text-xs font-medium text-slate-500">{tr('tidak_ada_tagihan')}</p>
      ) : (
        <ul className="divide-y divide-slate-300/50">
          {hasil.tagihanTerdekat.slice(0, 4).map((entri) => (
            <BarisTagihan key={entri.id} entri={entri} tr={tr} />
          ))}
        </ul>
      )}

      {hasil.piutangTerdekat.length > 0 && (
        <>
          <h4 className="mt-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">volunteer_activism</span>
            {tr('piutang_terdekat_tidak_dihitung')}
          </h4>
          <ul className="divide-y divide-slate-300/50">
            {hasil.piutangTerdekat.slice(0, 3).map((entri) => (
              <BarisTagihan key={entri.id} entri={entri} tr={tr} />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
