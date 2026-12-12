// Uji definisi analisis keuangan (murni).
//   node src/features/statistik/analisisKeuangan.test.mjs
import assert from 'node:assert/strict'
import {
  hitungAnalisis, kelasArus, muatWajib, savingsRate, simpanWajib, wajibDefault,
} from './analisisKeuangan.js'

let total = 0
function cek(nama, fn) {
  total++
  fn()
  console.log(`  ok    ${nama}`)
}

const NOW = new Date(2026, 11, 12)
const KAT = [
  { id: 'kMakan', nama: 'Makanan', jenis: 'pengeluaran' },
  { id: 'kTagihan', nama: 'Tagihan', jenis: 'pengeluaran' },
  { id: 'kHiburan', nama: 'Hiburan', jenis: 'pengeluaran' },
  { id: 'kGaji', nama: 'Gaji', jenis: 'pemasukan' },
  { id: 'kCicilan', nama: 'Cicilan', jenis: 'pengeluaran' },
  { id: 'kBunga', nama: 'Bunga', jenis: 'pengeluaran' },
]

cek('kelas arus: konsumsi, neraca, biaya, pemasukan sejati', () => {
  assert.equal(kelasArus({ jenis: 'pengeluaran', kategoriId: 'kMakan' }, 'Makanan'), 'konsumsi')
  assert.equal(kelasArus({ jenis: 'pengeluaran', utangId: 'u1' }, 'Tagihan'), 'neraca')
  assert.equal(kelasArus({ jenis: 'pengeluaran', catatan: 'Beri piutang Teman' }, 'Lainnya'), 'neraca')
  assert.equal(kelasArus({ jenis: 'pemasukan', catatan: 'Terima piutang Teman' }, 'Piutang'), 'neraca')
  assert.equal(kelasArus({ jenis: 'pindah saldo', dariId: 'a1', keId: 'a2' }), 'neraca')
  assert.equal(kelasArus({ jenis: 'pengeluaran', kategoriId: 'kBunga' }, 'Bunga'), 'biaya')
  assert.equal(kelasArus({ jenis: 'pengeluaran', catatan: 'Denda keterlambatan' }, 'Tagihan'), 'biaya')
  assert.equal(kelasArus({ jenis: 'pemasukan', kategoriId: 'kGaji' }, 'Gaji'), 'pemasukan')
  assert.equal(kelasArus({ jenis: 'pengeluaran', deleted: true }, 'Makanan'), null)
})

cek('savings rate hanya pemasukan sejati vs konsumsi+biaya, neraca di luar', () => {
  const r = hitungAnalisis({
    now: NOW,
    kategoriList: KAT,
    transaksi: [
      { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 10000000, tanggal: '2026-12-01' },
      { jenis: 'pengeluaran', kategoriId: 'kMakan', jumlah: 3000000, tanggal: '2026-12-02' },
      { jenis: 'pengeluaran', kategoriId: 'kBunga', jumlah: 100000, tanggal: '2026-12-03' },
      { jenis: 'pengeluaran', kategoriId: 'kCicilan', jumlah: 1500000, tanggal: '2026-12-04', utangId: 'u1' },
      { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 500000, tanggal: '2026-12-05', catatan: 'Terima piutang Teman' },
      { jenis: 'pindah saldo', dariId: 'a1', keId: 'a2', jumlah: 2000000, tanggal: '2026-12-06' },
    ],
  })
  assert.equal(r.arus.bulanIni.pemasukan, 10000000)
  assert.equal(r.arus.bulanIni.konsumsi, 3000000)
  assert.equal(r.arus.bulanIni.biaya, 100000)
  assert.equal(r.arus.bulanIni.neracaKeluar, 1500000)
  assert.equal(r.arus.bulanIni.neracaMasuk, 500000)
  assert.equal(savingsRate(r.arus.bulanIni), 0.69)
  assert.equal(r.arus.tren[3].rate, 0.69)
  assert.equal(r.cakupan.sampai, '2026-12-06')
})

cek('kekayaan bersih = saldo + piutang - utang, tren mundur dari arus sejati', () => {
  const r = hitungAnalisis({
    now: NOW,
    kategoriList: KAT,
    akunList: [{ id: 'a1', saldo: 10000000 }, { id: 'a2', saldo: 999, deleted: true }],
    utangList: [
      { id: 'u1', sisa: 6000000, tipe: 'Cicilan', cicilanPerBulan: 1500000 },
      { id: 'p1', sisa: 500000, arah: 'piutang' },
    ],
    transaksi: [
      { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 10000000, tanggal: '2026-12-01' },
      { jenis: 'pengeluaran', kategoriId: 'kMakan', jumlah: 4000000, tanggal: '2026-12-02' },
    ],
  })
  assert.equal(r.posisi.kekayaanBersih, 4500000)
  assert.equal(r.posisi.tren.length, 6)
  assert.equal(r.posisi.tren[5].nilai, 4500000)
  assert.equal(r.posisi.tren[5].perubahan, 6000000)
  assert.equal(r.posisi.tren[4].nilai, -1500000)
})

cek('dana darurat: tunai saldo saja / rata-rata wajib 3 bulan penuh', () => {
  const transaksi = []
  for (const mk of ['2026-09', '2026-10', '2026-11']) {
    transaksi.push(
      { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 8000000, tanggal: `${mk}-01` },
      { jenis: 'pengeluaran', kategoriId: 'kMakan', jumlah: 2000000, tanggal: `${mk}-05` },
      { jenis: 'pengeluaran', kategoriId: 'kHiburan', jumlah: 1000000, tanggal: `${mk}-06` },
    )
  }
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi,
    akunList: [{ id: 'a1', saldo: 9000000 }],
  })
  assert.equal(r.ketahanan.wajibBulanan, 2000000)
  assert.equal(r.ketahanan.bulan, 4.5)
  assert.deepEqual(r.ketahanan.periodeWajib, ['2026-11', '2026-10', '2026-09'])
  // Penanda manual: Hiburan jadi wajib -> penyebut naik.
  const r2 = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi,
    akunList: [{ id: 'a1', saldo: 9000000 }],
    wajibOverrides: { kHiburan: true },
  })
  assert.equal(r2.ketahanan.wajibBulanan, 3000000)
  assert.equal(r2.ketahanan.bulan, 3)
})

cek('default wajib dari kategori bawaan, penanda lokal per user', () => {
  assert.equal(wajibDefault('Makanan'), true)
  assert.equal(wajibDefault('Tagihan & Utilitas'), true)
  assert.equal(wajibDefault('Hiburan'), false)
  const store = new Map()
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  }
  assert.equal(simpanWajib('u1', { kHiburan: true, rusak: 'ya' }, storage), true)
  assert.deepEqual(muatWajib('u1', storage), { kHiburan: true })
  assert.deepEqual(muatWajib('u2', storage), {})
})

cek('rasio cicilan vs penghasilan tercatat rata-rata 3 bulan penuh', () => {
  const transaksi = ['2026-09', '2026-10', '2026-11'].map((mk) => (
    { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 10000000, tanggal: `${mk}-01` }
  ))
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi,
    utangList: [
      { id: 'u1', namaPihak: 'Kredit Motor', sisa: 6000000, tipe: 'Cicilan', cicilanPerBulan: 1500000, tglJatuhTempo: '2026-12-15' },
      { id: 'u2', namaPihak: 'Paylater Belanja', sisa: 900000, tipe: 'Cicilan', cicilanPerBulan: 300000, tglJatuhTempo: '2026-12-20' },
      { id: 'u3', namaPihak: 'Utang Teman', sisa: 2000000, tipe: 'Utang', tglJatuhTempo: '2026-12-10' },
    ],
  })
  assert.equal(r.beban.cicilanBulanan, 1800000)
  assert.equal(r.beban.penghasilanRata, 10000000)
  assert.equal(r.beban.rasio, 0.18)
  assert.equal(r.beban.cicilanKonsumtif, 300000)
  assert.deepEqual(r.beban.konsumtifTerdeteksi, ['Paylater Belanja'])
  assert.equal(r.beban.utangTanpaCicilanJumlah, 1)
  assert.equal(r.kendali.lewatTempo, 1)
})

cek('baseline penghasilan persentil rendah, bukan rata-rata', () => {
  const gaji = { '2026-06': 4000000, '2026-07': 10000000, '2026-08': 10000000, '2026-09': 10000000, '2026-10': 10000000, '2026-11': 10000000 }
  const transaksi = Object.entries(gaji).map(([mk, jumlah]) => (
    { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah, tanggal: `${mk}-01` }
  ))
  const r = hitungAnalisis({ now: NOW, kategoriList: KAT, transaksi })
  assert.equal(r.arus.baseline, 10000000) // p25 dari [4,10,10,10,10,10]jt
  assert.equal(r.arus.baselineBulan.length, 6)
})

cek('kendali: tepat waktu dari riwayat bayar, hari tanpa utang baru', () => {
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT,
    utangList: [{
      id: 'u1', namaPihak: 'Motor', sisa: 3000000, tipe: 'Cicilan', cicilanPerBulan: 1000000,
      tglJatuhTempo: '2026-12-15', createdAt: '2026-11-12T00:00:00',
      _pembayaran: [
        { tanggal: '2026-10-14', jumlah: 1000000 },
        { tanggal: '2026-11-20', jumlah: 1000000 },
      ],
    }],
  })
  assert.equal(r.kendali.tepat, 1)
  assert.equal(r.kendali.totalBayar, 2)
  assert.equal(r.kendali.hariTanpaUtangBaru, 30)
})

cek('data kosong: nol/null jujur, tidak NaN', () => {
  const r = hitungAnalisis({ now: NOW })
  assert.equal(r.posisi.kekayaanBersih, 0)
  assert.equal(r.arus.tren[12].rate, null)
  assert.equal(r.arus.baseline, null)
  assert.equal(r.ketahanan.bulan, null)
  assert.equal(r.beban.rasio, null)
  assert.equal(r.kendali.hariTanpaUtangBaru, null)
})

console.log(`\nanalisisKeuangan: ${total} tes lulus`)
