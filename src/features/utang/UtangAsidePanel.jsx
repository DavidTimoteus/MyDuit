import { useEffect, useState } from 'react'
import { formatRupiah } from '../../lib/format.js'
import { useKursVersi } from '../../lib/useKurs.js'
import { useBahasa } from '../../lib/i18n.js'
import { ambilRingkasanPanel } from '../../lib/ringkasanPanel.js'

// Panel kanan khusus tab Utang (desktop only). Render di Shell dengan `tab === 'utang'`.
// Subscribe ringkasan via event `myduit:utang-update` dari UtangView.
//
// Layout mengikuti GAS #asideGroupUtang:
//   - Header "Ringkasan Utang" + tombol Cetak PDF
//   - SIGNATURE: Progres Pelunasan (ring SVG, % terlunasi, gradient emerald)
//   - Jatuh Tempo Terdekat (max 3, dot urgensi + countdown chip)
//   - Statistik Cepat (total cicilan aktif, rata-rata per bulan, utang aktif)
//   - Aksi Cepat (Utang / Cicilan)
export default function UtangAsidePanel({ uid }) {
  const { t: tr } = useBahasa()
  useKursVersi()
  const [data, setData] = useState(() => ambilRingkasanPanel('myduit:utang-update', uid))

  useEffect(() => {
    function onUpdate(e) {
      setData(e.detail)
    }
    window.addEventListener('myduit:utang-update', onUpdate)
    return () => window.removeEventListener('myduit:utang-update', onUpdate)
  }, [])

  const r = data || {
    totalSisa: 0,
    totalAwal: 0,
    persenLunas: 0,
    aktifCount: 0,
    cicilanAktif: 0,
    rataPerBulan: 0,
    jatuhTempo: [], piutangSisa: 0, piutangAktifCount: 0,
  }

  // Ring SVG: r=27 → C = 2πr ≈ 169.65
  const C = 169.65
  const offset = C - (Math.min(100, Math.max(0, r.persenLunas)) / 100) * C

  function handleCetakPdf() {
    window.dispatchEvent(new CustomEvent('myduit:export-pdf'))
  }

  return (
    <aside className="hidden xl:flex xl:h-full xl:w-[350px] xl:min-w-[350px] xl:max-w-[350px] xl:shrink-0 xl:grow-0 xl:flex-col xl:overflow-hidden xl:p-4 xl:pl-2">
      <div className="clay clay-key-neutral flex h-full flex-col overflow-y-auto hide-scrollbar rounded-[28px] bg-surfaceContainerLowest p-5 w-full min-w-0">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between px-1 pb-3">
          <h2 className="text-base font-extrabold tracking-tight text-slate-800">{tr('ringkasan_utang')}</h2>
          <button
            onClick={handleCetakPdf}
            aria-label={tr('pdf_judul')}
            title={tr('pdf_judul')}
            className="pdf-action-btn clay-key-danger"
          >
            <span className="material-symbols-outlined icon-md">picture_as_pdf</span>
          </button>
        </div>
        <div className="mb-3.5 h-px shrink-0 bg-slate-200/70"></div>

        {/* SIGNATURE: Progres Pelunasan (Premier Neutral Clay Card) */}
        <div className="clay-card clay-key-neutral flex shrink-0 items-center gap-4 rounded-[22px] bg-surfaceContainerLowest p-4">
          <div className="relative shrink-0" style={{ width: 64, height: 64 }}>
            <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
              <circle cx="32" cy="32" r="27" fill="none" stroke="#e2e8f0" strokeWidth="6" />
              <circle
                cx="32"
                cy="32"
                r="27"
                fill="none"
                stroke="#A9D9BC"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={C}
                strokeDashoffset={offset}
                style={{ transition: 'stroke-dashoffset .6s ease' }}
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="font-mono text-sm font-extrabold text-slate-800">{r.persenLunas}%</span>
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr('progres_pelunasan')}</p>
            <p className="font-mono mt-0.5 truncate text-base font-black text-slate-800">{formatRupiah(r.totalSisa)}</p>
            <p className="mt-0.5 text-[11px] font-medium leading-snug text-textSecondary">
              {tr('dari_nominal_item', { nominal: formatRupiah(r.totalAwal), n: r.aktifCount })}
            </p>
          </div>
        </div>

        {/* Jatuh Tempo Terdekat */}
        <div className="clay-card clay-key-neutral mt-3 shrink-0 rounded-[20px] bg-surfaceContainerLowest p-3.5">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr('jatuh_tempo_terdekat')}</p>
          <div className="space-y-2">
            {r.jatuhTempo.length === 0 ? (
              <p className="text-[11px] text-textSecondary">{tr('tidak_ada_jatuh_tempo')}</p>
            ) : (
              r.jatuhTempo.slice(0, 3).map((j) => {
                const warna = j.hari < 0 ? 'bg-red-500' : j.hari <= 7 ? 'bg-amber-500' : 'bg-emerald-500'
                const chipCls = j.hari < 0 ? 'bg-red-100 text-red-700' : j.hari <= 7 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                const label = j.hari < 0 ? tr('terlambat_hari', { n: -j.hari }) : j.hari === 0 ? tr('filter_hari') : tr('n_hari_singkat', { n: j.hari })
                return (
                  <div key={j.id} className="flex min-w-0 items-center gap-2">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${warna}`}></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-bold text-slate-700">{j.nama}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${chipCls}`}>{label}</span>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800">{formatRupiah(j.sisa)}</span>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Statistik Cepat */}
        <div className="clay-card clay-key-neutral mt-3 shrink-0 rounded-[20px] bg-surfaceContainerLowest p-3.5">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr('statistik_cepat')}</p>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-textSecondary">
                <span className="material-symbols-outlined icon-sm text-blue-600">payments</span>{tr('total_cicilan_aktif')}
              </span>
              <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800">{r.cicilanAktif}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-textSecondary">
                <span className="material-symbols-outlined icon-sm text-amber-600">trending_up</span>{tr('rata_per_bulan')}
              </span>
              <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800">{formatRupiah(r.rataPerBulan)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-textSecondary">
                <span className="material-symbols-outlined icon-sm text-emerald-600">volunteer_activism</span>{tr('piutang_aktif')}
              </span>
              <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800">{r.piutangAktifCount || 0} · {formatRupiah(r.piutangSisa || 0)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-textSecondary">
                <span className="material-symbols-outlined icon-sm text-red-600">handshake</span>{tr('utang_aktif')}
              </span>
              <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800">{r.aktifCount}</span>
            </div>
          </div>
        </div>

        {/* Aksi Cepat */}
        <div className="mt-auto pt-2">
          <div className="h-px bg-slate-200/70"></div>
          <p className="mt-3 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">{tr('aksi_cepat')}</p>
          <div className="mt-2 flex flex-col gap-2">
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('myduit:utang-add', { detail: { mode: 'utang' } }))}
              className="neu-btn flex h-10 w-full items-center justify-start gap-2.5 rounded-2xl bg-[#E9EEF2] px-3.5 text-xs font-bold text-slate-700 transition-[transform,box-shadow,color] duration-150 hover:text-slate-900 active:scale-98"
            >
              <span className="material-symbols-outlined icon-md text-danger" style={{ fontVariationSettings: "'FILL' 1" }}>handshake</span>
              {tr('tambah_utang')}
            </button>
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('myduit:utang-add', { detail: { mode: 'cicilan' } }))}
              className="neu-btn flex h-10 w-full items-center justify-start gap-2.5 rounded-2xl bg-[#E9EEF2] px-3.5 text-xs font-bold text-slate-700 transition-[transform,box-shadow,color] duration-150 hover:text-slate-900 active:scale-98"
            >
              <span className="material-symbols-outlined icon-md text-info" style={{ fontVariationSettings: "'FILL' 1" }}>payments</span>
              {tr('tambah_cicilan')}
            </button>
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('myduit:utang-add', { detail: { mode: 'piutang' } }))}
              className="neu-btn flex h-10 w-full items-center justify-start gap-2.5 rounded-2xl bg-[#E9EEF2] px-3.5 text-xs font-bold text-slate-700 transition-[transform,box-shadow,color] duration-150 hover:text-slate-900 active:scale-98"
            >
              <span className="material-symbols-outlined icon-md text-primary" style={{ fontVariationSettings: "'FILL' 1" }}>volunteer_activism</span>
              {tr('tambah_piutang')}
            </button>
          </div>
        </div>
      </div>
    </aside>
  )
}
