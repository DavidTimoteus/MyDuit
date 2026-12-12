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
  // Jendela 3/6/12 bulan PENUH saja: data baru bulan berjalan, jadi
  // rate jendela belum ada; bulan berjalan tampil terpisah berlabel.
  assert.equal(r.arus.tren[3].rate, null)
  assert.equal(r.arus.bulanBerjalan.rate, 0.69)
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

cek('beban bulan ini = cicilan terjadwal + utang jatuh tempo/lewat, vs rata-rata 3 bulan penuh', () => {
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
  assert.equal(r.beban.cicilanBulanIni, 1800000)
  assert.equal(r.beban.utangBulanIni, 2000000)
  assert.equal(r.beban.bebanBulanIni, 3800000)
  assert.equal(r.beban.penghasilanRata, 10000000)
  assert.equal(r.beban.rasio, 0.38)
  assert.equal(r.beban.cicilanBulanDepan, 1800000)
  assert.equal(r.beban.utangBulanDepan, 0)
  assert.equal(r.beban.bebanBulanDepan, 1800000)
  assert.equal(r.beban.cicilanKonsumtif, 300000)
  assert.deepEqual(r.beban.konsumtifTerdeteksi, ['Paylater Belanja'])
  assert.equal(r.beban.belumTerjadwalJumlah, 0)
  assert.equal(r.kendali.lewatTempo, 1)
})

const GAJI_1JT = ['2026-09', '2026-10', '2026-11'].map((mk) => (
  { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 1000000, tanggal: `${mk}-01` }
))

cek('contoh: cicilan bulan depan 230rb + utang jatuh tempo bulan depan 70rb = beban bulan depan 300rb, persen bulan ini bersih', () => {
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi: GAJI_1JT,
    utangList: [
      // Sudah bayar bulan ini -> cicilan berikutnya terjadwal bulan depan.
      { id: 'u1', namaPihak: 'Cicilan Barang', sisa: 460000, tipe: 'Cicilan', cicilanPerBulan: 230000, tglJatuhTempo: '2026-12-15', terakhirBayar: '2026-12-08' },
      { id: 'u2', namaPihak: 'Utang Teman', sisa: 70000, tipe: 'Utang', tglJatuhTempo: '2027-01-10' },
    ],
  })
  assert.equal(r.beban.cicilanBulanDepan, 230000)
  assert.equal(r.beban.utangBulanDepan, 70000)
  assert.equal(r.beban.bebanBulanDepan, 300000)
  assert.equal(r.beban.bebanBulanIni, 0)
  assert.equal(r.beban.rasio, 0)
})

cek('utang jatuh tempo bulan ini masuk persen, lewat tempo dihitung sekali di bulan berjalan', () => {
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi: GAJI_1JT,
    utangList: [
      { id: 'u1', namaPihak: 'Tempo Bulan Ini', sisa: 500000, tipe: 'Utang', tglJatuhTempo: '2026-12-20' },
      { id: 'u2', namaPihak: 'Sudah Lewat', sisa: 300000, tipe: 'Utang', tglJatuhTempo: '2026-11-20' },
    ],
  })
  assert.equal(r.beban.utangBulanIni, 800000)
  assert.equal(r.beban.bebanBulanIni, 800000)
  assert.equal(r.beban.rasio, 0.8)
  assert.equal(r.beban.bebanBulanDepan, 0)
})

cek('tanpa tanggal jatuh tempo belum terjadwal tidak masuk persen, piutang tidak pernah masuk', () => {
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi: GAJI_1JT,
    utangList: [
      { id: 'u1', namaPihak: 'Tanpa Tanggal', sisa: 400000, tipe: 'Utang' },
      { id: 'p1', namaPihak: 'Piutang Teman', sisa: 900000, tipe: 'Utang', arah: 'piutang', tglJatuhTempo: '2026-12-20' },
      { id: 'p2', namaPihak: 'Piutang Dicicil', sisa: 300000, tipe: 'Cicilan', cicilanPerBulan: 100000, arah: 'piutang', tglJatuhTempo: '2026-12-15' },
    ],
  })
  assert.equal(r.beban.bebanBulanIni, 0)
  assert.equal(r.beban.bebanBulanDepan, 0)
  assert.equal(r.beban.rasio, 0)
  assert.equal(r.beban.belumTerjadwalJumlah, 1)
  assert.equal(r.beban.belumTerjadwalSisa, 400000)
})

cek('cicilan sisa lebih kecil dari cicilan per bulan dibatasi sisa, tidak dobel', () => {
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi: GAJI_1JT,
    utangList: [
      { id: 'u1', namaPihak: 'Hampir Lunas', sisa: 100000, tipe: 'Cicilan', cicilanPerBulan: 230000, tglJatuhTempo: '2026-12-15' },
    ],
  })
  assert.equal(r.beban.cicilanBulanIni, 100000)
  assert.equal(r.beban.bebanBulanIni, 100000)
  assert.equal(r.beban.cicilanBulanDepan, 0)
  assert.equal(r.beban.rasio, 0.1)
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

cek('audit ketahanan: wajib 1jt + cicilan 800rb, saldo 6jt -> 2,9 bulan', () => {
  const transaksi = ['2026-09', '2026-10', '2026-11'].map((mk) => (
    { jenis: 'pengeluaran', kategoriId: 'kMakan', jumlah: 1000000, tanggal: `${mk}-05` }
  ))
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi,
    akunList: [{ id: 'a1', saldo: 6000000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Motor', sisa: 8000000, tipe: 'Cicilan', cicilanPerBulan: 800000, tglJatuhTempo: '2026-12-15' },
    ],
  })
  assert.equal(r.ketahanan.wajibBulanan, 1000000)
  assert.equal(r.ketahanan.kewajibanRutin, 800000)
  assert.equal(r.ketahanan.penyebut, 1800000)
  // Pembilang terjanji: 6jt - kewajiban bulan ini 800rb = 5,2jt.
  // 5,2/1,8 = 2,89 bulan (3,3 bulan bila pembilang saldo penuh).
  assert.equal(r.ketahanan.tunaiBebas, 5200000)
  assert.ok(Math.abs(r.ketahanan.bulan - 5200000 / 1800000) < 1e-9)
  // Saldo di bawah kewajiban bulan ini: pembilang lantai 0, komponen jujur.
  const r2 = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi,
    akunList: [{ id: 'a1', saldo: 500000 }],
    utangList: [
      { id: 'u1', namaPihak: 'Motor', sisa: 8000000, tipe: 'Cicilan', cicilanPerBulan: 800000, tglJatuhTempo: '2026-12-15' },
    ],
  })
  assert.equal(r2.ketahanan.tunaiBebas, 0)
  assert.equal(r2.ketahanan.bulan, 0)
})

cek('audit arus kas: bulan berjalan belum penuh tidak masuk jendela 3 bulan', () => {
  const transaksi = []
  for (const mk of ['2026-09', '2026-10', '2026-11']) {
    transaksi.push(
      { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 10000000, tanggal: `${mk}-25` },
      { jenis: 'pengeluaran', kategoriId: 'kMakan', jumlah: 5000000, tanggal: `${mk}-26` },
    )
  }
  // Tgl 3 bulan berjalan: gaji belum masuk, belanja 600rb.
  transaksi.push({ jenis: 'pengeluaran', kategoriId: 'kMakan', jumlah: 600000, tanggal: '2026-12-03' })
  const r = hitungAnalisis({ now: new Date(2026, 11, 3), kategoriList: KAT, transaksi })
  assert.equal(r.arus.tren[3].rate, 0.5)
  assert.deepEqual(r.arus.tren[3].periode, ['2026-11', '2026-10', '2026-09'])
  assert.equal(r.arus.bulanBerjalan.konsumsi, 600000)
  assert.equal(r.arus.bulanBerjalan.rate, null)
})

cek('audit kendali: piutang tidak ikut, telat lintas bulan terdeteksi, cicilan lewat tempo dihitung', () => {
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT,
    utangList: [
      // Bayar 5 Des untuk tempo 10 Nov (non-cicilan): telat 25 hari.
      {
        id: 'u1', namaPihak: 'Utang Teman', sisa: 0, tipe: 'Utang', tglJatuhTempo: '2026-11-10',
        _pembayaran: [{ tanggal: '2026-12-05', jumlah: 500000, kredit: 500000 }],
      },
      // Orang membayar piutang ke Boss tepat waktu: tidak masuk rapor.
      {
        id: 'p1', namaPihak: 'Teman', sisa: 100000, arah: 'piutang', tipe: 'Utang', tglJatuhTempo: '2026-12-10',
        _pembayaran: [{ tanggal: '2026-12-09', jumlah: 100000, kredit: 100000 }],
      },
      // Cicilan periode Nov belum lunas: lewat tempo ikut hitungan.
      {
        id: 'u2', namaPihak: 'Motor', sisa: 2000000, tipe: 'Cicilan', cicilanPerBulan: 1000000,
        tglJatuhTempo: '2026-11-15', terakhirBayar: '2026-10-15',
        _pembayaran: [{ tanggal: '2026-10-14', jumlah: 1000000, kredit: 1000000 }],
      },
    ],
  })
  assert.equal(r.kendali.totalBayar, 2)
  assert.equal(r.kendali.tepat, 1)
  assert.equal(r.kendali.lewatTempo, 1)
})

cek('audit posisi: piutang lewat tempo >90 hari tampil terpisah tanpa potongan', () => {
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT,
    akunList: [{ id: 'a1', saldo: 1000000 }],
    utangList: [
      { id: 'p1', namaPihak: 'Lama', sisa: 2000000, arah: 'piutang', tipe: 'Utang', tglJatuhTempo: '2025-12-12' },
      { id: 'p2', namaPihak: 'Baru', sisa: 300000, arah: 'piutang', tipe: 'Utang', tglJatuhTempo: '2026-12-20' },
    ],
  })
  assert.equal(r.posisi.piutang, 2300000)
  assert.equal(r.posisi.kekayaanBersih, 3300000)
  assert.equal(r.posisi.piutangLewatTempo, 2000000)
  assert.equal(r.posisi.piutangLewat90, 2000000)
  assert.equal(r.posisi.piutangLewatJumlah, 1)
})

cek('audit biaya: bayar cicilan lebih dari kredit jadi biaya keuangan', () => {
  const transaksi = ['2026-09', '2026-10', '2026-11'].map((mk) => (
    { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 10000000, tanggal: `${mk}-01` }
  ))
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT, transaksi,
    utangList: [{
      id: 'u1', namaPihak: 'Motor', sisa: 1000000, tipe: 'Cicilan', cicilanPerBulan: 100000,
      tglJatuhTempo: '2026-12-15',
      _pembayaran: [{ tanggal: '2026-11-15', jumlah: 110000, kredit: 100000 }],
    }],
  })
  assert.equal(r.arus.tren[3].biaya, 10000)
  assert.equal(r.arus.biayaBayarLebih3Bulan, 10000)
  assert.ok(Math.abs(r.arus.tren[3].rate - (30000000 - 10000) / 30000000) < 1e-9)
})

cek('kurs snapshot: nominal dinormalkan lewat konversiNominal suntikan', () => {
  const r = hitungAnalisis({
    now: NOW, kategoriList: KAT,
    transaksi: [
      { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 100, tanggal: '2026-11-01', kursSnapshot: { basis: 'USD' } },
      { jenis: 'pengeluaran', kategoriId: 'kMakan', jumlah: 40, tanggal: '2026-11-02', kursSnapshot: { basis: 'USD' } },
    ],
    konversiNominal: (t) => t.jumlah * 16000,
  })
  assert.equal(r.arus.tren[3].pemasukan, 1600000)
  assert.equal(r.arus.tren[3].konsumsi, 640000)
})

console.log(`\nanalisisKeuangan: ${total} tes lulus`)
