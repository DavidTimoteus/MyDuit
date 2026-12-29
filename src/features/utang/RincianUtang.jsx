import { useId, useState } from 'react'
import { formatInputTampil, formatRupiah, konversiKeBasis, parseInputTampil, sanitizeKetikNominal } from '../../lib/format.js'
import { useBahasa } from '../../lib/i18n.js'
import { isInstallment, kelompokRincian, nominalCicilan, normalisasiRincian, parseTenor, totalRincian } from './rincian.js'

// Rincian item utang/piutang/cicilan (rombak desain 23 Des 2026, skill
// ui-ux-pro-max: hierarki jelas, label form, target sentuh >=44px, chip
// tenor/status, subtotal kelompok, total cocok menonjol; neumorphism pastel
// existing dipertahankan, tanpa border keras/gradasi).

const GAYA_KELOMPOK = [
  { ikon: 'schedule', tile: 'bg-info-light text-info' },
  { ikon: 'payments', tile: 'bg-success-light text-incomeText' },
  { ikon: 'receipt_long', tile: 'bg-primary-light text-primary-dark' },
]

function ChipCocok({ selisih }) {
  const { t: tr } = useBahasa()
  const cocok = selisih === 0
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-left text-[11px] font-extrabold leading-tight [overflow-wrap:anywhere] ${cocok ? 'bg-success-light text-incomeText' : 'bg-danger-light text-expenseText'}`}>
      <span className="material-symbols-outlined text-[13px]" aria-hidden="true">{cocok ? 'check_circle' : 'error'}</span>
      {cocok ? tr('rincian_cocok_singkat') : tr('rincian_selisih_singkat', { selisih: formatRupiah(Math.abs(selisih)) })}
    </span>
  )
}

function BarTotal({ total, selisih }) {
  const { t: tr } = useBahasa()
  return (
    <div className="neu-inset mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 rounded-2xl bg-[#E9EEF2] px-3.5 py-3">
      <span className="min-w-0 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">{tr('rincian_total')}</span>
      <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
        <span className="text-right font-mono text-base font-black tabular-nums text-slate-900">{formatRupiah(total)}</span>
        <ChipCocok selisih={selisih} />
      </span>
    </div>
  )
}

// Tampilan rincian berkelompok di detail utang/piutang/cicilan.
// Default tertutup ringkas (jumlah item + total + chip cocok); header
// diketuk untuk membuka/menutup list (Boss 28 Des 2026, web + mobile).
export function RincianUtang({ utang, padat = false }) {
  const { t: tr } = useBahasa()
  const [terbuka, setTerbuka] = useState(false)
  const idIsi = useId()
  const rincian = normalisasiRincian(utang?.rincian)
  if (!rincian.length) return null
  const total = totalRincian(rincian)
  const selisih = total - (Number(utang.total) || 0)
  return (
    <div className={`neu-inset overflow-hidden rounded-3xl bg-[#E9EEF2] ${padat ? 'mt-2' : 'mt-2'}`}>
      <button
        type="button"
        onClick={() => setTerbuka((v) => !v)}
        aria-expanded={terbuka}
        aria-controls={idIsi}
        aria-label={terbuka ? tr('rincian_tutup') : tr('rincian_lihat')}
        className="block min-h-11 w-full rounded-3xl px-3 py-2 text-left transition-[background-color,box-shadow] duration-150 hover:bg-white/50 hover:shadow-[inset_2px_2px_5px_rgba(163,177,198,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.8)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36AE7C]/60 active:bg-white/30 active:shadow-[inset_3px_3px_7px_rgba(163,177,198,0.5),inset_-3px_-3px_7px_rgba(255,255,255,0.9)]"
      >
        <span className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-danger-light text-expenseText" aria-hidden="true">
            <span className="material-symbols-outlined text-[16px]">receipt_long</span>
          </span>
          <span className="min-w-0 whitespace-nowrap text-[13px] font-extrabold leading-tight text-slate-900">{tr('rincian_item')}</span>
          {padat && <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-500">{tr('rincian_jumlah_item', { n: rincian.length })} · {formatRupiah(total)}</span>}
          {!padat && <span className="flex-1" />}
          <ChipCocok selisih={selisih} />
          {padat && <span className="flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] font-extrabold text-info">{terbuka ? tr('rincian_tutup') : tr('rincian_lihat')}<span className={`material-symbols-outlined text-[18px] transition-transform duration-300 ${terbuka ? 'rotate-180' : ''}`} aria-hidden="true">expand_more</span></span>}
        </span>
        <span className={padat ? 'hidden' : 'mt-1.5 flex items-center justify-between gap-2 pl-[38px]'}>
          <span className="min-w-0 break-words text-[11px] font-semibold leading-snug text-slate-500">
            {tr('rincian_jumlah_item', { n: rincian.length })} · {formatRupiah(total)}
          </span>
          <span className="flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] font-extrabold text-info">
            {terbuka ? tr('rincian_tutup') : tr('rincian_lihat')}
            <span className={`material-symbols-outlined text-[18px] transition-transform duration-300 ${terbuka ? 'rotate-180' : ''}`} aria-hidden="true">expand_more</span>
          </span>
        </span>
      </button>
      <div id={idIsi} aria-hidden={!terbuka} className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${terbuka ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-hidden px-3 pb-3">
      {kelompokRincian(rincian).map((g, gi) => {
        const gaya = GAYA_KELOMPOK[gi % GAYA_KELOMPOK.length]
        return (
          <section key={g.nama || '-'} className="mt-3" aria-label={g.nama || tr('rincian_item')}>
            {g.nama && (
              <div className="flex items-center gap-2">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${gaya.tile}`} aria-hidden="true">
                  <span className="material-symbols-outlined text-[15px]">{gaya.ikon}</span>
                </span>
                <h4 className="min-w-0 flex-1 break-words text-[11px] font-extrabold uppercase leading-snug tracking-widest text-slate-600 [overflow-wrap:anywhere]">{g.nama}</h4>
                <span className="shrink-0 text-right font-mono text-xs font-black tabular-nums text-slate-700">{formatRupiah(g.subtotal)}</span>
              </div>
            )}
            <ul className="mt-1 divide-y divide-slate-400/20">
              {g.items.map((r, i) => (
                <li key={i} className="flex items-start justify-between gap-2.5 py-1.5">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-start gap-1.5">
                      {r.tenor && (
                        <span className="max-w-full shrink-0 break-words rounded-full bg-slate-500/15 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-slate-600 [overflow-wrap:anywhere]">{r.tenor}</span>
                      )}
                      <span className="min-w-0 flex-1 break-words text-xs font-semibold leading-snug text-slate-800 [overflow-wrap:anywhere]">{r.nama}</span>
                    </span>
                    {r.status && (
                      <span className="mt-1 inline-flex max-w-full flex-wrap items-center gap-1.5 break-words rounded-full bg-[#F5DE8A] px-2.5 py-0.5 text-left text-[11px] font-bold leading-tight text-[#713F12] [overflow-wrap:anywhere]">
                        {r.status}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 pt-0.5 text-right font-mono text-xs font-black tabular-nums text-slate-900">{formatRupiah(r.nominal)}</span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <BarTotal total={total} selisih={selisih} />
        </div>
      </div>
    </div>
  )
}

const LABEL = 'mb-1 block break-words text-[10px] font-extrabold uppercase leading-snug tracking-widest text-slate-500'
const INPUT = 'clay-input field-lg min-h-11 w-full min-w-0 rounded-2xl px-3.5! py-2.5! text-[13px] font-semibold placeholder:font-normal placeholder:text-slate-400'

// Editor rincian (Boss 28 Des 2026): kelompok jelas BNPL vs Installment.
// BNPL = nama + nominal sekali tagih. Installment = nama + total produk +
// tenor + cicilan keberapa; nominal per cicilan + terakhir dipratinjau
// otomatis, bulan depan lanjutannya dibuat otomatis saat simpan.
export function EditorRincian({ rincian, setRincian, totalUtang }) {
  const { t: tr } = useBahasa()
  const ubah = (i, patch) => setRincian(rincian.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const total = totalRincian(rincian)
  const selisih = total - (Number(totalUtang) || 0)
  const ubahInstallment = (i, r, patch) => {
    const t = parseTenor(r.tenor) || { ke: 1, total: 1 }
    const totalProduk = patch.totalInstallment ?? r.totalInstallment ?? 0
    const tenorTotal = Math.min(60, Math.max(1, patch.tenorTotal ?? t.total))
    const ke = Math.min(tenorTotal, Math.max(1, patch.ke ?? t.ke))
    ubah(i, {
      kelompok: 'Installment', totalInstallment: totalProduk,
      tenor: `${ke}/${tenorTotal}`,
      nominal: totalProduk ? nominalCicilan(totalProduk, tenorTotal, ke) : r.nominal,
    })
  }
  return (
    <div className="mb-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <label className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">{tr('rincian_item')}</label>
        {rincian.length > 0 && <span className="text-[11px] font-semibold text-slate-500">{tr('rincian_jumlah_item', { n: rincian.length })}</span>}
      </div>
      {rincian.map((r, i) => {
        const inst = isInstallment(r) || r.kelompok === 'Installment'
        const t = parseTenor(r.tenor) || { ke: 1, total: 1 }
        return (
        <div key={i} className="mb-2.5 rounded-3xl bg-[#E9EEF2] p-3" style={{ boxShadow: 'inset -3px -3px 7px rgba(255,255,255,0.85), inset 3px 3px 7px rgba(13,39,80,0.14)' }}>
          <div className="flex items-center gap-2 pl-8">
            <div className="neu-inset flex flex-1 items-center rounded-2xl bg-[#E9EEF2] p-1" role="group" aria-label={tr('rincian_kelompok')}>
              {['BNPL', 'Installment'].map((k) => (
                <button key={k} type="button" aria-pressed={(inst ? 'Installment' : 'BNPL') === k}
                  onClick={() => (k === 'Installment' ? ubahInstallment(i, r, {}) : ubah(i, { kelompok: 'BNPL', tenor: '', totalInstallment: 0 }))}
                  className={`min-h-11 flex-1 rounded-xl px-2 text-xs font-extrabold transition-all ${(inst ? 'Installment' : 'BNPL') === k ? 'neu-btn bg-[#E9EEF2] text-info' : 'text-slate-500'}`}>
                  {k}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setRincian(rincian.filter((_, j) => j !== i))} aria-label={tr('rincian_hapus_item')} className="neu-btn flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E9EEF2] text-slate-500 hover:text-danger active:scale-95">
              <span className="material-symbols-outlined text-[18px]">delete</span>
            </button>
          </div>
          <div className="mt-2.5 flex items-start gap-2">
            <span className="mt-2.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-500/15 font-mono text-[11px] font-black text-slate-600" aria-hidden="true">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <label className={LABEL} htmlFor={`rincian-nama-${i}`}>{tr('rincian_nama')}</label>
              <textarea id={`rincian-nama-${i}`} value={r.nama} maxLength={150} rows={r.nama.length > 40 ? 3 : 1} onChange={(e) => ubah(i, { nama: e.target.value })} placeholder={tr('rincian_nama_contoh')} style={{ height: 'auto' }} className={`${INPUT} resize-none break-words py-2.5 leading-snug`} />
            </div>
          </div>
          {!inst ? (
            <div className="mt-2.5 pl-8">
              <label className={LABEL} htmlFor={`rincian-nominal-${i}`}>{tr('rincian_nominal')}</label>
              <input id={`rincian-nominal-${i}`} value={r.nominal ? formatInputTampil(r.nominal) : ''} onChange={(e) => ubah(i, { nominal: konversiKeBasis(parseInputTampil(sanitizeKetikNominal(e.target.value))) })} inputMode="decimal" placeholder="0" className={`${INPUT} font-mono font-black tabular-nums`} />
              <p className="mt-1.5 text-[11px] font-semibold text-slate-500">{tr('rincian_bnpl_tanpa_lanjutan')}</p>
            </div>
          ) : (
            <div className="mt-2.5 pl-8">
              <label className={LABEL} htmlFor={`rincian-total-inst-${i}`}>{tr('rincian_total_installment')}</label>
              <input id={`rincian-total-inst-${i}`} value={r.totalInstallment ? formatInputTampil(r.totalInstallment) : ''} onChange={(e) => ubahInstallment(i, r, { totalInstallment: konversiKeBasis(parseInputTampil(sanitizeKetikNominal(e.target.value))) })} inputMode="decimal" placeholder="153.200" className={`${INPUT} font-mono font-black tabular-nums`} />
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <label className={LABEL} htmlFor={`rincian-tenor-total-${i}`}>{tr('rincian_tenor_total')}</label>
                  <input id={`rincian-tenor-total-${i}`} type="number" min="1" max="60" value={t.total} onChange={(e) => ubahInstallment(i, r, { tenorTotal: Number(e.target.value) || 1 })} className={`${INPUT} font-mono tabular-nums`} />
                </div>
                <div className="min-w-0">
                  <label className={LABEL} htmlFor={`rincian-ke-${i}`}>{tr('rincian_cicilan_ke')}</label>
                  <input id={`rincian-ke-${i}`} type="number" min="1" max={t.total} value={t.ke} onChange={(e) => ubahInstallment(i, r, { ke: Number(e.target.value) || 1 })} className={`${INPUT} font-mono tabular-nums`} />
                </div>
              </div>
              {r.totalInstallment > 0 && (
                <div className="neu-inset mt-2.5 rounded-2xl bg-[#E9EEF2] px-3.5 py-2.5">
                  <p className="break-words text-xs font-extrabold leading-snug text-slate-800">
                    {tr('rincian_pratinjau_cicilan', { nominal: formatRupiah(nominalCicilan(r.totalInstallment, t.total, 1)), n: t.total - 1, terakhir: formatRupiah(nominalCicilan(r.totalInstallment, t.total, t.total)) })}
                  </p>
                  <p className="mt-0.5 break-words text-[11px] font-semibold leading-snug text-info">
                    {t.ke < t.total
                      ? tr('rincian_lanjutan_otomatis', { tenor: `${t.ke + 1}/${t.total}` })
                      : `${t.ke}/${t.total}`}
                  </p>
                </div>
              )}
            </div>
          )}
          <div className="mt-2.5 pl-8">
            <label className={LABEL} htmlFor={`rincian-status-${i}`}>{tr('rincian_status')} ({tr('opsional')})</label>
            <input id={`rincian-status-${i}`} value={r.status} maxLength={50} onChange={(e) => ubah(i, { status: e.target.value })} placeholder={tr('rincian_status_contoh')} className={INPUT} />
          </div>
        </div>
        )
      })}
      <button type="button" onClick={() => setRincian([...rincian, { nama: '', nominal: 0, kelompok: 'BNPL', tenor: '', status: '' }])} className="neu-btn flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl bg-[#E9EEF2] py-2.5 text-sm font-extrabold text-slate-700 active:scale-95">
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
        {tr('rincian_tambah_item')}
      </button>
      {rincian.length > 0 && <BarTotal total={total} selisih={selisih} />}
    </div>
  )
}
