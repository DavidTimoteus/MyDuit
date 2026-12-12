// Tes parser catat cepat satu baris — murni, tanpa DOM/jaringan.
import { parseCatatCepat, sisaAnggaranSetelah, teksBerbagiDariUrl } from './catatCepat.js'

let lulus = 0
let gagal = 0
const cek = (nama, dapat, harap) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else {
    gagal++
    console.error(`GAGAL: ${nama}\n  dapat: ${JSON.stringify(dapat)}\n  harap: ${JSON.stringify(harap)}`)
  }
}

const akunList = [
  { id: 'a1', nama: 'BCA Utama', saldo: 10_000_000 },
  { id: 'a2', nama: 'GoPay / E-Wallet', saldo: 850_000 },
  { id: 'a3', nama: 'Dompet', saldo: 200_000 },
  { id: 'a4', nama: 'Seabank / Shopee', saldo: 500_000 },
]
const kategoriList = [
  { id: 'k1', nama: 'Makanan & Minuman', jenis: 'pengeluaran' },
  { id: 'k2', nama: 'Transportasi', jenis: 'pengeluaran' },
  { id: 'k5', nama: 'Gaji Pokok', jenis: 'pemasukan' },
]
const p = (s) => parseCatatCepat(s, { akunList, kategoriList, hariIni: '2026-12-12' })

cek('contoh Boss', p('kopi 15rb gopay'),
  { jenis: 'pengeluaran', jumlah: 15000, akunId: 'a2', kategoriId: 'k1', catatan: 'Kopi', tanggal: '2026-12-12', ragu: [] })
cek('inggris', p('coffee 15k gopay').jumlah, 15000)
cek('ribu kata', p('kopi 15 ribu gopay').jumlah, 15000)
cek('juta desimal koma', p('gaji 12,5jt bca').jumlah, 12_500_000)
cek('juta desimal titik', p('gaji 1.5 juta bca').jumlah, 1_500_000)
cek('polos', p('kopi 15000 gopay').jumlah, 15000)
cek('pemisah ribuan', p('kopi 15.000 gopay').jumlah, 15000)
cek('rp', p('kopi Rp15.000 gopay').jumlah, 15000)
cek('gaji masuk + kategori', [p('gaji 12jt bca').jenis, p('gaji 12jt bca').kategoriId], ['pemasukan', 'k5'])
cek('kemarin', p('makan 20rb dompet kemarin').tanggal, '2026-12-11')
cek('yesterday', p('coffee 15k gopay yesterday').tanggal, '2026-12-11')
cek('tanggal eksplisit', p('makan 09/12/2026 31.100 dompet').tanggal, '2026-12-09')
cek('tanggal mustahil ditandai', p('makan 32/13/2026 20rb dompet').ragu.includes('tanggal'), true)
cek('angka kecil bukan nominal', p('kopi 2 gelas 15rb gopay').jumlah, 15000)
cek('alias tunai ke dompet', p('makan 20rb tunai').akunId, 'a3')
cek('fuzzy seabank', p('makan 20rb seaban').akunId, 'a4')

// Yang ragu harus kosong/ditandai, bukan salah tebak.
cek('dua nominal ambigu', [p('kopi 15rb 20rb gopay').jumlah, p('kopi 15rb 20rb gopay').ragu], [null, ['nominal_ambigu']])
cek('tanpa nominal', [p('kopi gopay').jumlah, p('kopi gopay').ragu], [null, ['nominal']])
cek('nol ditolak', p('kopi 0rb gopay').jumlah, null)
cek('negatif ditolak', p('kopi -15rb gopay').jumlah, null)
cek('desimal telanjang ragu', p('kopi 1,5 gopay').jumlah, null)
cek('rekening tidak dikenal kosong', [p('kopi 15rb ovo').akunId, p('kopi 15rb ovo').ragu], ['', ['rekening']])
cek('tanpa rekening kosong', p('kopi 15000').akunId, '')
cek('dua rekening ambigu', [p('kopi 15rb gopay dompet').akunId, p('kopi 15rb gopay dompet').ragu], ['', ['rekening_ambigu']])
cek('kategori tidak ada kosong', [p('bensin 50rb gopay').kategoriId, p('bensin 50rb gopay').ragu], ['k2', []])
cek('kategori absen dari daftar', parseCatatCepat('bensin 50rb gopay', { akunList, kategoriList: [], hariIni: '2026-12-12' }).ragu, ['kategori'])
cek('jenis bentrok ditandai', p('terima bayar 15rb gopay').ragu.includes('jenis'), true)
cek('teks kosong', p('').jumlah, null)

// Share-target: sanitasi + batas panjang, tidak ada HTML.
cek('berbagi teks', teksBerbagiDariUrl('?text=kopi%2015rb%20gopay'), 'kopi 15rb gopay')
cek('berbagi html dibuang', teksBerbagiDariUrl('?text=%3Cb%3Ekopi%3C/b%3E%2015rb'), 'kopi 15rb')
cek('berbagi kosong', teksBerbagiDariUrl(''), '')
cek('berbagi dibatasi 200', teksBerbagiDariUrl(`?text=${'a'.repeat(300)}`).length, 200)

// Sisa anggaran: hanya bila anggaran ada, transaksi baru dihitung sekali.
const budgets = [{ kategoriId: 'k1', limitNominal: 2000000, deleted: false }]
const bulanTx = [
  { id: 'x1', jenis: 'pengeluaran', kategoriId: 'k1', jumlah: 75000 },
  { id: 'baru', jenis: 'pengeluaran', kategoriId: 'k1', jumlah: 15000 },
  { id: 'x2', jenis: 'pemasukan', kategoriId: 'k1', jumlah: 999999 },
]
cek('sisa anggaran', sisaAnggaranSetelah({ budgets, transaksiBulan: bulanTx, kategoriId: 'k1', jumlah: 15000, idBaru: 'baru' }), 1910000)
cek('tanpa anggaran null', sisaAnggaranSetelah({ budgets: [], transaksiBulan: bulanTx, kategoriId: 'k1', jumlah: 15000, idBaru: 'baru' }), null)
cek('anggaran kategori lain null', sisaAnggaranSetelah({ budgets, transaksiBulan: bulanTx, kategoriId: 'k2', jumlah: 15000, idBaru: 'baru' }), null)
cek('lewat anggaran negatif', sisaAnggaranSetelah({ budgets, transaksiBulan: bulanTx, kategoriId: 'k1', jumlah: 3000000, idBaru: 'baru' }), -1075000)
cek('sisa termasuk rollover', sisaAnggaranSetelah({ budgets, transaksiBulan: bulanTx, kategoriId: 'k1', jumlah: 15000, idBaru: 'baru', rollover: 1925000 }), 3835000)
cek('rollover negatif mengurangi sisa', sisaAnggaranSetelah({ budgets, transaksiBulan: bulanTx, kategoriId: 'k1', jumlah: 15000, idBaru: 'baru', rollover: -300000 }), 1610000)

console.log(`catatCepat: ${lulus} lulus, ${gagal} gagal`)
if (gagal) process.exit(1)
