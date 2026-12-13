import { previewSaldo } from '../lib/saldoAkun.js'
import { useBahasa } from '../lib/i18n.js'

// `kata` datang dari pemanggil sebagai penanda internal ('bayar'/'pindah'/
// 'keluar'/'beri piutang'), bukan teks siap tampil — dipetakan ke kunci di
// sini supaya kalimatnya ikut bahasa aktif. Nilai tak dikenal tampil apa adanya.
const KUNCI_KATA = {
  bayar: 'preview_kata_bayar',
  pindah: 'preview_kata_pindah',
  keluar: 'preview_kata_keluar',
  'beri piutang': 'preview_kata_beri_piutang',
}

// Preview sesudah rekening dipilih, di bawah form sumber dana (bukan di
// dalam dropdown). Sisa saldo jadi fokus; hitungannya baris kecil di bawah.
export default function PreviewSaldo({ akun, nominal, tambahan = 0, kata = 'bayar' }) {
  const { t: tr } = useBahasa()
  const p = previewSaldo(akun, nominal, tambahan)
  if (!p) return null
  const rp = (v) => `Rp${v.toLocaleString('id-ID')}`
  return (
    <div className="neu-inset mt-2 flex items-center gap-2.5 rounded-xl bg-[var(--color-neu-bg)] px-3 py-2">
      <span className={`material-symbols-outlined icon-sm shrink-0 ${p.kurang ? 'text-danger' : 'text-primary'}`}>wallet</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-xs font-extrabold tabular-nums ${p.kurang ? 'text-danger' : 'text-primary'}`}>
          {tr('preview_sisa_saldo', { nominal: rp(p.sisa) })}
        </span>
        <span className="block truncate text-[11px] font-medium tabular-nums text-slate-500">
          {tr('preview_saldo_rincian', { tersedia: rp(p.tersedia), kata: KUNCI_KATA[kata] ? tr(KUNCI_KATA[kata]) : kata, nominal: rp(p.nominal) })}
        </span>
      </span>
    </div>
  )
}
