import { useBahasa } from '../../lib/i18n.js'
import { jenisUtang, umurPiutangHari } from './cicilan.js'
import { tanggalPendek } from '../../lib/format.js'

// Tanda UTANG / CICILAN / PIUTANG di tiap baris daftar Utang (Boss 11 Des
// 2026: dulu hanya teks kecil abu-abu, susah dibedakan sekilas). Teks label
// + ikon berbeda, warna hanya penguat (bukan satu-satunya penanda); token
// teks income/expense yang sudah terukur lolos WCAG AA, info di atas
// info-light. Piutang yang dicicil dilabeli dua-duanya.
const GAYA = {
  utang: { ikon: 'account_balance_wallet', cls: 'text-expenseText bg-danger-light' },
  cicilan: { ikon: 'payments', cls: 'text-info bg-info-light' },
  piutang: { ikon: 'volunteer_activism', cls: 'text-incomeText bg-success-light' },
}

export default function LabelJenisUtang({ t }) {
  const { t: tr } = useBahasa()
  const jenis = jenisUtang(t)
  const g = GAYA[jenis]
  const teks = jenis === 'piutang' && t?.tipe === 'Cicilan'
    ? `${tr('piutang')} · ${tr('cicilan')}`
    : tr(jenis)
  return (
    <span
      data-jenis-utang={jenis}
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider ${g.cls}`}
    >
      <span className="material-symbols-outlined text-[13px]" aria-hidden="true">{g.ikon}</span>
      {teks}
    </span>
  )
}

// "Diberikan 5 Des 2026 · 7 hari lalu" untuk piutang bertanggal diberikan.
// Piutang lama tanpa tanggal tidak menampilkan apa-apa (tidak dikarang).
export function TeksTanggalDiberikan({ t, className = '' }) {
  const { t: tr } = useBahasa()
  if (t?.arah !== 'piutang' || !t.tglDiberikan) return null
  const umur = umurPiutangHari(t.tglDiberikan)
  const umurTeks = umur !== null && umur > 1 ? tr('umur_n_hari', { n: umur }) : ''
  return (
    <span data-tanggal-diberikan={t.tglDiberikan} className={className}>
      {tr('diberikan_tanggal', { tanggal: tanggalPendek(t.tglDiberikan) })}
      {umurTeks ? ` · ${umurTeks}` : ''}
    </span>
  )
}
