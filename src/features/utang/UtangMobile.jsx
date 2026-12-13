import { memo, useState } from 'react'
import { formatRupiah, tanggalPendek } from '../../lib/format.js'
import { useKursVersi } from '../../lib/useKurs.js'
import { cekLunasUtang } from './UtangView.jsx'
import { hitungJatuhTempoBulanan, opsiDariUtang, selisihHari } from './cicilan.js'
import { t as tTerjemah, useBahasa } from '../../lib/i18n.js'
import LabelJenisUtang, { TeksTanggalDiberikan } from './LabelJenisUtang.jsx'

// ============================================================================
// TAMPILAN UTANG & CICILAN — MOBILE
// ----------------------------------------------------------------------------
// Daftar padat (pola menu Rekening): 1 strip ringkasan, filter grid 3x2, semua item tampil sebagai baris ringkas — tanpa pager 1 kartu.
// ============================================================================

const FILTERS = [
  { id: 'semua' },
  { id: 'utang' },
  { id: 'piutang' },
  { id: 'aktif' },
  { id: 'lunas' },
  { id: 'terlambat' },
]

function statusKartu(t, tr = tTerjemah) {
  const lunas = t._lunas !== undefined ? t._lunas : cekLunasUtang(t)
  const hari = lunas ? null : (t._hari !== undefined ? t._hari : selisihHari(t.tglJatuhTempo, t.tipe, t.terakhirBayar, new Date(), opsiDariUtang(t)))
  const terlambat = hari !== null && hari < 0
  const mendekati = hari !== null && hari >= 0 && hari <= 7
  if (lunas)
    return {
      label: tr('lunas'),
      cls: 'text-primary',
      aksen: 'bg-[var(--color-neu-primary-mid)]',
      lunas,
      terlambat,
      hari,
    }
  if (terlambat)
    return {
      label: tr('terlambat'),
      cls: 'text-danger',
      aksen: 'bg-[var(--color-neu-expense-mid)]',
      lunas,
      terlambat,
      hari,
    }
  if (mendekati)
    return {
      label: tr('segera'),
      cls: 'text-warning',
      aksen: 'bg-[var(--color-neu-warning)]',
      lunas,
      terlambat,
      hari,
    }
  return {
    label: tr('aktif'),
    cls: 'text-slate-600',
    aksen: 'bg-slate-300',
    lunas,
    terlambat,
    hari,
  }
}

function teksJatuhTempo(t, st, tr = tTerjemah) {
  if (t._jatuh?.teks) return t._jatuh.teks
  if (st.lunas) return tr('sudah_lunas')
  if (!t.tglJatuhTempo) return tr('tanpa_jatuh_tempo')
  const d = st.hari
  if (d === null || Number.isNaN(d)) return tr('tanpa_jatuh_tempo')
  const tglRef = new Date(`${t.tglJatuhTempo}T00:00:00`)
  const hariTgl = !isNaN(tglRef.getTime()) ? tglRef.getDate() : ''

  if (t.tipe === 'Cicilan') {
    const info = hitungJatuhTempoBulanan(t.tglJatuhTempo, t.terakhirBayar, new Date(), opsiDariUtang(t))
    if (info?.sudahBayarBulanIni) {
      const now = new Date()
      const ymKini = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      if (info.lunasSampai && info.lunasSampai > ymKini) {
        const tg = info.target
        const tanggalTempo = `${tg.getFullYear()}-${String(tg.getMonth() + 1).padStart(2, '0')}-${String(tg.getDate()).padStart(2, '0')}`
        return tr('lunas_sampai_tempo', { sampai: info.lunasSampai, tanggal: tanggalTempo, d })
      }
      return tr('bulan_ini_lunas_tempo', { hari: hariTgl, d })
    }
    const awalan = tr('tempo_tgl', { hari: hariTgl })
    if (d < 0) return `${awalan} · ${tr('telat_n_hari', { n: -d })}`
    if (d === 0) return `${awalan} · ${tr('hari_ini_penuh')}`
    if (d <= 7) return `${awalan} · ${tr('h_min', { n: d })}`
    return `${awalan} · ${tr('n_hari_lagi', { n: d })}`
  }

  const awalan = tanggalPendek(t.tglJatuhTempo)
  if (d < 0) return `${awalan} · ${tr('telat_n_hari', { n: -d })}`
  if (d === 0) return `${awalan} · ${tr('hari_ini_penuh')}`
  if (d <= 7) return `${awalan} · ${tr('h_min', { n: d })}`
  return `${awalan} · ${tr('n_hari_lagi', { n: d })}`
}


const BarisUtangMobile = memo(function BarisUtangMobile({ t, terbuka, onToggle, onBayar, onLunasin, onEdit, onHapus }) {
  const { t: tr } = useBahasa()
  const st = statusKartu(t, tr)
  const piutang = t.arah === 'piutang'
  const terbayar = Math.max(0, (t.total || 0) - (t.sisa || 0))
  const persen = t.total > 0 ? Math.round((terbayar / t.total) * 100) : 0
  return (
    <li>
      <button type="button" onClick={() => onToggle(t.id)} aria-expanded={terbuka} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left">
        <span className={`h-8 w-1 shrink-0 rounded-full ${st.aksen}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-black leading-tight text-slate-800">{t.namaPihak}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <LabelJenisUtang t={t} />
            <span className="text-[11px] font-semibold leading-snug text-slate-600 [text-wrap:balance]">
              {t.tipe === 'Cicilan' && t.cicilanPerBulan > 0 ? `${formatRupiah(t.cicilanPerBulan)}${tr('per_bulan_singkat')} · ` : ''}
              {teksJatuhTempo(t, st, tr)}
            </span>
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className={`block font-mono text-sm font-black leading-tight tabular-nums ${st.lunas ? 'text-primary' : 'text-slate-800'}`}>{formatRupiah(Math.max(0, Number(t.sisa) || 0))}</span>
          <span className={`block text-[10px] font-extrabold leading-tight ${st.cls}`}>{st.label} · {t.tipe === 'Cicilan' && !st.lunas ? tr('sisa_persen_lunas', { persen: 100 - persen }) : `${persen}%`}</span>
        </span>
        <span className={`material-symbols-outlined icon-xs shrink-0 text-slate-500 transition-transform ${terbuka ? 'rotate-180' : ''}`} aria-hidden="true">expand_more</span>
      </button>
      {terbuka && (
        <div className="px-3 pb-3 pl-[22px]">
          <TeksTanggalDiberikan t={t} className="mb-1.5 block text-[11px] font-semibold text-slate-500" />
          <div className="h-1.5 overflow-hidden rounded-full neu-inset bg-[var(--color-neu-bg)]" role="progressbar" aria-valuenow={persen} aria-valuemin={0} aria-valuemax={100} aria-label={`${piutang ? tr('diterima') : tr('terbayar')} ${persen}%`}>
            <div className={`progress-bar-fill h-full w-full rounded-full ${st.lunas ? 'bg-[var(--color-neu-primary-mid)]' : st.terlambat ? 'bg-[var(--color-neu-expense-mid)]' : 'bg-[var(--color-neu-info)]'}`} style={{ transform: `scaleX(${Math.max(persen > 0 ? 0.03 : 0, Math.min(1, persen / 100))}` }} />
          </div>
          {t.tipe === 'Cicilan' && !st.lunas && <p className="mt-1 text-[11px] font-bold text-slate-600">{tr('sisa_persen_lunas', { persen: 100 - persen })}</p>}
          <div className="mt-2 flex items-center gap-1.5">
            {!st.lunas && <>
              <button onClick={() => onBayar?.(t)} className="neu-btn-primary solid-primary h-9 flex-1 rounded-xl px-3 text-xs font-bold text-white active:scale-95">{tr(piutang ? 'terima' : t.tipe === 'Cicilan' ? 'bayar_cicilan' : 'bayar')}</button>
              <button onClick={() => onLunasin?.(t)} className="neu-btn h-9 flex-1 rounded-xl bg-[var(--color-neu-bg)] px-3 text-xs font-bold text-slate-700 active:scale-95">{tr(piutang ? 'terima_pelunasan' : t.tipe === 'Cicilan' ? 'lunasi_cicilan' : 'lunasin')}</button>
            </>}
            <button onClick={() => onEdit?.(t)} aria-label={tr('edit_utang_nama_aria', { nama: t.namaPihak })} className="neu-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-600 active:scale-95"><span className="material-symbols-outlined icon-xs">edit</span></button>
            <button onClick={() => onHapus?.(t)} aria-label={tr('hapus_utang_nama_aria', { nama: t.namaPihak })} className="neu-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-600 hover:text-danger active:scale-95"><span className="material-symbols-outlined icon-xs">delete</span></button>
          </div>
        </div>
      )}
    </li>
  )
})

export default function UtangMobile({ indikatorSync = null, ringkasan, terurut, filter, setFilter, sembunyiLunas = false, setSembunyiLunas, onBayar, onLunasin, onEdit, onHapus }) {
  const { t: tr } = useBahasa()
  const [terbukaId, setTerbukaId] = useState(null)
  useKursVersi()
  const ringkas = [
    { label: tr('total'), nilai: formatRupiah(ringkasan.totalSisa), sub: tr('item_aktif_count', { n: ringkasan.aktifCount }), cls: 'text-danger' },
    { label: tr('lunas'), nilai: formatRupiah(ringkasan.totalLunasNominal), sub: tr('item_count', { n: ringkasan.lunasCount }), cls: 'text-primary' },
    { label: tr('cicilan'), nilai: String(ringkasan.cicilanAktif), sub: `${formatRupiah(ringkasan.totalCicilanPerBulan)}${tr('per_bulan_singkat')}`, cls: 'text-info' },
  ]
  return (
    <div className="view-panel-enter flex flex-col pb-28 pt-2 md:hidden">
      <header className="flex items-center justify-between gap-2 pb-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="clay-icon-tile clay-key-danger solid-danger hidden h-9 w-9 min-[340px]:flex shrink-0 items-center justify-center rounded-2xl text-white min-[380px]:h-10 min-[380px]:w-10"><span className="material-symbols-outlined icon-lg" style={{ fontVariationSettings: "'FILL' 1" }}>handshake</span></div>
          <h2 className="brand-title-embossed truncate font-display text-lg font-extrabold leading-tight min-[340px]:text-xl min-[380px]:text-2xl">{tr('utang_cicilan_judul')}</h2>
        </div>
        {/* Badge "N aktif" lama digabung: angkanya sudah tampil di strip
            ringkasan TOTAL di bawah judul; kanan judul kini chip sync. */}
        {indikatorSync}
      </header>

      {/* Ringkasan 1 strip */}
      <div className="neu-card grid grid-cols-3 divide-x divide-slate-300/50 rounded-2xl bg-[var(--color-neu-bg)] px-1 py-2">
        {ringkas.map((r) => (
          <div key={r.label} className="min-w-0 px-2 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">{r.label}</p>
            <p className={`truncate font-mono text-[11px] font-black tabular-nums min-[360px]:text-xs ${r.cls}`}>{r.nilai}</p>
            <p className="truncate text-[10px] font-semibold text-slate-600">{r.sub}</p>
          </div>
        ))}
      </div>

      {/* Filter Chips — grid 3x2, semua terlihat tanpa geser */}
      <div className="grid grid-cols-3 gap-1.5 py-2" role="group" aria-label={tr('filter_utang')}>
        {FILTERS.map((f) => {
          const active = filter === f.id
          return (
            <button key={f.id} onClick={() => setFilter(f.id)} aria-pressed={active} className={`h-8 whitespace-nowrap rounded-xl px-1 text-[11px] font-bold ${active ? 'neu-well' : 'neu-btn bg-[var(--color-neu-bg)] active:scale-95'}`}><span className={({ aktif: 'text-[var(--color-neu-info)]', lunas: 'text-[var(--color-neu-income)]', terlambat: 'text-[var(--color-neu-expense)]' }[f.id] || (active ? 'text-[var(--color-neu-income)]' : 'text-slate-600'))}>{tr(f.id)}</span></button>
          )
        })}
      </div>

      <label className="flex cursor-pointer items-center gap-2 pb-2 text-[11px] font-bold text-slate-700">
        <input type="checkbox" checked={sembunyiLunas} onChange={(e) => setSembunyiLunas?.(e.target.checked)} className="shrink-0" />
        {tr('sembunyikan_lunas')}
      </label>

      {terurut.length === 0 ? (
        <div className="neu-card mt-1 flex flex-col items-center justify-center rounded-2xl bg-[var(--color-neu-bg)] p-6 text-center">
          <span className="material-symbols-outlined text-3xl text-slate-500">payments</span>
          <p className="mt-1 text-sm font-extrabold text-slate-800">{tr('belum_ada_utang_cicilan_piutang')}</p>
          <p className="mt-1 text-xs text-slate-600">{tr('utang_kosong_mobile_desc')}</p>
        </div>
      ) : (
        <ul className="neu-card divide-y divide-slate-300/50 overflow-hidden rounded-2xl bg-[var(--color-neu-bg)]">
          {terurut.map((t) => <BarisUtangMobile key={t.id} t={t} terbuka={terbukaId === t.id} onToggle={(id) => setTerbukaId((kini) => (kini === id ? null : id))} onBayar={onBayar} onLunasin={onLunasin} onEdit={onEdit} onHapus={onHapus} />)}
        </ul>
      )}
    </div>
  )
}
