// Guard saldo bersama UI + facade: rekening sumber hanya bisa dipilih
// bila saldo (ditambah nominal lama saat edit) menutup nominal baru.
export const saldoTersedia = (akun, tambahan = 0) =>
  (Number(akun?.saldo) || 0) + (Number(tambahan) || 0)

export function opsiAkunSaldo(akunList, nominal, tambahanPerId = {}) {
  const n = Math.max(0, Math.round(Number(nominal) || 0))
  return (akunList || []).map((a) => {
    const tersedia = saldoTersedia(a, tambahanPerId[a.id])
    const kurang = n > 0 && tersedia < n
    const rp = (v) => `Rp${v.toLocaleString('id-ID')}`
    return {
      value: a.id,
      label: a.nama,
      disabled: kurang,
      // Preview hanya untuk yang bisa bayar; yang kurang cukup redup.
      sublabel: !kurang && n > 0 ? `Saldo ${rp(tersedia)} − bayar ${rp(n)} = sisa ${rp(tersedia - n)}` : undefined,
    }
  })
}

export function wajibSaldoCukup(akun, nominal, tambahan = 0) {
  const tersedia = saldoTersedia(akun, tambahan)
  const n = Math.round(Number(nominal) || 0)
  if (n > 0 && tersedia < n) {
    throw new Error(
      `Saldo ${akun?.nama || 'rekening'} tidak mencukupi (saldo Rp${tersedia.toLocaleString('id-ID')}, perlu Rp${n.toLocaleString('id-ID')}). Pilih rekening lain.`,
    )
  }
}
