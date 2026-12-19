// Uji hitungan investasi (murni). Jalankan:
//   node src/features/investasi/investasi.test.mjs
import assert from 'node:assert/strict'
import {
  beliInvestasi, jualInvestasi, koreksiAsetInvestasi, koreksiInvestasi,
  perbaruiHarga, ringkasAset, ringkasInvestasi,
} from './investasi.js'

let total = 0
function cek(nama, fn) {
  total++
  fn()
  console.log(`  ok    ${nama}`)
}

const emasKosong = { id: 'inv1', nama: 'Emas', jenis: 'emas', satuan: 'gram', jumlah: 0, modalTotal: 0, hargaSekarang: 0 }

cek('beli Rp20.000 dari Krom: tunai -20rb, modal/nilai 20rb, pengeluaran 0, harta bersih tetap', () => {
  const r = beliInvestasi(emasKosong, {
    jumlahSatuan: 0.02, hargaPerSatuan: 1000000, fee: 0, rekeningId: 'krom', tanggal: '2026-12-12',
  })
  assert.equal(r.transaksi.nilaiTransaksi, 20000)
  assert.equal(r.tunaiDelta, -20000)
  assert.equal(r.pengeluaranArus, 0)
  assert.equal(r.pemasukanArus, 0)
  const s = ringkasAset(r.aset)
  assert.equal(s.modalTotal, 20000)
  assert.equal(s.nilaiSekarang, 20000)
  assert.equal(s.untungRugiBelumTerealisasi, 0)
  // Harta bersih: tunai -20rb + aset 20rb = tetap.
  assert.equal(r.tunaiDelta + s.nilaiSekarang, 0)
})

cek('harga naik ke nilai Rp21.000: untung belum terealisasi +1rb, tanpa arus', () => {
  const beli = beliInvestasi(emasKosong, {
    jumlahSatuan: 0.02, hargaPerSatuan: 1000000, rekeningId: 'krom', tanggal: '2026-12-12',
  })
  const naik = perbaruiHarga(beli.aset, 1050000)
  const s = ringkasAset(naik)
  assert.equal(s.nilaiSekarang, 21000)
  assert.equal(s.modalTotal, 20000)
  assert.equal(s.untungRugiBelumTerealisasi, 1000)
})

cek('beli kedua harga beda: rata-rata modal benar, harga sekarang tidak dipaksa berubah', () => {
  const pertama = beliInvestasi(emasKosong, {
    jumlahSatuan: 0.02, hargaPerSatuan: 1000000, rekeningId: 'krom', tanggal: '2026-12-12',
  }).aset
  const naik = perbaruiHarga(pertama, 1050000)
  const kedua = beliInvestasi(naik, {
    jumlahSatuan: 0.02, hargaPerSatuan: 1100000, rekeningId: 'krom', tanggal: '2026-12-13',
  })
  assert.equal(kedua.aset.jumlah, 0.04)
  assert.equal(kedua.aset.modalTotal, 42000)
  assert.equal(kedua.aset.hargaSekarang, 1050000)
  assert.equal(ringkasAset(kedua.aset).rataRataModal, 1050000)
})

cek('jual sebagian untung: modal terlepas proporsional, untung terealisasi masuk pemasukan', () => {
  const aset = { ...emasKosong, jumlah: 0.04, modalTotal: 42000, hargaSekarang: 1100000 }
  const r = jualInvestasi(aset, {
    jumlahSatuan: 0.01, hargaPerSatuan: 1200000, fee: 0, rekeningId: 'krom', tanggal: '2026-12-14',
  })
  assert.equal(r.transaksi.nilaiTransaksi, 12000)
  assert.equal(r.transaksi.modalTerlepas, 10500)
  assert.equal(r.transaksi.untungRugiTerealisasi, 1500)
  assert.equal(r.tunaiDelta, 12000)
  assert.equal(r.pemasukanArus, 1500) // modal 10.500 kembali bukan pemasukan
  assert.equal(r.pengeluaranArus, 0)
  assert.equal(r.aset.jumlah, 0.03)
  assert.equal(r.aset.modalTotal, 31500)
})

cek('jual rugi: rugi terealisasi masuk pengeluaran', () => {
  const aset = { ...emasKosong, jumlah: 0.02, modalTotal: 20000, hargaSekarang: 900000 }
  const r = jualInvestasi(aset, {
    jumlahSatuan: 0.02, hargaPerSatuan: 900000, fee: 0, rekeningId: 'krom', tanggal: '2026-12-14',
  })
  assert.equal(r.transaksi.untungRugiTerealisasi, -2000)
  assert.equal(r.tunaiDelta, 18000)
  assert.equal(r.pemasukanArus, 0)
  assert.equal(r.pengeluaranArus, 2000)
  assert.equal(r.aset.jumlah, 0)
  assert.equal(r.aset.modalTotal, 0)
})

cek('fee beli+jual terpisah dari modal, tidak dobel', () => {
  const beli = beliInvestasi(emasKosong, {
    jumlahSatuan: 0.02, hargaPerSatuan: 1000000, fee: 500, rekeningId: 'krom', tanggal: '2026-12-12',
  })
  assert.equal(beli.tunaiDelta, -20500)
  assert.equal(beli.pengeluaranArus, 500)
  assert.equal(beli.aset.modalTotal, 20000) // fee tidak masuk modal
  const jual = jualInvestasi(beli.aset, {
    jumlahSatuan: 0.02, hargaPerSatuan: 1050000, fee: 300, rekeningId: 'krom', tanggal: '2026-12-15',
  })
  assert.equal(jual.transaksi.untungRugiTerealisasi, 1000)
  assert.equal(jual.tunaiDelta, 20700)
  assert.equal(jual.pemasukanArus, 1000)
  assert.equal(jual.pengeluaranArus, 300)
  // Hasil bersih nyata: -20.500 + 20.700 = +200 = untung 1.000 - fee 500 - fee 300.
  assert.equal(beli.tunaiDelta + jual.tunaiDelta, 200)
})

cek('jual seluruhnya: tidak ada sisa pembulatan', () => {
  const aset = { ...emasKosong, jumlah: 3, modalTotal: 10000, hargaSekarang: 4000 }
  const r = jualInvestasi(aset, {
    jumlahSatuan: 3, hargaPerSatuan: 4000, rekeningId: 'krom', tanggal: '2026-12-15',
  })
  assert.equal(r.transaksi.modalTerlepas, 10000)
  assert.equal(r.aset.jumlah, 0)
  assert.equal(r.aset.modalTotal, 0)
})

cek('validasi: jumlah/harga/fee negatif, jual melebihi milik, rekening kosong, fee melebihi hasil', () => {
  assert.throws(() => beliInvestasi(emasKosong, { jumlahSatuan: 0, hargaPerSatuan: 1000, rekeningId: 'k' }), /jumlah/)
  assert.throws(() => beliInvestasi(emasKosong, { jumlahSatuan: 1, hargaPerSatuan: -5, rekeningId: 'k' }), /harga/)
  assert.throws(() => beliInvestasi(emasKosong, { jumlahSatuan: 1, hargaPerSatuan: 1000, fee: -1, rekeningId: 'k' }), /fee/)
  assert.throws(() => beliInvestasi(emasKosong, { jumlahSatuan: 1, hargaPerSatuan: 1000, rekeningId: '' }), /rekening/)
  const aset = { ...emasKosong, jumlah: 1, modalTotal: 1000, hargaSekarang: 1000 }
  assert.throws(() => jualInvestasi(aset, { jumlahSatuan: 2, hargaPerSatuan: 1000, rekeningId: 'k' }), /melebihi-milik/)
  assert.throws(() => jualInvestasi(aset, { jumlahSatuan: 1, hargaPerSatuan: 1000, fee: 1500, rekeningId: 'k' }), /fee-melebihi/)
  assert.throws(() => perbaruiHarga(aset, 0), /harga/)
})

cek('ringkasan total: nilai, modal, untung belum terealisasi; aset terhapus dilewati', () => {
  const r = ringkasInvestasi([
    { jumlah: 0.02, modalTotal: 20000, hargaSekarang: 1050000 },
    { jumlah: 10, modalTotal: 500000, hargaSekarang: 48000 },
    { jumlah: 1, modalTotal: 999999, hargaSekarang: 999999, deleted: true },
  ])
  assert.equal(r.totalNilai, 21000 + 480000)
  assert.equal(r.totalModal, 520000)
  assert.equal(r.untungRugiBelumTerealisasi, -19000)
})

// --- Wiring produksi: filter chip, kelas arus, Posisi, backup/impor ---
const { cocokJenisTransaksi } = await import('../transaksi/transaksiFilter.js')
const { kelasArus, hitungAnalisis } = await import('../statistik/analisisKeuangan.js')
const { buatBackupDariBarisLokal } = await import('../backup/backupSupabase.js')
const { petakanBackup, verifikasiImpor } = await import('../backup/imporSupabase.js')

cek('filter chip: pokok hanya Semua/Investasi, fee+hasil tetap chip arus', () => {
  const pokok = { jenis: 'pengeluaran', investasiTransaksiId: 'i1', investasiPeran: 'pokok' }
  const fee = { jenis: 'pengeluaran', investasiTransaksiId: 'i1', investasiPeran: 'fee' }
  const hasil = { jenis: 'pemasukan', investasiTransaksiId: 'i2', investasiPeran: 'hasil' }
  assert.equal(cocokJenisTransaksi(pokok, 'pengeluaran'), false)
  assert.equal(cocokJenisTransaksi(pokok, 'investasi'), true)
  assert.equal(cocokJenisTransaksi(pokok, 'semua'), true)
  assert.equal(cocokJenisTransaksi(fee, 'pengeluaran'), true)
  assert.equal(cocokJenisTransaksi(hasil, 'pemasukan'), true)
  assert.equal(cocokJenisTransaksi({ jenis: 'pengeluaran' }, 'investasi'), false)
})

cek('kelasArus: pokok neraca, fee biaya, hasil untung pemasukan/rugi konsumsi', () => {
  assert.equal(kelasArus({ jenis: 'pengeluaran', investasiPeran: 'pokok' }), 'neraca')
  assert.equal(kelasArus({ jenis: 'pemasukan', investasiPeran: 'pokok_tujuan' }), 'neraca')
  assert.equal(kelasArus({ jenis: 'pengeluaran', investasiPeran: 'fee' }), 'biaya')
  assert.equal(kelasArus({ jenis: 'pemasukan', investasiPeran: 'hasil' }), 'pemasukan')
  assert.equal(kelasArus({ jenis: 'pengeluaran', investasiPeran: 'hasil' }), 'konsumsi')
})

cek('Posisi: nilai investasi komponen terpisah masuk kekayaan, bukan tunai Ketahanan', () => {
  const hasil = hitungAnalisis({
    transaksi: [], akunList: [{ id: 'a1', saldo: 100000 }], utangList: [], kategoriList: [],
    investasiList: [{ jumlah: 0.02, hargaSekarang: 1050000, modalTotal: 20000 }],
  })
  assert.equal(hasil.posisi.saldo, 100000)
  assert.equal(hasil.posisi.investasi, 21000)
  assert.equal(hasil.posisi.kekayaanBersih, 121000)
  assert.equal(hasil.ketahanan.tunai, 100000)
})

{
  total++
  const backup = buatBackupDariBarisLokal({
    akun: [{ id: 'a1', nama: 'Krom', tipe: 'Bank', saldo_cache: 80000, version: 2 }],
    kategori: [{ id: 'k1', nama: 'Investasi', jenis: 'pengeluaran', version: 1 }],
    transaksi: [{
      id: 't1', jenis: 'pengeluaran', jumlah: 20000, akun_id: 'a1', kategori_id: 'k1',
      tanggal: '2026-12-12', jam: '10:00:00', catatan: 'Emas · 0,02 gram',
      investasi_transaksi_id: 'i1', investasi_tipe: 'beli', investasi_peran: 'pokok', version: 1,
    }],
    budget: [], utang: [], pembayaran_utang: [], mutasi_log: [],
    investasi_aset: [{
      id: 'as1', nama: 'Emas', jenis: 'emas', satuan: 'gram', jumlah: 0.02,
      modal_total: 20000, harga_sekarang: 1050000, version: 1,
    }],
    investasi_transaksi: [{
      id: 'i1', aset_id: 'as1', akun_id: 'a1', tipe: 'beli', jumlah_satuan: 0.02,
      harga_per_satuan: 1000000, nilai_transaksi: 20000, fee: 0,
      tanggal: '2026-12-12', jam: '10:00:00', transaksi_pokok_id: 't1', version: 1,
    }],
  }, { uid: 'u1' })
  assert.equal(backup.data.investasiAset.length, 1)
  assert.equal(backup.data.investasiTransaksi[0].transaksiPokokId, 't1')
  assert.equal(backup.data.transaksi[0].investasiPeran, 'pokok')
  const baris = await petakanBackup(backup.data, 'u1')
  assert.equal(baris.investasi_aset.length, 1)
  assert.equal(baris.investasi_transaksi[0].aset_id, baris.investasi_aset[0].id)
  assert.equal(baris.investasi_transaksi[0].transaksi_pokok_id, baris.transaksi[0].id)
  assert.equal(baris.transaksi[0].investasi_transaksi_id, baris.investasi_transaksi[0].id)
  assert.deepEqual(verifikasiImpor(backup.data, baris), [])
  console.log('  ok    backup ekspor -> impor investasi ikut utuh + tautan cocok')
}

// --- Koreksi edit/hapus (0044): replay riwayat, bukan delta naif ---
const asetK = (extra = {}) => ({
  id: 'a1', nama: 'Emas', jenis: 'emas', satuan: 'gram',
  jumlah: 5, modalTotal: 500, hargaSekarang: 999, version: 2, ...extra,
})
const txBeli = (extra = {}) => ({
  id: 't1', asetId: 'a1', tipe: 'beli', tanggal: '2026-12-01', jam: '10:00',
  createdAt: '2026-12-01T03:00:00.000Z', jumlahSatuan: 10, hargaPerSatuan: 100,
  nilaiTransaksi: 1000, fee: 0, akunId: 'k1', transaksiPokokId: 'c1', version: 1, ...extra,
})
const txJual = (extra = {}) => ({
  id: 't2', asetId: 'a1', tipe: 'jual', tanggal: '2026-12-02', jam: '10:00',
  createdAt: '2026-12-02T03:00:00.000Z', jumlahSatuan: 5, hargaPerSatuan: 150,
  nilaiTransaksi: 750, fee: 0, modalTerlepas: 500, untungRugiTerealisasi: 250,
  akunId: 'k1', transaksiPokokId: 'c2', transaksiHasilId: 'c3', version: 1, ...extra,
})

cek('koreksi: beli10@100 jual5@150 edit beli@200 -> sisa modal 1000, untung -250, flip hasil', () => {
  const r = koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli(), txJual()],
    targetId: 't1', aksi: 'edit', perubahan: { hargaPerSatuan: 200 },
  })
  assert.equal(r.asetTerdampak[0].jumlah, 5)
  assert.equal(r.asetTerdampak[0].modalTotal, 1000)
  assert.equal(r.asetTerdampak[0].hargaSekarang, 999) // tidak disentuh
  assert.equal(r.asetTerdampak[0].version, 3)
  const jual = r.transaksiBerubah.find((t) => t.id === 't2')
  assert.equal(jual.modalTerlepas, 1000)
  assert.equal(jual.untungRugiTerealisasi, -250)
  const hasil = r.tunai.find((t) => t.investasiId === 't2' && t.peran === 'hasil')
  assert.deepEqual([hasil.jenis, hasil.jumlah, hasil.catatan],
    ['pengeluaran', 250, 'Rugi jual Emas'])
  assert.deepEqual(r.penyesuaianAkun, [{ akunId: 'k1', delta: -1000 }])
})

cek('koreksi: hapus beli sebelum jual ditolak merusak riwayat', () => {
  assert.throws(() => koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli(), txJual()],
    targetId: 't1', aksi: 'hapus',
  }), /koreksi-merusak-riwayat/)
})

cek('koreksi: edit tanggal mengubah urutan replay; jual sebelum beli ditolak', () => {
  const beli2 = txBeli({
    id: 't3', tanggal: '2026-12-03', createdAt: '2026-12-03T03:00:00.000Z',
    hargaPerSatuan: 200, nilaiTransaksi: 2000, transaksiPokokId: 'c4',
  })
  const aset = asetK({ jumlah: 15, modalTotal: 2500 })
  const r = koreksiInvestasi({
    asetList: [aset], transaksiList: [txBeli(), txJual(), beli2],
    targetId: 't3', aksi: 'edit', perubahan: { tanggal: '2026-12-01' },
  })
  const jual = r.transaksiReplay.find((t) => t.id === 't2')
  assert.equal(jual.modalTerlepas, 750) // rata-rata (1000+2000)/20 x 5
  assert.equal(jual.untungRugiTerealisasi, 0)
  assert.equal(r.tunai.some((t) => t.investasiId === 't2' && t.peran === 'hasil'), false)
  assert.throws(() => koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli(), txJual()],
    targetId: 't2', aksi: 'edit', perubahan: { tanggal: '2026-11-30' },
  }), /koreksi-merusak-riwayat/)
})

cek('koreksi: fee 0->50 muncul, 50->0 hilang; ganti rekening memindah delta', () => {
  const naik = koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli(), txJual()],
    targetId: 't1', aksi: 'edit', perubahan: { fee: 50 },
  })
  assert.ok(naik.tunai.some((t) => t.peran === 'fee' && t.jumlah === 50))
  assert.deepEqual(naik.penyesuaianAkun, [{ akunId: 'k1', delta: -50 }])
  const turun = koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli({ fee: 50 }), txJual()],
    targetId: 't1', aksi: 'edit', perubahan: { fee: 0 },
  })
  assert.equal(turun.tunai.some((t) => t.peran === 'fee'), false)
  assert.deepEqual(turun.penyesuaianAkun, [{ akunId: 'k1', delta: 50 }])
  const pindah = koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli(), txJual()],
    targetId: 't1', aksi: 'edit', perubahan: { akunId: 'k2' },
  })
  assert.deepEqual(pindah.penyesuaianAkun, [
    { akunId: 'k1', delta: 1000 }, { akunId: 'k2', delta: -1000 },
  ])
  assert.equal(pindah.tunai.find((t) => t.investasiId === 't1').akunId, 'k2')
})

cek('koreksi: hapus jual mengembalikan kepemilikan + saldo; edit/hapus terhapus berkode', () => {
  const r = koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli(), txJual()],
    targetId: 't2', aksi: 'hapus',
  })
  assert.equal(r.asetTerdampak[0].jumlah, 10)
  assert.equal(r.asetTerdampak[0].modalTotal, 1000)
  assert.deepEqual(r.penyesuaianAkun, [{ akunId: 'k1', delta: -750 }])
  assert.equal(r.transaksiDihapus.id, 't2')
  assert.throws(() => koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli({ deleted: true })],
    targetId: 't1', aksi: 'edit', perubahan: { fee: 1 },
  }), /transaksi-terhapus/)
  assert.throws(() => koreksiInvestasi({
    asetList: [asetK()], transaksiList: [txBeli({ deleted: true })],
    targetId: 't1', aksi: 'hapus',
  }), /sudah-terhapus/)
})

cek('koreksi: tukar dua kaki — edit beli asal + edit kaki tujuan', () => {
  const asetB = {
    id: 'a2', nama: 'Reksadana', jenis: 'reksadana', satuan: 'unit',
    jumlah: 0, modalTotal: 0, hargaSekarang: 60, version: 3,
  }
  const tukar = {
    id: 't4', asetId: 'a1', asetTujuanId: 'a2', tipe: 'tukar',
    tanggal: '2026-12-02', jam: '10:00', createdAt: '2026-12-02T03:00:00.000Z',
    jumlahSatuan: 5, hargaPerSatuan: 150, nilaiTransaksi: 750,
    jumlahTujuan: 15, hargaTujuan: 50, nilaiTujuan: 750, fee: 0,
    modalTerlepas: 500, untungRugiTerealisasi: 250, akunId: 'k1', version: 1,
  }
  const jualB = {
    id: 't5', asetId: 'a2', tipe: 'jual', tanggal: '2026-12-03', jam: '10:00',
    createdAt: '2026-12-03T03:00:00.000Z', jumlahSatuan: 15, hargaPerSatuan: 60,
    nilaiTransaksi: 900, fee: 0, modalTerlepas: 750, untungRugiTerealisasi: 150,
    akunId: 'k1', version: 1,
  }
  const r = koreksiInvestasi({
    asetList: [asetK(), asetB], transaksiList: [txBeli(), tukar, jualB],
    targetId: 't1', aksi: 'edit', perubahan: { hargaPerSatuan: 200 },
  })
  const tukarBaru = r.transaksiReplay.find((t) => t.id === 't4')
  assert.equal(tukarBaru.modalTerlepas, 1000)
  assert.equal(tukarBaru.untungRugiTerealisasi, -250)
  // Kaki tujuan tukar (nilai tujuan) tidak berubah: aset B + jual B
  // di luar replay, hanya aset asal yang terdampak.
  assert.equal(r.transaksiReplay.some((t) => t.id === 't5'), false)
  assert.equal(r.asetTerdampak.length, 1)
  assert.equal(r.asetTerdampak[0].modalTotal, 1000)
  const r2 = koreksiInvestasi({
    asetList: [asetK(), asetB], transaksiList: [txBeli(), tukar, jualB],
    targetId: 't4', aksi: 'edit', perubahan: { hargaTujuan: 40 },
  })
  assert.equal(r2.target.nilaiTujuan, 600)
  assert.equal(r2.transaksiReplay.find((t) => t.id === 't5').untungRugiTerealisasi, 300)
  assert.deepEqual(r2.penyesuaianAkun, [{ akunId: 'k1', delta: 150 }])
})

cek('koreksi aset: edit metadata; hapus hanya riwayat kosong', () => {
  const edit = koreksiAsetInvestasi({
    asetList: [asetK()], transaksiList: [txBeli()], asetId: 'a1',
    aksi: 'edit', perubahan: { nama: 'Emas Antam', jenis: 'emas', satuan: 'gram' },
  })
  assert.equal(edit.aset.nama, 'Emas Antam')
  assert.equal(edit.aset.version, 3)
  assert.throws(() => koreksiAsetInvestasi({
    asetList: [asetK()], transaksiList: [txBeli()], asetId: 'a1', aksi: 'hapus',
  }), /aset-masih-punya-transaksi/)
  const hapus = koreksiAsetInvestasi({
    asetList: [asetK({ jumlah: 0, modalTotal: 0 })], transaksiList: [],
    asetId: 'a1', aksi: 'hapus',
  })
  assert.equal(hapus.aset, null)
})

// E2E demo (jalur panel demo): edit + hapus pada data contoh panel.
{
  const { DATA_DEMO_INVESTASI } = await import('./useInvestasiList.js')
  total++
  const edit = koreksiInvestasi({
    asetList: DATA_DEMO_INVESTASI.aset, transaksiList: DATA_DEMO_INVESTASI.transaksi,
    targetId: 'inv-tx-1', aksi: 'edit', perubahan: { hargaPerSatuan: 1200000 },
  })
  // Beli 0,8@1,2jt modal 960rb; jual 0,2 modal 240rb untung 0;
  // tukar 0,3 modal 360rb untung -30rb; sisa emas 0,3 modal 360rb.
  assert.equal(edit.asetTerdampak[0].modalTotal, 360000)
  assert.equal(edit.transaksiReplay.find((t) => t.id === 'inv-tx-2')
    .untungRugiTerealisasi, 0)
  assert.equal(edit.transaksiReplay.find((t) => t.id === 'inv-tx-3')
    .untungRugiTerealisasi, -30000)
  console.log('  ok    demo: edit beli contoh replay jual+tukar')
  total++
  const hapus = koreksiInvestasi({
    asetList: DATA_DEMO_INVESTASI.aset, transaksiList: DATA_DEMO_INVESTASI.transaksi,
    targetId: 'inv-tx-3', aksi: 'hapus',
  })
  assert.equal(hapus.asetTerdampak.find((a) => a.id === 'inv-emas-contoh').jumlah, 0.6)
  assert.equal(hapus.asetTerdampak.find((a) => a.id === 'inv-reksa-contoh').jumlah, 0)
  assert.deepEqual(hapus.penyesuaianAkun, [{ akunId: 'a1', delta: -29000 }])
  console.log('  ok    demo: hapus tukar contoh dua kaki kembali')
}

console.log(`\ninvestasi: ${total} tes lulus`)

// Regresi 19 Des 2026: harga USDT masuk aset IDR + form tukar sederhana.
{
  const { asetRupiah, hargaEfektif, perbaruiHarga, pratinjauTukar, ringkasAset, tukarInvestasi } = await import('./investasi.js')
  const idr = { id: 'idr', nama: 'IDR Triv', jenis: 'lainnya', satuan: 'unit', jumlah: 57000, modalTotal: 57000, hargaSekarang: 18528 }
  const usdt = { id: 'usdt', nama: 'USDT', jenis: 'kripto', satuan: 'unit', jumlah: 2.692286, modalTotal: 49896, hargaSekarang: 18528 }
  total++
  assert.equal(asetRupiah(idr), true)
  assert.equal(hargaEfektif(idr), 1)
  assert.equal(ringkasAset(idr).nilaiSekarang, 57000)
  assert.equal(ringkasAset(idr).untungRugiBelumTerealisasi, 0)
  assert.equal(perbaruiHarga(idr, 18528).hargaSekarang, 1)
  const pratinjau = pratinjauTukar(idr, usdt, 57000)
  assert.equal(pratinjau.nilai, 57000)
  assert.ok(Math.abs(pratinjau.jumlahTujuan - 3.0765) < 0.001, String(pratinjau.jumlahTujuan))
  const hasil = tukarInvestasi(idr, usdt, {
    jumlahSatuan: 57000, hargaPerSatuan: 18528,
    jumlahTujuan: pratinjau.jumlahTujuan, hargaTujuan: 18528,
    fee: 0, rekeningId: 'a1', tanggal: '2026-12-19',
  })
  assert.equal(hasil.aset.jumlah, 0)
  assert.equal(hasil.aset.hargaSekarang, 1)
  assert.equal(hasil.transaksi.nilaiTransaksi, 57000)
  assert.equal(hasil.tunaiDelta, 0)
  console.log('  ok    regresi IDR terkunci Rp1 + tukar IDR→USDT ±3,08')
}
