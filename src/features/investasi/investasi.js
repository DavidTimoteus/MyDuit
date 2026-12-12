// Hitungan investasi (murni, produksi 12 Des 2026).
//
// Prinsip: beli investasi = pindah kantong, bukan belanja. Tunai turun,
// nilai aset naik sebesar modal; harta bersih tetap (kecuali fee, yang
// memang uang hilang). Harga naik/turun yang belum dijual hanya mengubah
// nilai aset + untung/rugi belum terealisasi — bukan pemasukan/pengeluaran,
// tidak masuk Arus Kas, Ketahanan, atau Sisa Aman tunai. Saat jual, modal
// yang kembali bukan pemasukan; hanya untung/rugi terealisasi dan fee yang
// masuk arus. Harga sekarang diisi manual pengguna, tanpa rekomendasi.

export const JENIS_INVESTASI = ['emas', 'reksadana', 'saham', 'kripto', 'lainnya']
export const SATUAN_INVESTASI = ['gram', 'unit', 'lembar']

const angka = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const rupiah = (v) => Math.round(angka(v))

export function nilaiAset(aset) {
  return rupiah(angka(aset?.jumlah) * angka(aset?.hargaSekarang))
}

export function ringkasAset(aset) {
  const jumlah = angka(aset?.jumlah)
  const modalTotal = rupiah(aset?.modalTotal)
  const nilaiSekarang = nilaiAset(aset)
  return {
    jumlah,
    modalTotal,
    nilaiSekarang,
    rataRataModal: jumlah > 0 ? modalTotal / jumlah : 0,
    untungRugiBelumTerealisasi: nilaiSekarang - modalTotal,
  }
}

export function ringkasInvestasi(asetList) {
  let totalNilai = 0
  let totalModal = 0
  for (const a of asetList || []) {
    if (!a || a.deleted) continue
    const r = ringkasAset(a)
    totalNilai += r.nilaiSekarang
    totalModal += r.modalTotal
  }
  return { totalNilai, totalModal, untungRugiBelumTerealisasi: totalNilai - totalModal }
}

function validasiDasar({ jumlahSatuan, hargaPerSatuan, fee, rekeningId }) {
  if (!(angka(jumlahSatuan) > 0)) throw new Error('jumlah-tidak-valid')
  if (!(angka(hargaPerSatuan) > 0)) throw new Error('harga-tidak-valid')
  if (angka(fee) < 0) throw new Error('fee-tidak-valid')
  if (!rekeningId) throw new Error('rekening-kosong')
}

// Beli: rekening sumber turun nilai+fee; aset naik jumlah+modal sebesar
// nilai saja (fee terpisah dari modal, dicatat pengeluaran sendiri).
export function beliInvestasi(aset, { jumlahSatuan, hargaPerSatuan, fee = 0, rekeningId, tanggal }) {
  validasiDasar({ jumlahSatuan, hargaPerSatuan, fee, rekeningId })
  const nilaiTransaksi = rupiah(angka(jumlahSatuan) * angka(hargaPerSatuan))
  const feeRp = rupiah(fee)
  const asetBaru = {
    ...aset,
    jumlah: angka(aset?.jumlah) + angka(jumlahSatuan),
    modalTotal: rupiah(aset?.modalTotal) + nilaiTransaksi,
    // Aset baru: harga sekarang mulai dari harga beli. Beli berikutnya
    // tidak memaksa harga sekarang berubah.
    hargaSekarang: angka(aset?.jumlah) > 0 ? angka(aset.hargaSekarang) : angka(hargaPerSatuan),
  }
  return {
    aset: asetBaru,
    transaksi: {
      tipe: 'beli', tanggal, jumlahSatuan: angka(jumlahSatuan),
      hargaPerSatuan: angka(hargaPerSatuan), nilaiTransaksi, fee: feeRp, rekeningId,
    },
    // Dampak tunai/arus: nilai = pindah kantong, fee = pengeluaran nyata.
    tunaiDelta: -(nilaiTransaksi + feeRp),
    pengeluaranArus: feeRp,
    pemasukanArus: 0,
  }
}

// Jual sebagian/seluruhnya: modal terlepas proporsional rata-rata modal.
export function jualInvestasi(aset, { jumlahSatuan, hargaPerSatuan, fee = 0, rekeningId, tanggal }) {
  validasiDasar({ jumlahSatuan, hargaPerSatuan, fee, rekeningId })
  const jumlahSebelum = angka(aset?.jumlah)
  const jumlahJual = angka(jumlahSatuan)
  if (jumlahJual > jumlahSebelum) throw new Error('jual-melebihi-milik')
  const nilaiTransaksi = rupiah(jumlahJual * angka(hargaPerSatuan))
  const feeRp = rupiah(fee)
  if (feeRp > nilaiTransaksi) throw new Error('fee-melebihi-hasil')
  const modalSebelum = rupiah(aset?.modalTotal)
  const jualSemua = jumlahJual >= jumlahSebelum
  const modalTerlepas = jualSemua ? modalSebelum : rupiah((modalSebelum * jumlahJual) / jumlahSebelum)
  const untungRugiTerealisasi = nilaiTransaksi - modalTerlepas
  const asetBaru = {
    ...aset,
    jumlah: jualSemua ? 0 : jumlahSebelum - jumlahJual,
    modalTotal: jualSemua ? 0 : modalSebelum - modalTerlepas,
    hargaSekarang: angka(hargaPerSatuan),
  }
  return {
    aset: asetBaru,
    transaksi: {
      tipe: 'jual', tanggal, jumlahSatuan: jumlahJual,
      hargaPerSatuan: angka(hargaPerSatuan), nilaiTransaksi, fee: feeRp, rekeningId,
      modalTerlepas, untungRugiTerealisasi,
    },
    // Modal kembali bukan pemasukan; untung masuk pemasukan, rugi+fee pengeluaran.
    tunaiDelta: nilaiTransaksi - feeRp,
    pemasukanArus: Math.max(0, untungRugiTerealisasi),
    pengeluaranArus: Math.max(0, -untungRugiTerealisasi) + feeRp,
  }
}

export function perbaruiHarga(aset, hargaSekarang) {
  if (!(angka(hargaSekarang) > 0)) throw new Error('harga-tidak-valid')
  return { ...aset, hargaSekarang: angka(hargaSekarang) }
}

// Tukar antar-investasi: aset asal dianggap dijual pada harga tukar
// (untung/rugi terealisasi, modal proporsional), aset tujuan dibeli
// senilai nilai tujuan (modal tujuan = nilai tujuan). Tunai hanya
// bergerak sebesar selisih nilai asal-tujuan dikurangi fee.
export function tukarInvestasi(aset, asetTujuan, {
  jumlahSatuan, hargaPerSatuan, jumlahTujuan, hargaTujuan, fee = 0, rekeningId, tanggal,
}) {
  validasiDasar({ jumlahSatuan, hargaPerSatuan, fee, rekeningId })
  if (!(angka(jumlahTujuan) > 0)) throw new Error('jumlah-tidak-valid')
  if (!(angka(hargaTujuan) > 0)) throw new Error('harga-tidak-valid')
  if (!asetTujuan || asetTujuan.id === aset?.id) throw new Error('tujuan-sama')
  const jual = jualInvestasi(aset, { jumlahSatuan, hargaPerSatuan, fee: 0, rekeningId, tanggal })
  const beli = beliInvestasi(asetTujuan, {
    jumlahSatuan: jumlahTujuan, hargaPerSatuan: hargaTujuan, fee: 0, rekeningId, tanggal,
  })
  const feeRp = rupiah(fee)
  return {
    aset: jual.aset,
    asetTujuan: beli.aset,
    transaksi: {
      tipe: 'tukar', tanggal, jumlahSatuan: angka(jumlahSatuan),
      hargaPerSatuan: angka(hargaPerSatuan), nilaiTransaksi: jual.transaksi.nilaiTransaksi,
      jumlahTujuan: angka(jumlahTujuan), hargaTujuan: angka(hargaTujuan),
      nilaiTujuan: beli.transaksi.nilaiTransaksi, fee: feeRp, rekeningId,
      modalTerlepas: jual.transaksi.modalTerlepas,
      untungRugiTerealisasi: jual.transaksi.untungRugiTerealisasi,
    },
    tunaiDelta: jual.transaksi.nilaiTransaksi - beli.transaksi.nilaiTransaksi - feeRp,
    pemasukanArus: jual.pemasukanArus,
    pengeluaranArus: jual.pengeluaranArus + feeRp,
  }
}
