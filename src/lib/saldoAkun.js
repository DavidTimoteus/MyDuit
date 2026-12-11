import { t as tr } from './i18n.js'

// Guard saldo bersama UI + facade: rekening sumber hanya bisa dipilih
// bila saldo (ditambah nominal lama saat edit) menutup nominal baru.
export const saldoTersedia = (akun, tambahan = 0) =>
  (Number(akun?.saldo) || 0) + (Number(tambahan) || 0)

export function opsiAkunSaldo(akunList, nominal, tambahanPerId = {}) {
  const n = Math.max(0, Math.round(Number(nominal) || 0))
  return (akunList || []).map((a) => {
    const tersedia = saldoTersedia(a, tambahanPerId[a.id])
    const kurang = n > 0 && tersedia < n
    return { value: a.id, label: a.nama, disabled: kurang }
  })
}

export function wajibSaldoCukup(akun, nominal, tambahan = 0) {
  const tersedia = saldoTersedia(akun, tambahan)
  const n = Math.round(Number(nominal) || 0)
  if (n > 0 && tersedia < n) {
    throw new Error(
      tr('err_saldo_akun_tidak_cukup', { nama: akun?.nama || tr('rekening_satu').toLowerCase(), saldo: tersedia.toLocaleString('id-ID'), perlu: n.toLocaleString('id-ID') }),
    )
  }
}

// Preview di bawah form sesudah rekening dipilih (bukan di dropdown).
export function previewSaldo(akun, nominal, tambahan = 0) {
  const n = Math.max(0, Math.round(Number(nominal) || 0))
  if (!akun || n <= 0) return null
  const tersedia = saldoTersedia(akun, tambahan)
  return { tersedia, nominal: n, sisa: tersedia - n, kurang: tersedia < n }
}
