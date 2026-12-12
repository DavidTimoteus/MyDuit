// Uji hitungan sisa aman belanja (murni). Jalankan:
//   node src/features/budget/sisaAman.test.mjs
import assert from 'node:assert/strict'
import { hitungSisaAman } from './sisaAman.js'

let total = 0
function cek(nama, fn) {
  total++
  fn()
  console.log(`  ok    ${nama}`)
}

// 12 Des 2026: sisa hari bulan ini termasuk hari ini = 20.
const NOW = new Date(2026, 11, 12)

cek('definisi dasar: saldo - kewajiban - cadangan anggaran di luar kewajiban', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [
      { id: 'a1', saldo: 10000000 },
      { id: 'a2', saldo: 500000 },
      { id: 'a3', saldo: 999999, deleted: true },
    ],
    utangList: [
      { id: 'u1', namaPihak: 'Motor', tipe: 'Cicilan', sisa: 6000000, cicilanPerBulan: 1500000, tglJatuhTempo: '2026-12-15' },
    ],
    budgets: [{ id: 'b1', kategoriId: 'k1', limitNominal: 2000000 }],
    transaksiBulan: [{ jenis: 'pengeluaran', kategoriId: 'k1', jumlah: 500000 }],
    kategoriList: [{ id: 'k1', nama: 'Makanan' }],
  })
  assert.equal(r.totalSaldo, 10500000)
  assert.equal(r.kewajibanBulanIni, 1500000)
  assert.equal(r.kewajibanBulanDepan, 1500000) // forecast cicilan Januari
  // Anggaran Makanan bukan kategori kewajiban: dicadangkan penuh,
  // tidak dianggap tumpang tindih dengan cicilan (audit 12 Des 2026).
  assert.equal(r.sisaAnggaranMentah, 1500000)
  assert.equal(r.anggaranTumpangTindih, 0)
  assert.equal(r.sisaAnggaran, 1500000)
  assert.equal(r.sisaAman, 7500000)
  assert.equal(r.sisaHari, 20)
  assert.equal(r.jatahHarian, 375000)
  assert.equal(r.tagihanTerdekat[0].jenis, 'cicilan')
  assert.equal(r.tagihanTerdekat[0].hari, 3)
  assert.equal(r.tagihanTerdekat[0].nominal, 1500000)
})

cek('dobel hitung: anggaran kategori Cicilan tidak mengurangi dua kali', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 10000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Motor', tipe: 'Cicilan', sisa: 3000000, cicilanPerBulan: 1500000, tglJatuhTempo: '2026-12-15' },
    ],
    budgets: [
      { id: 'b1', kategoriId: 'kCicilan', limitNominal: 1500000 },
      { id: 'b2', kategoriId: 'kMakan', limitNominal: 1000000 },
    ],
    transaksiBulan: [],
    kategoriList: [
      { id: 'kCicilan', nama: 'Cicilan' },
      { id: 'kMakan', nama: 'Makanan' },
    ],
  })
  // Cicilan hanya dikurangi sekali (sebagai kewajiban); cadangan yang
  // dikurangi hanya sisa anggaran di luar tumpang tindih itu (Makanan).
  assert.equal(r.kewajibanBulanIni, 1500000)
  assert.equal(r.sisaAnggaranMentah, 2500000)
  assert.equal(r.anggaranTumpangTindih, 1500000)
  assert.equal(r.sisaAnggaran, 1000000)
  assert.equal(r.sisaAman, 10000000 - 1500000 - 1000000)
})

cek('piutang tidak dihitung uang, tampil terpisah', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 1000000 }],
    utangList: [
      { id: 'p1', namaPihak: 'Teman', tipe: 'Utang', arah: 'piutang', sisa: 5000000, tglJatuhTempo: '2026-12-20' },
    ],
  })
  assert.equal(r.sisaAman, 1000000)
  assert.equal(r.kewajibanBulanIni, 0)
  assert.equal(r.tagihanTerdekat.length, 0)
  assert.equal(r.piutangTerdekat.length, 1)
  assert.equal(r.piutangTerdekat[0].jenis, 'piutang')
  assert.equal(r.piutangTerdekat[0].nominal, 5000000)
})

cek('lewat tempo utang biasa: seluruh sisa kewajiban bulan ini', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 2000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Paylater', tipe: 'Utang', sisa: 800000, tglJatuhTempo: '2026-12-01' },
    ],
  })
  assert.equal(r.kewajibanBulanIni, 800000)
  assert.equal(r.tagihanTerdekat[0].lewatTempo, true)
  assert.equal(r.tagihanTerdekat[0].hari, -11)
})

cek('tunggakan cicilan: periode lampau + bulan ini semua ditagih', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 10000000 }],
    utangList: [{
      id: 'u1', namaPihak: 'Motor', tipe: 'Cicilan', sisa: 6000000, cicilanPerBulan: 1000000,
      tglJatuhTempo: '2026-10-15', terakhirBayar: '2026-09-15',
    }],
  })
  // Tempo pertama belum lunas Okt, lalu Nov, Des = 3x; Jan = forecast.
  assert.equal(r.kewajibanBulanIni, 3000000)
  assert.equal(r.kewajibanBulanDepan, 1000000)
  assert.equal(r.tagihanTerdekat[0].tanggal, '2026-10-15')
  assert.equal(r.tagihanTerdekat[0].lewatTempo, true)
})

cek('cicilan sudah bayar bulan ini: kewajiban pindah bulan depan', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 10000000 }],
    utangList: [{
      id: 'u1', namaPihak: 'Motor', tipe: 'Cicilan', sisa: 4500000, cicilanPerBulan: 1500000,
      tglJatuhTempo: '2026-12-15', terakhirBayar: '2026-12-08',
    }],
  })
  assert.equal(r.kewajibanBulanIni, 0)
  assert.equal(r.kewajibanBulanDepan, 1500000)
  assert.equal(r.tagihanTerdekat[0].tanggal, '2027-01-15')
})

cek('kredit parsial mengurangi bayaran berikutnya', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 10000000 }],
    utangList: [{
      id: 'u1', namaPihak: 'Motor', tipe: 'Cicilan', sisa: 2500000, cicilanPerBulan: 1000000,
      tglJatuhTempo: '2026-12-15',
      _pembayaran: [{ jumlah: 500000, kredit: 500000, tanggal: '2026-12-01' }],
    }],
  })
  assert.equal(r.kewajibanBulanIni, 500000)
  assert.equal(r.kewajibanBulanDepan, 1000000)
})

cek('utang jatuh tempo bulan depan tidak mengurangi bulan ini', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 5000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Teman', tipe: 'Utang', sisa: 2000000, tglJatuhTempo: '2027-01-10' },
    ],
  })
  assert.equal(r.kewajibanBulanIni, 0)
  assert.equal(r.kewajibanBulanDepan, 2000000)
  assert.equal(r.sisaAman, 5000000)
})

cek('tanpa jatuh tempo: dihitung sekarang, ditandai, urut terakhir', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 5000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Tanpa tempo', tipe: 'Utang', sisa: 700000 },
      { id: 'u2', namaPihak: 'Ber tempo', tipe: 'Utang', sisa: 300000, tglJatuhTempo: '2026-12-20' },
    ],
  })
  assert.equal(r.kewajibanBulanIni, 1000000)
  assert.equal(r.tagihanTerdekat[0].id, 'u2')
  assert.equal(r.tagihanTerdekat[1].tanpaTempo, true)
  assert.equal(r.tagihanTerdekat[1].tanggal, null)
})

cek('minus: jatah 0, kekurangan jujur, tidak NaN', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: -200000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Paylater', tipe: 'Utang', sisa: 300000, tglJatuhTempo: '2026-12-20' },
    ],
  })
  assert.equal(r.sisaAman, -500000)
  assert.equal(r.kekurangan, 500000)
  assert.equal(r.jatahHarian, 0)
  assert.ok(Number.isFinite(r.sisaAman))
})

cek('kosong total: nol semua, tanpa anggaran/cicilan', () => {
  const r = hitungSisaAman({ now: NOW })
  assert.equal(r.totalSaldo, 0)
  assert.equal(r.sisaAman, 0)
  assert.equal(r.jatahHarian, 0)
  assert.equal(r.adaAnggaran, false)
  assert.deepEqual(r.tagihanTerdekat, [])
  assert.deepEqual(r.piutangTerdekat, [])
})

cek('saldo nol dengan anggaran: sisa aman negatif sebesar sisa anggaran', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 0 }],
    budgets: [{ id: 'b1', kategoriId: 'k1', limitNominal: 1000000 }],
    kategoriList: [{ id: 'k1', nama: 'Makanan' }],
  })
  assert.equal(r.sisaAman, -1000000)
  assert.equal(r.jatahHarian, 0)
})

cek('anggaran lewat limit: cadangan nol, bukan negatif', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 3000000 }],
    budgets: [{ id: 'b1', kategoriId: 'k1', limitNominal: 1000000 }],
    transaksiBulan: [{ jenis: 'pengeluaran', kategoriId: 'k1', jumlah: 1400000 }],
    kategoriList: [{ id: 'k1', nama: 'Makanan' }],
  })
  assert.equal(r.sisaAnggaran, 0)
  assert.equal(r.sisaAman, 3000000)
})

cek('jatah harian dibulatkan ke bawah, sisa hari termasuk hari ini', () => {
  const akhirBulan = hitungSisaAman({
    now: new Date(2026, 11, 31),
    akunList: [{ id: 'a1', saldo: 100000 }],
  })
  assert.equal(akhirBulan.sisaHari, 1)
  assert.equal(akhirBulan.jatahHarian, 100000)
  const r = hitungSisaAman({
    now: NOW, // 20 hari
    akunList: [{ id: 'a1', saldo: 1000019 }],
  })
  assert.equal(r.jatahHarian, 50000) // floor(1000019/20), bukan 50001
  assert.ok(r.jatahHarian * r.sisaHari <= r.sisaAman)
})

cek('lunas dan terhapus tidak masuk strip/kewajiban', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 1000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Lunas', tipe: 'Utang', sisa: 0, status: 'Lunas', tglJatuhTempo: '2026-12-15' },
      { id: 'u2', namaPihak: 'Hapus', tipe: 'Utang', sisa: 900000, deleted: true, tglJatuhTempo: '2026-12-15' },
    ],
  })
  assert.equal(r.kewajibanBulanIni, 0)
  assert.equal(r.tagihanTerdekat.length, 0)
})

cek('cicilan sisa lebih kecil dari per bulan: bayaran = sisa', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 5000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Motor', tipe: 'Cicilan', sisa: 400000, cicilanPerBulan: 1500000, tglJatuhTempo: '2026-12-15' },
    ],
  })
  assert.equal(r.kewajibanBulanIni, 400000)
  assert.equal(r.kewajibanBulanDepan, 0)
})

cek('strip urut jatuh tempo terdekat dulu', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 9000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Jauh', tipe: 'Utang', sisa: 100000, tglJatuhTempo: '2027-02-01' },
      { id: 'u2', namaPihak: 'Dekat', tipe: 'Utang', sisa: 100000, tglJatuhTempo: '2026-12-13' },
      { id: 'u3', namaPihak: 'Lewat', tipe: 'Utang', sisa: 100000, tglJatuhTempo: '2026-12-10' },
    ],
  })
  assert.deepEqual(r.tagihanTerdekat.map((t) => t.id), ['u3', 'u2', 'u1'])
})

cek('rollover positif ikut dicadangkan: sisa aman tidak dilebih-lebihkan', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 10000000 }],
    budgets: [{ id: 'b1', kategoriId: 'k1', limitNominal: 2000000 }],
    rolloverPerKategori: { k1: 1925000 },
    transaksiBulan: [
      { id: 't1', jenis: 'pengeluaran', kategoriId: 'k1', jumlah: 450000 },
    ],
    kategoriList: [{ id: 'k1', nama: 'Makanan' }],
  })
  // Cadangan = tersedia kartu Anggaran: 2jt + 1.925.000 - 450rb.
  assert.equal(r.sisaAnggaran, 3475000)
  assert.equal(r.totalRollover, 1925000)
  assert.equal(r.sisaAman, 10000000 - 3475000)
})

cek('rollover negatif (overspend lalu) mengurangi cadangan, lantai nol', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 10000000 }],
    budgets: [
      { id: 'b1', kategoriId: 'k1', limitNominal: 500000 },
      { id: 'b2', kategoriId: 'k2', limitNominal: 500000 },
    ],
    rolloverPerKategori: { k1: -300000, k2: -800000 },
    transaksiBulan: [],
    kategoriList: [{ id: 'k1', nama: 'Makanan' }, { id: 'k2', nama: 'Transportasi' }],
  })
  assert.equal(r.sisaAnggaran, 200000)
  assert.equal(r.totalRollover, -1100000)
})

cek('rollover kategori cicilan tanpa kewajiban tetap dicadangkan', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 10000000 }],
    budgets: [{ id: 'b1', kategoriId: 'kU', limitNominal: 1500000 }],
    rolloverPerKategori: { kU: 500000 },
    transaksiBulan: [],
    kategoriList: [{ id: 'kU', nama: 'Cicilan' }],
  })
  assert.equal(r.sisaAnggaranMentah, 2000000)
  assert.equal(r.sisaAnggaran, 2000000)
  assert.equal(r.anggaranTumpangTindih, 0)
  assert.equal(r.totalRollover, 500000)
})

cek('dobel hitung: anggaran manual Tagihan berisi cicilan tidak dobel', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 10000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Motor', tipe: 'Cicilan', sisa: 3000000, cicilanPerBulan: 1500000, tglJatuhTempo: '2026-12-15' },
    ],
    budgets: [
      { id: 'b1', kategoriId: 'kTagihan', limitNominal: 1500000 },
      { id: 'b2', kategoriId: 'kMakan', limitNominal: 1000000 },
    ],
    transaksiBulan: [],
    kategoriList: [
      { id: 'kTagihan', nama: 'Tagihan' },
      { id: 'kMakan', nama: 'Makanan' },
    ],
  })
  // Tagihan 1,5jt adalah alokasi cicilan yang sama: total pengurang
  // kewajiban + cadangan = 1,5jt + 1jt, bukan 1,5 + 1,5 + 1.
  assert.equal(r.kewajibanBulanIni, 1500000)
  assert.equal(r.sisaAnggaranMentah, 2500000)
  assert.equal(r.anggaranTumpangTindih, 1500000)
  assert.equal(r.sisaAnggaran, 1000000)
  assert.equal(r.sisaAman, 7500000)
})

cek('audit: saldo 1jt kewajiban 400rb anggaran Makanan 400rb -> sisa aman 200rb', () => {
  const r = hitungSisaAman({
    now: NOW,
    akunList: [{ id: 'a1', saldo: 1000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Paylater', tipe: 'Utang', sisa: 400000, tglJatuhTempo: '2026-12-20' },
    ],
    budgets: [{ id: 'b1', kategoriId: 'kMakan', limitNominal: 400000 }],
    transaksiBulan: [],
    kategoriList: [{ id: 'kMakan', nama: 'Makanan' }],
  })
  assert.equal(r.kewajibanBulanIni, 400000)
  assert.equal(r.sisaAnggaran, 400000)
  assert.equal(r.sisaAman, 200000)
  // Jatah harian dari sisa aman di luar anggaran+kewajiban: tidak dobel.
  assert.equal(r.jatahHarian, Math.floor(200000 / 20))
})

console.log(`\nsisaAman: ${total} tes lulus`)
