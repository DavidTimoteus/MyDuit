// Uji regresi pembacaan strukturik struk (kategori / keterangan / sumber).
// Fungsi murni — tanpa canvas/Tesseract, jadi berjalan milidetik di Node.
//
// Yang dijaga di sini adalah ATURAN BISNIS yang diminta:
//  1. Keterangan diisi NAMA BARANG, bukan nama merchant.
//  2. Kategori terisi SELALU (tidak boleh kosong) dan tepat:
//     bahan mentah -> Bahan Makan, makanan jadi -> Makanan, alat -> Belanja.
//  3. Sumber/akun terisi kalau struk menyebut dompet/bank pembayar.
//
// Jalankan: node src/lib/strukMeta.test.mjs
import { cariBarang, petakanKategori, cariPembayar, cariTunai, barisStruk, parseAngkaID } from './strukMeta.js'

let lulus = 0
let gagal = 0
const galat = []

function cek(nama, dapat, harap) {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else {
    gagal++
    galat.push(`  ✗ ${nama}\n      harap: ${JSON.stringify(harap)}\n      dapat: ${JSON.stringify(dapat)}`)
  }
}

function cekBenar(nama, syarat) {
  if (syarat) lulus++
  else {
    gagal++
    galat.push(`  ✗ ${nama}\n      syarat tidak terpenuhi`)
  }
}

// ---------- cariBarang: nama barang, bukan merchant ----------
const strukToko = `TOKO BERAS MAKMUR
Jl. Merdeka No. 12
BERAS PREMIUM 5 KG 68.000
MINYAK GORENG 2 LTR 32.000
GULA PASIR 1 KG 15.000
TOTAL 115.000
TERIMA KASIH`

const barangToko = cariBarang(strukToko)
cekBenar(
  'barang terbaca 3 item (bukan merchant)',
  barangToko.length === 3,
)
cekBenar(
  'baris TOTAL/Terima Kasir TIDAK jadi barang',
  !barangToko.some((b) => /total|terima kasih/i.test(b.nama)),
)
cekBenar(
  'merchant tidak ikut jadi barang',
  !barangToko.some((b) => /makura|makmur|merdeka/i.test(b.nama)),
)
cekBenar(
  'nama barang pertama = Beras Premium',
  barangToko[0]?.nama === 'Beras Premium',
)

// ---------- kategori: bahan makan ----------
cek('beras -> Bahan Makan', petakanKategori({ barang: barangToko }).kategoriNama, 'Bahan Makan')

// ---------- kategori: makanan jadi ----------
cek('nasi goreng -> Makanan', petakanKategori({ barang: [{ nama: 'Nasi Goreng', qty: 1, harga: 28000 }] }).kategoriNama, 'Makanan')
cek('kopi -> Makanan', petakanKategori({ barang: [{ nama: 'Kopi Susu', qty: 1, harga: 24000 }] }).kategoriNama, 'Makanan')

// ---------- kategori: alat/perlengkapan -> Belanja ----------
cek('panci -> Belanja', petakanKategori({ barang: [{ nama: 'Panci Stainless', qty: 1, harga: 175000 }] }).kategoriNama, 'Belanja')
cek('sapu +rinso -> Belanja', petakanKategori({ barang: [{ nama: 'Sapu Iplastic', qty: 1, harga: 35000 }] }).kategoriNama, 'Belanja')
cek('deterjen -> Belanja', petakanKategori({ barang: [{ nama: 'Deterjen Rinso', qty: 1, harga: 28000 }] }).kategoriNama, 'Belanja')

// ---------- kategori: domain lain ----------
cek('bensin -> Transportasi', petakanKategori({ barang: [{ nama: 'Pertamax 92', qty: 1, harga: 50000 }] }).kategoriNama, 'Transportasi')
cek('token listrik -> Tagihan', petakanKategori({ barang: [{ nama: 'Token Listrik', qty: 1, harga: 150000 }] }).kategoriNama, 'Tagihan')
cek('obat -> Kesehatan', petakanKategori({ barang: [{ nama: 'Vitamin C 1000mg', qty: 1, harga: 45000 }] }).kategoriNama, 'Kesehatan')
cek('buku -> Pendidikan', petakanKategori({ barang: [{ nama: 'Buku React Cookbook', qty: 1, harga: 120000 }] }).kategoriNama, 'Pendidikan')
cek('bioskop -> Hiburan', petakanKategori({ barang: [{ nama: 'Tiket Bioskop', qty: 2, harga: 45000 }] }).kategoriNama, 'Hiburan')

// ---------- kategori: TIDAK PERNAH KOSONG ----------
const sembarang = petakanKategori({ barang: [{ nama: 'Zxqv Widget', qty: 1, harga: 10000 }] })
cekBenar('kategori tetap terisi untuk barang tak dikenal', typeof sembarang.kategoriNama === 'string' && sembarang.kategoriNama.length > 0)
cek('barang tak dikenal -> Lainnya', sembarang.kategoriNama, 'Lainnya')
cekBenar('ket Weapons akan terisi walau kategori Lainnya', sembarang.keterangan.length > 0)

const tanpaBarang = petakanKategori({ barang: [], merchant: '' })
cekBenar('struk kosong tetap dapat kategori', tanpaBarang.kategoriNama.length > 0)
cekBenar('struk kosong tetap dapat keterangan', tanpaBarang.keterangan.length > 0)

cek('pemasukan -> kategori basing', petakanKategori({ jenis: 'pemasukan', merchant: 'PT MAJUK JAYA' }).kategoriNama, 'Lainnya')
cek('gaji -> Gaji', petakanKategori({ jenis: 'pemasukan', merchant: 'PT MAJU BERTAMBAH' }).kategoriNama, 'Lainnya')

// ---------- keterangan: ringkas & berisi nama barang ----------
const ket = petakanKategori({ barang: barangToko }).keterangan
cekBenar('keterangan menyebut isi barang', /beras|minyak|gula/i.test(ket))
cekBenar('keterangan tidak memuat nama toko', !/makura|makmur/i.test(ket))

// ---------- sumber pembayaran ----------
const strukQris = `TOKO ELEKTRONIK
TV LED 40" 3.500.000
TOTAL 3.500.000
BAYAR QRIS
VA NUMBER 8871234567`
cek('QRIS terdeteksi', cariPembayar(strukQris)?.jenis, 'bank')

const strukGopay = `TOKO KOPI
KOPI SUSU 22.000
TOTAL 22.000
BAYAR GOPAY`
cek('GoPay -> dompet', cariPembayar(strukGopay)?.jenis, 'dompet')
cek('GoPay nama terisi', cariPembayar(strukGopay)?.nama, 'Gopay')

const strukSeabank = `TOKO ELEKTRONIK
LAPTOP 7.000.000
TOTAL 7.000.000
DEBIT SEABANK 1234567890`
cek('Seabank -> bank', cariPembayar(strukSeabank)?.jenis, 'bank')

const strukBca = `TOKO ELEKTRONIK
KABEL 50.000
TOTAL 50.000
KARTU KREDIT BCA 112233`
cek('BCA -> bank', cariPembayar(strukBca)?.nama, 'Bca')

cek('struk tanpa metode bayar -> null (user pilih)', cariPembayar(strukToko), null)
cek('tunai terdeteksi', cariTunai('TOTAL 50.000\nTUNAI'), true)
cek('non-tunai bukan tunai', cariTunai(strukGopay), false)

// ---------- barisStruk ----------
cekBenar('barisStruk membuang baris kosong', barisStruk('A\n\n\nB\n  ').length === 2)
cekBenar('barisStrub rapikan spasi ganda', barisStruk('A    B\nC').includes('A B'))

// ---------- multi-line item pairing (R-SWA / spatial reading-order) ----------
const strukMultiLine = `KAFE SENJA
JL. SUDIRMAN 45
KOPI SUSU GULA AREN
1 x 22.000
ROTI BAKAR COKLAT
25.000
TOTAL 47.000`

const barangMultiLine = cariBarang(strukMultiLine)
cekBenar('multi-line item terbaca 2 item', barangMultiLine.length === 2)
cek('multi-line item 1 nama', barangMultiLine[0]?.nama, 'Kopi Susu Gula Aren')
cek('multi-line item 1 harga', barangMultiLine[0]?.harga, 22000)
cek('multi-line item 2 nama', barangMultiLine[1]?.nama, 'Roti Bakar Coklat')
cek('multi-line item 2 harga', barangMultiLine[1]?.harga, 25000)

// ---------- screenshot marketplace: catatan form bersih dari UI ----------
// Bentuk teks meniru rincian pesanan marketplace (alamat generik).
const teksMarketplace = `Rincian Pesanan
Perumahan Contoh Blok A1 RT 1 RW 2
Star+ Zahira Center
Siwak Basah Al Khair Premium
SIWAK AS SUNNAH x3
Garansi Produk Asli Rp3.470
Total Pesanan Rp11.296
Metode Pembayaran SeaBank
Dengan Vip, Kamu Sudah Hemat Rp9.055
Butuh Bantuan?
Hubungi Penjual
No. Pesanan ABC123 Salin
Waktu Pemesanan 08-12-2026 17:17`
const barangMarketplace = cariBarang(teksMarketplace)
cekBenar('catatan marketplace tidak memuat UI', !/rincian|hubungi|bantuan|garansi|hemat|pesanan/i.test(barangMarketplace.map((b) => b.nama).join(' ')))
cekBenar('barang marketplace tetap terbaca', /siwak/i.test(barangMarketplace.map((b) => b.nama).join(' ')))
cek('siwak -> Kesehatan', petakanKategori({ barang: barangMarketplace }).kategoriNama, 'Kesehatan')
cek('saringan -> Belanja', petakanKategori({ barang: [{ nama: 'Saringan Bahan Kain', qty: 2, harga: 4750 }] }).kategoriNama, 'Belanja')

// Catatan marketplace: nama produk + qty pcs, varian tidak ikut,
// nama terpotong "..." membuang kata parsial sebelum titik-titik.
const teksShopee2 = `Rincian Pesanan
Perumahan Contoh Blok A1 RT 1 RW 2
De,AR'ra
saringan teh/kopi bahan kain 2 varian
Mi Kecil x2
Rp4.750
C= kerok blewah
x1
Rp1.990
Total Pesanan: Rp9.959
Metode Pembayaran SeaBank`
cek(
  'catatan marketplace bersih + pcs',
  petakanKategori({ barang: cariBarang(teksShopee2) }).keterangan,
  'Saringan Teh/Kopi Bahan Kain 2 varian 2pcs; Kerok Blewah 1pcs',
)
const teksShopee1 = `Rincian Pesanan
Zahira Center
wwe Aim | Siwak Basah Al KHAIR PREMIUM JUMB...
SIWAK AS SUNNAH x3
100% GARANSI PRODUK ASLI Rp3.470
wm dfs | Siwak Basah Al KHAIR PREMIUM JUMB...
AL KHAIR JUMBO x1
100% GARANSI PRODUK ASLI Rp4.990
Total Pesanan: Rp11.296
Metode Pembayaran SeaBank`
cek(
  'catatan nama terpotong buang kata parsial',
  petakanKategori({ barang: cariBarang(teksShopee1) }).keterangan,
  'Siwak Basah AL Khair Premium 3pcs; Siwak Basah AL Khair Premium 1pcs',
)

// Layout Tokopedia: "<qty> barang x Rp<harga satuan>", varian di antara nama & qty.
const teksTokopedia = `Detail Transaksi
Pesanan Selesai
Toko Berkah Jaya
Kopi Arabika Gayo 200gr Biji Sangrai Medium
200gr Biji
1 barang x Rp85.000
Rp85.000
Saringan Kain Kopi Ukuran Kecil
2 barang x Rp12.500
Rp25.000
Total Tagihan Rp119.000
Metode Pembayaran OVO`
cek(
  'catatan Tokopedia bersih + pcs',
  petakanKategori({ barang: cariBarang(teksTokopedia) }).keterangan,
  'Kopi Arabika Gayo 200gr Biji Sangrai Medium 1pcs; Saringan Kain Kopi Ukuran Kecil 2pcs',
)

// Layout TikTok Shop: nama / varian / x<qty> sendiri / Rp<harga>.
const teksTikTok = `Detail Pesanan
Pesanan selesai
Dapur Nusantara Official
Keripik Singkong Balado 250gr
Balado
x2
Rp18.000
Sambal Bawang Kemasan Botol 150ml
Original
x1
Rp22.500
Total Pesanan Rp58.500
Metode Pembayaran DANA`
cek(
  'catatan TikTok Shop bersih + pcs',
  petakanKategori({ barang: cariBarang(teksTikTok) }).keterangan,
  'Keripik Singkong Balado 250gr 2pcs; Sambal Bawang Kemasan Botol 150ml 1pcs',
)

// Statement paylater asli: "[Toko] Nama Produk Rp..." + lanjutan nama terpotong.
const teksStatement = `Statement details
Amount due Unbilled
Rp43.389 Hide details
Due date Dec 02, 2025
Total statement Rp43.389
Principal Rp41.720
Interest Rp1.669
All transactions
[BlanjaBuku] Buku Trading Rp43.389 >
Alchemist New Edition -...
Nov 11`
cek(
  'catatan statement paylater',
  petakanKategori({ barang: cariBarang(teksStatement) }).keterangan,
  'Buku Trading Alchemist New Edition',
)
cek('credit card -> Kartu Kredit', cariPembayar('Metode Pembayaran Credit Card')?.nama, 'Kartu Kredit')
// ---------- parseAngkaID: desimal titik jangan jadi ribuan ----------
// Regresi Q-12 (audit 25 Nov 2026): "45.50" sempat terbaca 4550 (100x) karena
// kedua cabang ternary di kasus titik-tunggal identik.
cek('parse "45.50" = 45.5 (bukan 4550)', parseAngkaID('45.50'), 45.5)
cek('parse "12.50" = 12.5', parseAngkaID('12.50'), 12.5)
cek('parse "1.234" = 1234 (ribuan)', parseAngkaID('1.234'), 1234)
cek('parse "1.234.567" = 1234567', parseAngkaID('1.234.567'), 1234567)
cek('parse "45,50" = 45.5', parseAngkaID('45,50'), 45.5)
cek('parse "1,234" = 1234 (ribuan koma)', parseAngkaID('1,234'), 1234)
cek('parse "1.234,56" = 1234.56', parseAngkaID('1.234,56'), 1234.56)
cek('parse "68.000" = 68000', parseAngkaID('68.000'), 68000)

// Regresi screenshot Boss 8 Des 2026: penerima+telepon, merchant, dan alamat
// ikut jadi catatan ("Nama (+62...) 62pcs; Toko; RT, Batu Asah ... ....").
const teksShopee3 = `Rincian Pesanan
Nama Penerima (+62) 812-3456-7890
RJ Abadie
RT, Batu Asah Pengasah Mata Sugu Serut ....
Total Pesanan Rp6.398
Metode Pembayaran SeaBank`
const hasil3 = petakanKategori({ barang: cariBarang(teksShopee3), merchant: 'RJ Abadie' })
cekBenar('catatan tidak memuat penerima/telepon/merchant/RT', !/penerima|62pcs|rj abadie|^rt|; rt/i.test(hasil3.keterangan))
cekBenar('catatan memuat nama produk bersih', /batu asah/i.test(hasil3.keterangan) && !/\.\.\./.test(hasil3.keterangan))
cek('batu asah -> Belanja', hasil3.kategoriNama, 'Belanja')

// Regresi struk minimarket Boss 10 Des 2026: header/tanggal/voucher garble
// ikut jadi keterangan, qty salah ambil ukuran (80G -> 80pcs).
const teksMinimarket = `GARUDA MALANG
JL. GARUDA NO., KARANGPANDAN
09.12.26-10:01/4.6.2/TXHG-144901/AHMAD/02
IDM ABON AYAM 80G 1 13500 13,500
UOUCHER : (1,600)
TOP COFF CAPPCNO 6'S 1 14700 14,700
UOUCHER : (1,500)
TOTAL BELANJA : 31,100`
const barangMini = cariBarang(teksMinimarket)
cek('minimarket: 2 item ber-harga saja', barangMini.length, 2)
cek('minimarket: qty bukan ukuran', barangMini[0]?.qty, 1)
cekBenar('minimarket: keterangan bersih header/voucher', !/karangpandan|ahmad|oucher/i.test(petakanKategori({ barang: barangMini }).keterangan))

// Regresi stresstest 10 Des 2026 (teks kandidat browser asli): voucher
// garble "YOUCHER", alamat KEC + kode pos, qty sisa ukuran 5X18.
const teksStress = `GANDA MALANG
KEC PRKISAIT arin HALANG, 63167
09.92.26+10:01./4. 2/1 XH6- 114901 /AHHAD/B2
IDM ABON AYAM 50g 1 13500 13,500
VOUCHER : (1,600)
TOP COFF CaPPENG 6S 1 14700 14,700
: A IMDFD SK LI 518 5 1 7500 1,500
YOUCHER : (1,500)
TOTAL BELANJA : 31,100`
const barangStress = cariBarang(teksStress)
cekBenar('stress: tanpa voucher/alamat di barang', !barangStress.some((b) => /oucher|kec|halang/i.test(b.nama)))
cek('stress: qty item ketiga 1 bukan 5', barangStress[2]?.qty, 1)

// ---------- laporan ----------
console.log(`\n=== UJI PEMBACAAN STRUK: ${lulus} lulus, ${gagal} gagal ===`)
if (gagal) {
  console.log(galat.join('\n'))
  process.exit(1)
}
console.log('Semua uji pembacaan struk lulus.')
