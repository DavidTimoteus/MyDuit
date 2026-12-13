import { formatRupiah } from '../../lib/format.js'
import { useBahasa } from '../../lib/i18n.js'
import { useKursVersi } from '../../lib/useKurs.js'

// Panel Anggaran Zero-Based di sub-tab Anggaran: uang pemasukan bulan ini
// yang belum diberi tugas (belum dialokasikan) + rollover masuk + jatah
// efektif, lengkap dengan rumus dan aturan rollover apa adanya. Semua
// angka turunan dari data yang ada (anggaranZero.js), tanpa data baru.
export default function ZeroBasedPanel({ zero }) {
  useKursVersi()
  const { t: tr } = useBahasa()
  if (!zero) return null
  const minus = zero.belumDialokasikan < 0

  return (
    <section
      aria-label={tr('zero_based_judul')}
      data-belum-dialokasikan={zero.belumDialokasikan}
      data-rollover-total={zero.totalRollover}
      className="neu-card mb-3 shrink-0 rounded-2xl p-4 bg-[var(--color-neu-bg)]"
    >
      <div className="mb-2 flex items-center gap-2.5">
        <span
          className="material-symbols-outlined icon-md text-info"
          style={{ fontVariationSettings: "'FILL' 1" }}
          aria-hidden="true"
        >
          savings
        </span>
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 sm:text-sm">
          {tr('zero_based_judul')}
        </h3>
      </div>

      <p className="text-[11px] font-medium text-slate-500">{tr('belum_dialokasikan')}</p>
      <p className={`font-mono text-2xl font-black tracking-tight tabular-nums lg:text-3xl brand-title-embossed ${minus ? 'text-danger' : 'text-slate-900'}`}>
        {formatRupiah(zero.belumDialokasikan)}
      </p>
      <p className="mt-1 text-[11px] leading-relaxed font-medium text-slate-500">
        {tr('belum_dialokasikan_rumus', {
          pemasukan: formatRupiah(zero.pemasukan),
          batas: formatRupiah(zero.totalLimit),
        })}
      </p>
      {minus && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs font-bold text-danger">
          <span className="material-symbols-outlined icon-xs shrink-0" aria-hidden="true">warning</span>
          <span>{tr('belum_dialokasikan_minus', { nominal: formatRupiah(zero.kelebihanAlokasi) })}</span>
        </p>
      )}
      {!zero.adaPemasukan && (
        <p className="mt-1.5 text-[11px] leading-relaxed font-medium text-slate-500">
          {tr('pemasukan_belum_tercatat')}
        </p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="neu-inset rounded-xl p-2.5 min-w-0">
          <p className="text-[10px] font-medium text-slate-500">{tr('rollover_masuk')}</p>
          <p className={`font-mono truncate text-sm font-black tabular-nums mt-0.5 ${zero.totalRollover < 0 ? 'text-danger' : 'text-primary'}`}>
            {formatRupiah(zero.totalRollover, { tanda: zero.totalRollover !== 0 })}
          </p>
        </div>
        <div className="neu-inset rounded-xl p-2.5 min-w-0">
          <p className="text-[10px] font-medium text-slate-500">{tr('jatah_efektif')}</p>
          <p className={`font-mono truncate text-sm font-black tabular-nums mt-0.5 ${zero.jatahEfektif < 0 ? 'text-danger' : 'text-slate-900'}`}>
            {formatRupiah(zero.jatahEfektif)}
          </p>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed font-medium text-slate-500">
        {tr('rollover_definisi')}
      </p>
    </section>
  )
}
