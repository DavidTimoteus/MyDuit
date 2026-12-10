import { previewSaldo } from '../lib/saldoAkun.js'

// Preview sesudah rekening dipilih, di bawah form sumber dana (bukan di
// dalam dropdown). Sisa saldo jadi fokus; hitungannya baris kecil di bawah.
export default function PreviewSaldo({ akun, nominal, tambahan = 0, kata = 'bayar' }) {
  const p = previewSaldo(akun, nominal, tambahan)
  if (!p) return null
  const rp = (v) => `Rp${v.toLocaleString('id-ID')}`
  return (
    <div className="neu-inset mt-2 flex items-center gap-2.5 rounded-xl bg-[#E5E5E5] px-3 py-2">
      <span className={`material-symbols-outlined icon-sm shrink-0 ${p.kurang ? 'text-danger' : 'text-primary'}`}>wallet</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-xs font-extrabold tabular-nums ${p.kurang ? 'text-danger' : 'text-primary'}`}>
          Sisa saldo {rp(p.sisa)}
        </span>
        <span className="block truncate text-[11px] font-medium tabular-nums text-slate-500">
          dari {rp(p.tersedia)} sesudah {kata} {rp(p.nominal)}
        </span>
      </span>
    </div>
  )
}
