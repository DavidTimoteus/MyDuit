// Uji regresi parser OCR (fungsi murni — tanpa canvas/Tesseract, jadi cepat).
// Menjaga perbaikan yang terbukti penting dari dataset CORD (100 struk nyata):
//  - pemisah ribuan dengan spasi ("38. 000", "20, 00")
//  - nominal rupiah terpotong ("63.00" -> 63000)
//  - kata kunci salah baca ("rOTAL", "T0TAL")
//  - 'subtotal' tidak boleh dianggap 'total'
//  - ambil angka SETELAH kata kunci ("Tunai 50.000 Kembali 5.000")
// Jalankan: node src/lib/ocrStruk.test.mjs
import {
  cariTotal,
  cariTanggal,
  parseAngkaID,
  cariJenis,
  skorKelengkapanHasil,
  cariMerchant,
  rekonstruksiTataLetakBaris,
  susunMarkdownStruk,
  hitungIrisanGundam,
  dedupBarisNgram,
  rentangProgresOcr,
  denganBatasWaktu,
  cariJamStruk,
  tanggalDidukungKandidat,
} from './ocrStruk.js'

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

// ---------- parseAngkaID ----------
cek('parse 1.234.567', parseAngkaID('1.234.567'), 1234567)
cek('parse 1,234,567', parseAngkaID('1,234,567'), 1234567)
cek('parse Rp 45.000', parseAngkaID('Rp 45.000'), 45000)
cek('parse 1.234,56', parseAngkaID('1.234,56'), 1235)
cek('parse 63000 polos', parseAngkaID('63000'), 63000)

// ---------- cariTotal: kasus dasar ----------
cek('TOTAL sederhana', cariTotal('TOTAL 63.000').total, 63000)
cek('Grand Total menang atas subtotal', cariTotal('SUBTOTAL 50.000\nGRAND TOTAL 63.000').total, 63000)
cek('subtotal bukan total', cariTotal('SUBTOTAL 50.000').lvl, 2)

// ---------- cariTotal: kata kunci salah baca OCR ----------
cek('rOTAL -> total', cariTotal('rOTAL 25.000').total, 25000)
cek('T0TAL -> total', cariTotal('T0TAL 31.000').total, 31000)
cek('TOTA1 -> total', cariTotal('TOTA1 18.500').total, 18500)

// ---------- cariTotal: spasi di dalam angka ----------
cek('spasi titik ribuan "38. 000"', cariTotal('TOTAL 38. 000').total, 38000)
cek('spasi koma "20, 00"', cariTotal('TOTAL 20, 00').total, 20000)

// ---------- cariTotal: nominal terpotong ----------
cek('63.00 -> 63000', cariTotal('TOTAL 63.00').total, 63000)
cek('88.00 -> 88000', cariTotal('TOTAL 88.00').total, 88000)

// ---------- cariTotal: ambil angka setelah kata kunci ----------
cek('Tunai+Kembali -> 50.000', cariTotal('Tunai 50.000 Kembali 5.000').total, 50000)

// ---------- cariTotal: baris terlarang diabaikan ----------
cek('baris NPWP diabaikan', cariTotal('NPWP 01.234.567.8\nTOTAL 42.000').total, 42000)
cek('kembalian tidak jadi total', cariTotal('KEMBALI 5.000\nTOTAL 63.000').total, 63000)

// ---------- cariTotal: tanpa kata kunci -> angka terbesar wajar ----------
cek('tanpa kata kunci -> terbesar', cariTotal('Ayam Geprek 25.000\nEs Teh 8.000\n45.000').total, 45000)

// ---------- cariTotal: kosong ----------
cek('teks kosong -> null', cariTotal('').total, null)

// ---------- cariTanggal ----------
cek('ISO', cariTanggal('2026-10-12'), '2026-10-12')
cek('dd/mm/yyyy', cariTanggal('12/10/2026'), '2026-10-12')
cek('dd-mm-yy', cariTanggal('05-03-26'), '2026-03-05')
cek('dd NamaBulan yyyy', cariTanggal('12 Oktober 2026'), '2026-10-12')
cek('tanggal tanpa kandidat -> null', cariTanggal('TOTAL 50.000'), null)

// ---------- cariJenis ----------
cek('default pengeluaran', cariJenis('TOTAL 50.000'), 'pengeluaran')
cek('refund -> pemasukan', cariJenis('REFUND 20.000'), 'pemasukan')
cek('UI pengembalian barang bukan pemasukan', cariJenis('Pengembalian barang gratis\nTotal Pesanan Rp51.400'), 'pengeluaran')
cek('tombol minta pengembalian dana bukan pemasukan', cariJenis('Minta pengembalian dana\nTotal Rp51.400'), 'pengeluaran')
cek('pengembalian dana diterima -> pemasukan', cariJenis('Pengembalian dana diterima Rp51.400'), 'pemasukan')
cek('transfer masuk -> pemasukan', cariJenis('Transfer masuk Rp100.000'), 'pemasukan')
cek('produk bonus bukan pemasukan', cariJenis('Kopi Bonus Sachet\nTOTAL 20.000'), 'pengeluaran')
cek('kelengkapan penuh 100', skorKelengkapanHasil({ total: 1, tanggal: '2026-01-01', merchant: 'A', keterangan: 'B', jam: '10:00', sumberBayar: { nama: 'QRIS' } }), 100)
cek('kelengkapan tanpa jam/akun 90', skorKelengkapanHasil({ total: 1, tanggal: '2026-01-01', merchant: 'A', keterangan: 'B' }), 90)
cek('kelengkapan kosong 0', skorKelengkapanHasil(null), 0)

// ---------- cariMerchant ----------
cek('merchant dari baris awal', cariMerchant('TOKO SUMBER REJEKI\nJl. Merdeka 12\nTOTAL 50.000'), 'TOKO SUMBER REJEKI')
// Screenshot marketplace: judul halaman + alamat di atas nama toko.
cek('merchant screenshot: lewati Rincian Pesanan + alamat', cariMerchant('& Rincian Pesanan\nPerumahan Contoh Blok A1, RT.1/RW.2 Lihat\nZahira Center\nSiwak Basah\nTotal Pesanan: Rp11.296'), 'Zahira Center')
cek('merchant screenshot: badge Star+ sebaris nama toko', cariMerchant('17:16 16%\nRincian Pesanan\nStar+ Zahira Center >\nTotal Pesanan: Rp11.296'), 'Zahira Center')
cek('merchant screenshot: badge terbaca Start', cariMerchant('Rincian Pesanan\nStart Zahira Center >\nTotal Pesanan: Rp11.296'), 'Zahira Center')
cek('merchant screenshot: badge Star menempel ke nama', cariMerchant("RincianPesanan\nStarDe,AR'ra >\nTotal Pesanan: Rp9.959"), "De,AR'ra")
cek('merchant screenshot: nama toko tanpa badge', cariMerchant("Rincian Pesanan\nDe,AR'ra\nsaringan teh/kopi\nTotal Pesanan: Rp9.959"), "De,AR'ra")
cek('merchant hanya judul halaman: kosong', cariMerchant('Rincian Pesanan\nTotal Pesanan: Rp9.959'), '')
cek('merchant Tokopedia: lewati Detail Transaksi + status', cariMerchant('Detail Transaksi\nPesanan Selesai\nToko Berkah Jaya\nKopi Arabika\nTotal Tagihan Rp119.000'), 'Toko Berkah Jaya')
cek('merchant TikTok Shop: lewati Detail Pesanan + status', cariMerchant('Detail Pesanan\nPesanan selesai\nDapur Nusantara Official\nKeripik Singkong\nTotal Pesanan Rp58.500'), 'Dapur Nusantara Official')
cek('merchant invoice Tokopedia: Invoice Telkom', cariMerchant('Tokopedia\nInvoice Telkom\nTotal Bayar Rp318.647'), 'Telkom')
cek('merchant statement: toko dalam kurung siku', cariMerchant('Statement details\nAmount due\n[BlanjaBuku] Buku Trading Rp43.389'), 'BlanjaBuku')
cek('total utuh menang atas total terpotong crop', cariTotal('Total Bayar Rp 318.647\nTotal Bayar Rp 323.42').total, 318647)
cek('tanggal statement Inggris', cariTanggal('Due date Dec 02, 2025'), '2025-12-02')
cek('tanggal transaksi statement menang atas due date', cariTanggal('Statement details\nDue date Dec 02, 2025\nAll transactions\n[Buku] Trading Rp43.389\nNov 11'), '2025-11-11')

// ---------- R-SWA Lookahead: multi-line total extraction ----------
cek('sliding window lookahead: TOTAL lalu nominal di baris berikutnya', cariTotal('TOTAL HARGA\n55.000').total, 55000)
cek('sliding window lookahead: GRAND TOTAL dengan baris jeda item count', cariTotal('GRAND TOTAL\n2 ITEMS\n125.000').total, 125000)
cek('sliding window lookahead: baris berikutnya terlarang (kembali) tidak diambil', cariTotal('TOTAL\nKEMBALI 5.000\n60.000').total, 60000)

// ---------- rekonstruksiTataLetakBaris ----------
cek('rekonstruksi baris gantung TOTAL :', rekonstruksiTataLetakBaris('TOTAL :\n45.000'), 'TOTAL : 45.000')
cek('rekonstruksi baris gantung Rp', rekonstruksiTataLetakBaris('JUMLAH Rp\n88.000'), 'JUMLAH Rp 88.000')

// ---------- susunMarkdownStruk ----------
const mdHasil = susunMarkdownStruk({
  merchant: 'Indomaret Merdeka',
  tanggal: '2026-11-08',
  total: 55000,
  sumber: 'TOTAL 55.000',
  barang: [{ nama: 'Roti Gandum', qty: 2, harga: 30000 }, { nama: 'Susu UHT', qty: 1, harga: 25000 }],
  tunai: true,
  teksMentah: 'INDOMARET MERDEKA\nROTI GANDUM 30.000\nSUSU UHT 25.000\nTOTAL 55.000',
})
cek('markdown struk memuat header ringkasan', mdHasil.includes('### 🧾 Ringkasan Struk Transaksi'), true)
cek('markdown struk memuat tabel rincian item', mdHasil.includes('| No | Item / Deskripsi | Qty | Harga Satuan | Subtotal |'), true)
cek('markdown struk memuat item roti gandum', mdHasil.includes('Roti Gandum'), true)

// ---------- Gundam Dynamic Tiling (baidu/Unlimited-OCR) ----------
const gundamPendek = hitungIrisanGundam(800, 900)
cek('struk pendek memakai 1 pass base', gundamPendek.length, 1)
cek('label struk pendek adalah base', gundamPendek[0].label, 'base')

const gundamTinggi = hitungIrisanGundam(800, 2200)
cek('struk tinggi (2.75x) memakai 2 tile Gundam', gundamTinggi.length, 2)
cek('tile terakhir menutup penuh hingga tinggi citra', gundamTinggi[1].sy + gundamTinggi[1].sh, 2200)
cek('tile 1 dan tile 2 memiliki overlap', gundamTinggi[0].sy + gundamTinggi[0].sh > gundamTinggi[1].sy, true)

const gundamEkstrem = hitungIrisanGundam(800, 3400)
cek('struk sangat tinggi (4.25x) memakai 3 tile Gundam', gundamEkstrem.length, 3)

// ---------- dedupBarisNgram (NGramPerReqLogitsProcessor port) ----------
const hasilDedupOverlap = dedupBarisNgram([
  'INDOMARET SUDIRMAN',
  'Roti Tawar Sari 18.000',
  'Kopi Kenangan 22.000',
  'Roti Tawar Sari 18.000',
  'Kopi Kenangan 22.000',
  'TOTAL 40.000',
].join('\n'))
cek('dedupBarisNgram menghapus blok overlap batas tile', hasilDedupOverlap.split('\n').length, 4)

const hasilDedupSingleItem = dedupBarisNgram([
  'WARUNG NUSANTARA',
  'Es Teh Manis 5.000',
  'Es Teh Manis 5.000',
  'TOTAL 10.000',
].join('\n'))
cek('dedupBarisNgram menjaga item tunggal berulang sah', hasilDedupSingleItem.split('\n').filter((l) => l.includes('Es Teh')).length, 2)

const hasilDedupLoopToken = dedupBarisNgram('TOTAL 50.000 TOTAL 50.000 TOTAL 50.000 TOTAL 50.000')
cek('dedupBarisNgram memutus loop token internal', hasilDedupLoopToken, 'TOTAL 50.000')

cek('merchant perusahaan SDN BHD', cariMerchant('Logo Garbled\nSTAR GROCER SDN BHD (1171881-W)\nJalan Contoh') , 'STAR GROCER SDN BHD')
cek('total bukan cash/kembalian', cariTotal('TOTAL 41.000\nCASH 50.000\nCHANGE 9.000').total, 41000)

// ---------- regresi struk Boss 10 Des 2026 ----------
cek('total pembayaran menang atas total kuantitas+subtotal',
  cariTotal('Subtotal Rp27.600\nTotal Kuantitas (Aktif) 1 produk\nSubtotal Pesanan Rp27.600\nTotal Pembayaran Rp15.757').total, 15757)
cek('tanggal ddmm.yy-jam', cariTanggal('0912.26-10:01'), '2026-12-09')
cek('merchant brand garbled', cariMerchant('Ind ma wl\nTOTAL BELANJA 31.100'), 'Indomaret')
cek('merchant TikTok LIVE', cariMerchant("XN 'Power Shop seventwo.id LIVE sekarang\nTotal 51.400"), 'seventwo.id')

// ---------- progress jujur + timeout (bug mentok 100% offline) ----------
// Progress tidak boleh mencapai 100% sebelum tahap rotasi selesai.
cek('progress tahap1 maks 30%', rentangProgresOcr('tahap1', 0, 1), { base: 0, span: 0.3 })
cek('progress eskalasi mulai 30%', rentangProgresOcr('eskalasi', 0, 9).base, 0.3)
cek('progress rotasi mulai 75%', rentangProgresOcr('rotasi', 0, 6).base, 0.75)
cek('progress rotasi terakhir <100%',
  rentangProgresOcr('rotasi', 5, 6).base + rentangProgresOcr('rotasi', 5, 6).span < 1, true)
cek('batas waktu lolos janji cepat', await denganBatasWaktu(Promise.resolve(7), 1000, 'x'), 7)
let pesanTimeout = ''
try { await denganBatasWaktu(new Promise(() => {}), 20, 'terlalu lama uji') } catch (e) { pesanTimeout = e.message }
cek('batas waktu menolak janji macet', pesanTimeout, 'terlalu lama uji')

cek('tanggal garble dulu, benar belakangan', cariTanggal('09.92.26-10:01\n09.12.26-10:01'), '2026-12-09')
cek('merchant logo garble Ond Marel', cariMerchant('Ond Marel\nTOTAL 31.100'), 'Indomaret')


// ---------- regresi tanggal+jam struk ritel (foto nyata 11 Des 2026) ----------
// Pola saja yang diambil; nomor transaksi/nama/alamat disamarkan.
// Baris asli "09.12.26-10:01/4.6.2/XXXX-000000/NAMA/02": di jalur HP satu
// kandidat meleset "08.12.26-10:01", dua kandidat crop membaca yang benar
// tetapi stripnya hilang ("09.12.2610: 01") sehingga dulu dibuang.
cek('ritel dd.mm.yy-jam + versi + nomor', cariTanggal('09.12.26-10:01/4.6.2/XXXX-000000/NAMA/02'), '2026-12-09')
cek('ritel jam dari baris sama', cariJamStruk('09.12.26-10:01/4.6.2/XXXX-000000/NAMA/02'), '10:01')
cek('tahun nempel jam, strip hilang', cariTanggal('09.12.2610: 01 4.6.2'), '2026-12-09')
cek('jam tahun nempel + spasi titik dua', cariJamStruk('09.12.2610: 01 4.6.2'), '10:01')
cek('mayoritas benar menang atas garble tunggal',
  cariTanggal('08.12.26-10:01\n09.12.2610: 01\n09.12.2610: 01'), '2026-12-09')
cek('dd/mm/yy jam titik', [cariTanggal('09/12/26 10.01'), cariJamStruk('09/12/26 10.01')], ['2026-12-09', '10:01'])
cek('dd-mm-yy jam titik koma', [cariTanggal('09-12-26 10;01'), cariJamStruk('09-12-26 10;01')], ['2026-12-09', '10:01'])
cek('tahun 4 digit nempel jam', [cariTanggal('09.12.202610:01'), cariJamStruk('09.12.202610:01')], ['2026-12-09', '10:01'])
cek('tahun 4 digit normal tetap', [cariTanggal('09.12.2026 10:01:30'), cariJamStruk('09.12.2026 10:01:30')], ['2026-12-09', '10:01'])
cek('jam plus salah baca strip', cariJamStruk('09.12.26+10:01'), '10:01')
cek('voting jam antar kandidat', cariJamStruk('09.12.26-18:01\n09.12.26-10:01\n09.12.2610: 01'), '10:01')
cek('label pembayaran tetap menang voting',
  cariJamStruk('Waktu Pembayaran 08-12-2026 17:11\n09.12.26-10:01\n09.12.26-10:01'), '17:11')
cek('versi software bukan tanggal', cariTanggal('versi 4.6.2 TOTAL 31.100'), null)
cek('harga + DPP/PPN bukan tanggal', cariTanggal('13.500 14.700 DPP= 29.482 PPN= 3.538 HARGA JUAL 32.162'), null)
cek('potongan NPWP disamarkan bukan tanggal', cariTanggal('NPWP.000.000.0-000.000'), null)
cek('bulan mustahil ditolak', cariTanggal('09.92.26-10:01'), null)
cek('jam mustahil tidak dipisah', cariTanggal('09.12.2625:99'), null)
cek('jam mustahil kosong', cariJamStruk('09.12.26-25:99'), '')
cek('tanggal satu kandidat belum didukung', tanggalDidukungKandidat('2026-12-08', ['08.12.26-10:01', 'teks lain']), false)
cek('tanggal dua kandidat didukung',
  tanggalDidukungKandidat('2026-12-09', ['08.12.26-10:01', '09.12.2610: 01', '09.12.2610: 01']), true)

// ---------- laporan ----------
console.log(`\n=== UJI PARSER OCR: ${lulus} lulus, ${gagal} gagal ===`)
if (gagal) {
  console.log(galat.join('\n'))
  process.exit(1)
}
console.log('Semua uji parser lulus.')
