import { useId, useState } from 'react'
import { formatInputTampil, formatRupiah, konversiKeBasis, parseInputTampil, sanitizeKetikNominal } from '../../lib/format.js'
import { useBahasa } from '../../lib/i18n.js'
import { kelompokRincian, normalisasiRincian, totalRincian } from './rincian.js'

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
export function RincianUtang({ utang }) {
  const { t: tr } = useBahasa()
  const [terbuka, setTerbuka] = useState(false)
  const idIsi = useId()
  const rincian = normalisasiRincian(utang?.rincian)
  if (!rincian.length) return null
  const total = totalRincian(rincian)
  const selisih = total - (Number(utang.total) || 0)
  return (
    <div className="neu-inset mt-2 rounded-3xl bg-[#E9EEF2] p-3">
      <button
        type="button"
        onClick={() => setTerbuka((v) => !v)}
        aria-expanded={terbuka}
        aria-controls={idIsi}
        aria-label={terbuka ? tr('rincian_tutup') : tr('rincian_lihat')}
        className="block min-h-11 w-full text-left active:scale-[0.99]"
      >
        <span className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-danger-light text-expenseText" aria-hidden="true">
            <span className="material-symbols-outlined text-[16px]">receipt_long</span>
          </span>
          <span className="min-w-0 flex-1 whitespace-nowrap text-[13px] font-extrabold leading-tight text-slate-900">{tr('rincian_item')}</span>
          <ChipCocok selisih={selisih} />
        </span>
        <span className="mt-1.5 flex items-center justify-between gap-2 pl-[38px]">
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
        <div className="min-h-0 overflow-hidden">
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

// Editor rincian di form tambah/edit: nama+nominal selalu tampil berlabel,
// kelompok/tenor/status dilipat di "detail opsional" (terbuka bila terisi).
export function EditorRincian({ rincian, setRincian, totalUtang }) {
  const { t: tr } = useBahasa()
  const [terbuka, setTerbuka] = useState(() => new Set())
  const ubah = (i, patch) => setRincian(rincian.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const total = totalRincian(rincian)
  const selisih = total - (Number(totalUtang) || 0)
  const detailTampil = (r, i) => terbuka.has(i) || Boolean(r.kelompok || r.tenor || r.status)
  const alihDetail = (i) => setTerbuka((s) => {
    const n = new Set(s)
    if (n.has(i)) n.delete(i); else n.add(i)
    return n
  })
  return (
    <div className="mb-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <label className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">{tr('rincian_item')}</label>
        {rincian.length > 0 && <span className="text-[11px] font-semibold text-slate-500">{tr('rincian_jumlah_item', { n: rincian.length })}</span>}
      </div>
      {rincian.map((r, i) => (
        <div key={i} className="mb-2.5 rounded-3xl bg-[#E9EEF2] p-3" style={{ boxShadow: 'inset -3px -3px 7px rgba(255,255,255,0.85), inset 3px 3px 7px rgba(13,39,80,0.14)' }}>
          <div className="flex items-start gap-2">
            <span className="mt-2.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-500/15 font-mono text-[11px] font-black text-slate-600" aria-hidden="true">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <label className={LABEL} htmlFor={`rincian-nama-${i}`}>{tr('rincian_nama')}</label>
              <textarea id={`rincian-nama-${i}`} value={r.nama} maxLength={150} rows={r.nama.length > 40 ? 5 : 2} onChange={(e) => ubah(i, { nama: e.target.value })} placeholder={tr('rincian_nama_contoh')} style={{ height: 'auto' }} className={`${INPUT} resize-none break-words py-2.5 leading-snug`} />
            </div>
            <button type="button" onClick={() => setRincian(rincian.filter((_, j) => j !== i))} aria-label={tr('rincian_hapus_item')} className="neu-btn mt-5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E9EEF2] text-slate-500 hover:text-danger active:scale-95">
              <span className="material-symbols-outlined text-[18px]">delete</span>
            </button>
          </div>
          <div className="mt-2.5 pl-8">
            <label className={LABEL} htmlFor={`rincian-nominal-${i}`}>{tr('rincian_nominal')}</label>
            <input id={`rincian-nominal-${i}`} value={r.nominal ? formatInputTampil(r.nominal) : ''} onChange={(e) => ubah(i, { nominal: konversiKeBasis(parseInputTampil(sanitizeKetikNominal(e.target.value))) })} inputMode="decimal" placeholder="0" className={`${INPUT} font-mono font-black tabular-nums`} />
          </div>
          <button type="button" onClick={() => alihDetail(i)} aria-expanded={detailTampil(r, i)} className="mt-2 flex min-h-11 w-full items-center justify-start gap-1 pl-8 text-left text-xs font-extrabold leading-snug text-info active:scale-95">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{detailTampil(r, i) ? 'expand_less' : 'expand_more'}</span>
            {tr('rincian_detail_opsional')}
          </button>
          {detailTampil(r, i) && (
            <div className="grid grid-cols-1 gap-2 pl-8">
              <div className="min-w-0">
                <label className={LABEL} htmlFor={`rincian-kelompok-${i}`}>{tr('rincian_kelompok')}</label>
                <input id={`rincian-kelompok-${i}`} value={r.kelompok} maxLength={50} onChange={(e) => ubah(i, { kelompok: e.target.value })} placeholder={tr('rincian_kelompok_contoh')} className={`${INPUT} text-xs!`} />
              </div>
              <div className="min-w-0">
                <label className={LABEL} htmlFor={`rincian-tenor-${i}`}>{tr('rincian_tenor')}</label>
                <input id={`rincian-tenor-${i}`} value={r.tenor} maxLength={20} onChange={(e) => ubah(i, { tenor: e.target.value })} placeholder={tr('rincian_tenor_contoh')} className={`${INPUT} font-mono tabular-nums`} />
              </div>
              <div className="min-w-0">
                <label className={LABEL} htmlFor={`rincian-status-${i}`}>{tr('rincian_status')}</label>
                <input id={`rincian-status-${i}`} value={r.status} maxLength={50} onChange={(e) => ubah(i, { status: e.target.value })} placeholder={tr('rincian_status_contoh')} className={INPUT} />
              </div>
            </div>
          )}
        </div>
      ))}
      <button type="button" onClick={() => setRincian([...rincian, { nama: '', nominal: 0, kelompok: rincian.at(-1)?.kelompok || '', tenor: '', status: '' }])} className="neu-btn flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl bg-[#E9EEF2] py-2.5 text-sm font-extrabold text-slate-700 active:scale-95">
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
        {tr('rincian_tambah_item')}
      </button>
      {rincian.length > 0 && <BarTotal total={total} selisih={selisih} />}
    </div>
  )
}
