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


// Kategori eksplisit + sinonim (perintah Boss 12 Des 2026): nama persis
// menang mutlak, sinonim mencari kategori terdekat, kata isi cuma tebakan.
const katJajan = [
  { id: 'kj', nama: 'Jajan', jenis: 'pengeluaran' },
  { id: 'k1', nama: 'Makanan & Minuman', jenis: 'pengeluaran' },
  { id: 'k2', nama: 'Transportasi', jenis: 'pengeluaran' },
  { id: 'k5', nama: 'Gaji Pokok', jenis: 'pemasukan' },
]
const pj = (s, list = katJajan) => parseCatatCepat(s, { akunList, kategoriList: list, hariIni: '2026-12-12' })
cek('contoh Boss persis: jajan ada -> Jajan, keterangan Bakpao',
  [pj('bakpao dompet jajan 5000').kategoriId, pj('bakpao dompet jajan 5000').catatan, pj('bakpao dompet jajan 5000').akunId, pj('bakpao dompet jajan 5000').jumlah],
  ['kj', 'Bakpao', 'a3', 5000])
cek('urutan bebas kategori di depan', [pj('jajan bakpao 5000 dompet').kategoriId, pj('jajan bakpao 5000 dompet').catatan], ['kj', 'Bakpao'])
cek('tanpa Jajan -> terdekat Makanan & Minuman',
  pj('bakpao dompet jajan 5000', katJajan.filter((k) => k.id !== 'kj')).kategoriId, 'k1')
cek('tanpa Jajan & M&M, ada Makanan -> Makanan',
  pj('bakpao dompet jajan 5000', [{ id: 'km', nama: 'Makanan', jenis: 'pengeluaran' }]).kategoriId, 'km')
cek('sinonim cemilan -> Jajan bila Cemilan tidak ada', pj('cemilan 10rb dompet').kategoriId, 'kj')
cek('sinonim snack EN -> Jajan', pj('snack 10k dompet').kategoriId, 'kj')
cek('kategori Cemilan persis menang atas Jajan',
  pj('cemilan 10rb dompet', [...katJajan, { id: 'kc', nama: 'Cemilan', jenis: 'pengeluaran' }]).kategoriId, 'kc')
cek('jajan tanpa Jajan: Makanan lebih dekat dari Minuman',
  pj('jajan 10rb dompet', [
    { id: 'ka', nama: 'Makanan', jenis: 'pengeluaran' },
    { id: 'kb', nama: 'Minuman', jenis: 'pengeluaran' },
  ]).kategoriId, 'ka')
cek('dua sama dekat (Makanan vs Food untuk jajan) ambigu',
  pj('jajan 10rb dompet', [
    { id: 'ka', nama: 'Makanan', jenis: 'pengeluaran' },
    { id: 'kb', nama: 'Food', jenis: 'pengeluaran' },
  ]).ragu.includes('kategori_ambigu'), true)
cek('sinonim tanpa kategori dekat kosong, kata tetap di keterangan',
  [pj('jajan 10rb dompet', [{ id: 'k2', nama: 'Transportasi', jenis: 'pengeluaran' }]).kategoriId,
   pj('jajan 10rb dompet', [{ id: 'k2', nama: 'Transportasi', jenis: 'pengeluaran' }]).catatan], ['', 'Jajan'])
cek('kategori multi-kata persis dikeluarkan dari keterangan',
  [pj('makanan minuman 50rb dompet').kategoriId, pj('makanan minuman 50rb dompet').catatan], ['k1', ''])
cek('dua kategori eksplisit ambigu',
  pj('jajan transportasi 50rb dompet').ragu.includes('kategori_ambigu'), true)
cek('sinonim transport EN -> Transportasi', pj('transport 20k gopay').kategoriId, 'k2')
cek('isi bensin -> Transportasi, kata tetap', [pj('bensin 50rb gopay').kategoriId, pj('bensin 50rb gopay').catatan], ['k2', 'Bensin'])
cek('isi fuel EN -> Transportasi', pj('fuel 50k gopay').kategoriId, 'k2')
cek('kopi tetap Makanan & Minuman, kata tetap', [pj('kopi 15rb gopay').kategoriId, pj('kopi 15rb gopay').catatan], ['k1', 'Kopi'])
cek('kategori Kopi persis menang', pj('kopi 15rb gopay', [...katJajan, { id: 'kk', nama: 'Kopi', jenis: 'pengeluaran' }]).kategoriId, 'kk')
cek('gaji tetap pemasukan + Gaji Pokok', [pj('gaji 12jt bca').jenis, pj('gaji 12jt bca').kategoriId], ['pemasukan', 'k5'])
cek('salary EN -> Gaji Pokok', pj('salary 12jt bca').kategoriId, 'k5')
cek('jenis tidak cocok: bayar gaji tidak masuk kategori pemasukan',
  pj('bayar gaji 5jt bca').kategoriId, '')
cek('sinonim tagihan/utilitas', pj('listrik 200rb dompet', [...katJajan, { id: 'kt', nama: 'Utilitas', jenis: 'pengeluaran' }]).kategoriId, 'kt')
cek('sinonim bills EN -> Tagihan', pj('bills 200k dompet', [...katJajan, { id: 'kt', nama: 'Tagihan', jenis: 'pengeluaran' }]).kategoriId, 'kt')
cek('sinonim kesehatan/health', pj('obat 75rb dompet', [...katJajan, { id: 'kh', nama: 'Health', jenis: 'pengeluaran' }]).kategoriId, 'kh')
cek('sinonim hiburan/entertainment', pj('nonton 50rb dompet', [...katJajan, { id: 'ke', nama: 'Entertainment', jenis: 'pengeluaran' }]).kategoriId, 'ke')
cek('sinonim belanja/shopping', pj('belanja 100rb dompet', [...katJajan, { id: 'ks', nama: 'Shopping', jenis: 'pengeluaran' }]).kategoriId, 'ks')
cek('rekening tidak jadi kategori: dompet tetap rekening', pj('bakpao dompet jajan 5000').akunId, 'a3')


// Tanpa kategori eksplisit: simpulkan dari barang yang dibeli (Boss
// 12 Des 2026 13:28), kata barang tetap di keterangan.
cek('bakpao tanpa kategori -> Makanan & Minuman yang ada',
  [pj('bakpao dompet 5000').kategoriId, pj('bakpao dompet 5000').catatan, pj('bakpao dompet 5000').akunId],
  ['k1', 'Bakpao', 'a3'])
cek('bakpao tanpa kategori, ada Makanan persis -> Makanan',
  pj('bakpao dompet 5000', [{ id: 'km', nama: 'Makanan', jenis: 'pengeluaran' }]).kategoriId, 'km')
cek('bakpao tanpa kategori, hanya Jajan -> Jajan terdekat',
  pj('bakpao dompet 5000', [{ id: 'kj', nama: 'Jajan', jenis: 'pengeluaran' }]).kategoriId, 'kj')
cek('barang bensin tanpa kategori -> Transportasi', pj('bensin 50rb dompet').kategoriId, 'k2')
cek('barang obat tanpa kategori -> Kesehatan',
  pj('obat 75rb dompet', [...katJajan, { id: 'kh', nama: 'Kesehatan', jenis: 'pengeluaran' }]).kategoriId, 'kh')
cek('barang tidak dikenal tanpa kategori -> kosong',
  [pj('xyzabc 50rb dompet').kategoriId, pj('xyzabc 50rb dompet').ragu], ['', ['kategori']])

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

// Audit: transaksi bertanggal bulan lalu memakai anggaran bulan lalu,
// bukan anggaran bulan aktif yang masih ter-load.
const budgetsDuaBulan = [
  { kategoriId: 'k1', limitNominal: 2000000, bulan: 11, tahun: 2026, deleted: false },
  { kategoriId: 'k1', limitNominal: 1000000, bulan: 10, tahun: 2026, deleted: false },
]
const txDuaBulan = [
  { id: 'nov', jenis: 'pengeluaran', kategoriId: 'k1', jumlah: 100000, tanggal: '2026-11-10' },
  { id: 'des', jenis: 'pengeluaran', kategoriId: 'k1', jumlah: 900000, tanggal: '2026-12-10' },
]
cek('sisa anggaran bulan tanggal transaksi (Nov)', sisaAnggaranSetelah({
  budgets: budgetsDuaBulan, transaksiBulan: txDuaBulan, kategoriId: 'k1',
  jumlah: 50000, idBaru: 'baru', bulan: 10, tahun: 2026,
}), 850000)
cek('anggaran bulan lain saja tidak dipakai', sisaAnggaranSetelah({
  budgets: [budgetsDuaBulan[0]], transaksiBulan: txDuaBulan, kategoriId: 'k1',
  jumlah: 50000, idBaru: 'baru', bulan: 10, tahun: 2026,
}), null)

console.log(`catatCepat: ${lulus} lulus, ${gagal} gagal`)
if (gagal) process.exit(1)
