// Rincian item utang/piutang/cicilan: daftar item penyusun total
// (mis. tagihan Spaylater: BNPL + Installment). Disimpan sebagai array
// JSON di baris utang; total rincian dicek terhadap total utang.
export function normalisasiRincian(rincian) {
  if (!Array.isArray(rincian)) return []
  return rincian.slice(0, 50).map((r) => ({
    nama: String(r?.nama || '').trim().slice(0, 150),
    nominal: Math.max(0, Math.round(Number(r?.nominal) || 0)),
    kelompok: String(r?.kelompok || '').trim().slice(0, 50),
    tenor: String(r?.tenor || '').trim().slice(0, 20),
    status: String(r?.status || '').trim().slice(0, 50),
  })).filter((r) => r.nama && r.nominal > 0)
}

export const totalRincian = (rincian) =>
  normalisasiRincian(rincian).reduce((s, r) => s + r.nominal, 0)

// Kelompok berurutan kemunculan pertama, item di dalam kelompok urut simpan.
export function kelompokRincian(rincian) {
  const grup = []
  for (const r of normalisasiRincian(rincian)) {
    const nama = r.kelompok || ''
    let g = grup.find((x) => x.nama === nama)
    if (!g) { g = { nama, items: [], subtotal: 0 }; grup.push(g) }
    g.items.push(r)
    g.subtotal += r.nominal
  }
  return grup
}
