import { previewSaldo } from '../lib/saldoAkun.js'

// Preview sesudah rekening dipilih, di bawah form sumber dana (bukan di
// dalam dropdown): saldo − nominal = sisa, gaya neu-inset tema.
export default function PreviewSaldo({ akun, nominal, tambahan = 0, kata = 'bayar' }) {
  const p = previewSaldo(akun, nominal, tambahan)
  if (!p) return null
  const rp = (v) => `Rp${v.toLocaleString('id-ID')}`
  return (
    <div className={`neu-inset mt-2 flex items-center gap-2 rounded-xl bg-[#E5E5E5] px-3 py-2 text-xs font-bold ${p.kurang ? 'text-danger' : 'text-primary'}`}>
      <span className="material-symbols-outlined icon-xs shrink-0">wallet</span>
      <span className="min-w-0">
        Saldo {rp(p.tersedia)} − {kata} {rp(p.nominal)} = sisa {rp(p.sisa)}
      </span>
    </div>
  )
}
