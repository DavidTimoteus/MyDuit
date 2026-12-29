// Uji logika tempo cicilan: bayar di muka harus menggeser tagihan.
// Jalankan: node src/features/utang/cicilan.test.mjs
import { hitungJatuhTempoBulanan, jenisUtang, nominalTempoGrup, selisihHari, umurPiutangHari } from './cicilan.js'

let lulus = 0
const galat = []
function cek(nama, dapat, harap) {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else galat.push(`${nama}\n  dapat : ${JSON.stringify(dapat)}\n  harap : ${JSON.stringify(harap)}`)
  console.log(`  ${ok ? 'ok   ' : 'GAGAL'} ${nama}`)
}
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const bayar = (tanggal, jumlah = 1000000) => ({ tanggal, jumlah, deleted: false })
const opsi = (pembayaran) => ({ cicilanPerBulan: 1000000, pembayaran })
const nowDes = new Date('2026-12-08T00:00:00')

// Kasus Boss: bayar 2x di Desember -> Des + Jan lunas, tempo berikutnya Feb.
let info = hitungJatuhTempoBulanan('2026-12-15', '2026-12-08', nowDes, opsi([bayar('2026-12-01'), bayar('2026-12-08')]))
cek('bayar 2x bulan ini: tempo berikutnya Februari', iso(info.target), '2027-02-15')
cek('bayar 2x bulan ini: lunas sampai Januari', info.lunasSampai, '2027-01')
cek('bayar 2x bulan ini: tidak ditagih Januari (hari > 31)', selisihHari('2026-12-15', 'Cicilan', '2026-12-08', nowDes, opsi([bayar('2026-12-01'), bayar('2026-12-08')])) > 31, true)

// Bayar 1x bulan ini -> tempo berikutnya Januari (perilaku lama tetap).
info = hitungJatuhTempoBulanan('2026-12-15', '2026-12-01', nowDes, opsi([bayar('2026-12-01')]))
cek('bayar 1x bulan ini: tempo berikutnya Januari', iso(info.target), '2027-01-15')
cek('bayar 1x bulan ini: lunas sampai Desember', info.lunasSampai, '2026-12')

// Satu transaksi sebesar 2x cicilan = sama dengan bayar 2x.
info = hitungJatuhTempoBulanan('2026-12-15', '2026-12-08', nowDes, opsi([bayar('2026-12-08', 2000000)]))
cek('bayar sekali 2x nominal: tempo berikutnya Februari', iso(info.target), '2027-02-15')

// Bayar 3x -> Des, Jan, Feb lunas -> tempo Maret.
info = hitungJatuhTempoBulanan('2026-12-15', '2026-12-08', nowDes, opsi([bayar('2026-12-01'), bayar('2026-12-05'), bayar('2026-12-08')]))
cek('bayar 3x bulan ini: tempo berikutnya Maret', iso(info.target), '2027-03-15')

// Rutin tiap bulan lalu 2x di Desember: Okt, Nov, Des, Jan lunas -> Feb.
info = hitungJatuhTempoBulanan('2026-10-15', '2026-12-08', nowDes, opsi([bayar('2026-10-10'), bayar('2026-11-10'), bayar('2026-12-01'), bayar('2026-12-08')]))
cek('rutin + bayar di muka: tempo berikutnya Februari', iso(info.target), '2027-02-15')

// Tunggakan: bayar Sep lalu berhenti -> tempo berikutnya Okt (terlambat).
info = hitungJatuhTempoBulanan('2026-09-15', '2026-09-10', nowDes, opsi([bayar('2026-09-10')]))
cek('tunggakan: tempo berikutnya tetap Oktober', iso(info.target), '2026-10-15')
cek('tunggakan: selisih hari negatif', selisihHari('2026-09-15', 'Cicilan', '2026-09-10', nowDes, opsi([bayar('2026-09-10')])) < 0, true)

// Kejar tunggakan: Sep 1x + Des 3x (Okt, Nov, Des) -> tempo Januari.
info = hitungJatuhTempoBulanan('2026-09-15', '2026-12-08', nowDes, opsi([bayar('2026-09-10'), bayar('2026-12-01'), bayar('2026-12-05'), bayar('2026-12-08')]))
cek('kejar tunggakan 3x: tempo berikutnya Januari', iso(info.target), '2027-01-15')

// Parsial: setengah cicilan belum melunasi periode ini.
info = hitungJatuhTempoBulanan('2026-12-15', '2026-12-08', nowDes, opsi([bayar('2026-12-08', 500000)]))
cek('parsial setengah: tempo tetap Desember', iso(info.target), '2026-12-15')
cek('parsial setengah: kredit tercatat', info.kredit, 500000)

// Parsial 1,5x: Desember lunas, sisa kredit setengah menuju Januari.
info = hitungJatuhTempoBulanan('2026-12-15', '2026-12-08', nowDes, opsi([bayar('2026-12-08', 1500000)]))
cek('parsial 1,5x: tempo berikutnya Januari', iso(info.target), '2027-01-15')
cek('parsial 1,5x: kredit setengah', info.kredit, 500000)

// Pembayaran terhapus tidak dihitung (hapus transaksi memundurkan tempo).
info = hitungJatuhTempoBulanan('2026-12-15', '2026-12-08', nowDes, opsi([bayar('2026-12-01'), { ...bayar('2026-12-08'), deleted: true }]))
cek('pembayaran terhapus: tempo kembali Januari', iso(info.target), '2027-01-15')

// Tanpa riwayat: perilaku lama berbasis terakhirBayar dipertahankan.
cek('tanpa riwayat, bayar bulan ini: +35 hari dari 10 Nov', selisihHari('2026-09-15', 'Cicilan', '2026-11-05', new Date('2026-11-10T00:00:00')), 35)
cek('tanpa riwayat, belum pernah bayar: terlambat', selisihHari('2026-09-15', 'Cicilan', '', new Date('2026-11-10T00:00:00')) < 0, true)

// Hari tempo 31 di bulan pendek ter-clamp ke akhir bulan.
info = hitungJatuhTempoBulanan('2026-12-31', '2026-12-08', nowDes, opsi([bayar('2026-12-01'), bayar('2026-12-08')]))
cek('tempo tgl 31 bayar 2x: Februari ter-clamp 28', iso(info.target), '2027-02-28')

// Label jenis daftar Utang (11 Des 2026): tiga jenis tidak boleh tertukar.
cek('utang biasa = utang', jenisUtang({ arah: 'utang', tipe: 'Utang' }), 'utang')
cek('tanpa arah lama = utang', jenisUtang({ tipe: 'Utang' }), 'utang')
cek('cicilan = cicilan', jenisUtang({ arah: 'utang', tipe: 'Cicilan' }), 'cicilan')
cek('piutang = piutang', jenisUtang({ arah: 'piutang', tipe: 'Utang' }), 'piutang')
cek('piutang dicicil tetap piutang', jenisUtang({ arah: 'piutang', tipe: 'Cicilan' }), 'piutang')

// Umur piutang dari tanggal diberikan (12 Des 2026).
cek('umur hari ini = 0', umurPiutangHari('2026-12-12', new Date('2026-12-12T15:00:00')), 0)
cek('umur kemarin = 1', umurPiutangHari('2026-12-11', new Date('2026-12-12T00:00:00')), 1)
cek('umur seminggu = 7', umurPiutangHari('2026-12-05', new Date('2026-12-12T00:00:00')), 7)
cek('umur kosong = null', umurPiutangHari('', new Date('2026-12-12T00:00:00')), null)
cek('umur rusak = null', umurPiutangHari('bukan-tanggal', new Date('2026-12-12T00:00:00')), null)
cek('umur masa depan = null', umurPiutangHari('2026-12-13', new Date('2026-12-12T00:00:00')), null)

// Total grup tempo (29 Des 2026): cicilan dihitung nominal bulanan tempo itu,
// bukan sisa penuh. Kasus Boss: Spaylater 233.146 + Spinjam cicilan
// 229.689/bln sisa 918.756 -> total bulan depan 462.835, bukan 1.151.902.
cek('utang grup = sisa penuh', nominalTempoGrup({ tipe: 'Utang', sisa: 233146 }), 233146)
cek('cicilan grup = nominal bulanan', nominalTempoGrup({ tipe: 'Cicilan', sisa: 918756, cicilanPerBulan: 229689 }), 229689)
cek('total grup kasus Boss', nominalTempoGrup({ tipe: 'Utang', sisa: 233146 }) + nominalTempoGrup({ tipe: 'Cicilan', sisa: 918756, cicilanPerBulan: 229689 }), 462835)
cek('cicilan terakhir dibatasi sisa', nominalTempoGrup({ tipe: 'Cicilan', sisa: 100000, cicilanPerBulan: 229689 }), 100000)
cek('cicilan tanpa nominal bulanan = sisa', nominalTempoGrup({ tipe: 'Cicilan', sisa: 918756, cicilanPerBulan: 0 }), 918756)
cek('piutang grup = sisa penuh', nominalTempoGrup({ arah: 'piutang', tipe: 'Utang', sisa: 500000 }), 500000)

console.log(`\n${galat.length ? 'GAGAL' : 'LULUS'}: ${lulus}/${lulus + galat.length} cek lolos`)
if (galat.length) {
  console.log(galat.map((g) => `  - ${g}`).join('\n'))
  throw new Error(`Regresi cicilan: ${galat.length} cek gagal`)
}
