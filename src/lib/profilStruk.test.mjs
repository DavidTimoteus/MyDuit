// Uji regresi profil struk digital (P2+P3+P4): fixture tangkapan layar
// "Rincian Pesanan" Shopee dari audit 7 Des 2026. Menjalankan kode ASLI
// (bukan tiruan) — bersihkanKebisinganLayar, kenaliProfil,
// cariTokoEcommerce, cariReferensi, cariBarangEcommerce,
// kumpulkanKandidatNominal, pilihTotal, perkayaHasilStruk.
import assert from 'node:assert/strict'
import { bersihkanKebisinganLayar } from './kebisinganLayar.js'
import { kenaliProfil, cariTokoEcommerce, cariReferensi, cariBarangEcommerce } from './profilStruk.js'
import { kumpulkanKandidatNominal, pilihTotal } from './kandidatNominal.js'
import { perkayaHasilStruk } from './perkayaStruk.js'
import { cariPembayar } from './strukMeta.js'

const SHOPEE = `23:45  42.3 KB/s  84%
Rincian Pesanan
Info Pengiriman
Reguler - SPX Standard
Alamat Pengiriman
Yozep Bakti (+62) 895-3184-0050
Perumahan De Wira Green View, Blok M14, RT.6/RW... Lihat
Star Mulih Kopi
Kopi Venesia Espresso House Blend Ar...
Giling Halus  x1
Rp21.780 Rp19.602
Total Pesanan: Rp12.486
Dengan VIP, kamu sudah hemat Rp9.385.
Butuh Bantuan?
Hubungi Penjual
Customer Service Prioritas
No. Pesanan  2612077XP4E07P  Salin
Metode Pembayaran  SeaBank Bayar Instan
Lihat Semua
Batalkan Pesanan   Hubungi Penjual`

let lulus = 0
function cek(nama, kondisi) {
  assert.ok(kondisi, nama)
  lulus++
  console.log(`  ok - ${nama}`)
}

// ---- P2: pembersihan kebisingan layar ----
const { teks, dibuang } = bersihkanKebisinganLayar(SHOPEE)

cek('status bar harus dibuang', dibuang.some((b) => /84%/.test(b)))
cek('kecepatan data tidak boleh tersisa', !/42\.3/.test(teks))
cek('nomor telepon harus dibuang SELURUH barisnya', !/895-3184-0050/.test(teks) && !/Yozep Bakti/.test(teks))
cek('baris alamat penerima dibuang', !/De Wira Green View/.test(teks))
cek('baris kurir dibuang', !/SPX Standard/.test(teks))
cek('baris tombol aksi gabungan dibuang', !/Batalkan Pesanan/.test(teks))
cek('baris toko + produk + total dipertahankan', /Star Mulih Kopi/.test(teks) && /Kopi Venesia/.test(teks) && /Total Pesanan: Rp12\.486/.test(teks))
cek('baris hemat dipertahankan (untuk skor negatif)', /hemat Rp9\.385/.test(teks))
cek('baris nomor pesanan + metode bayar dipertahankan', /No\. Pesanan/.test(teks) && /SeaBank/.test(teks))

// ---- P3: profil penerbit (dari teks MENTAH — sinyal ada di baris yang dibuang) ----
const { profil } = kenaliProfil(SHOPEE)
cek('profil Shopee dikenali dari teks mentah', profil?.id === 'shopee')
const { profil: profilBersih } = kenaliProfil(teks)
cek('profil Shopee tetap dikenali dari teks bersih', profilBersih?.id === 'shopee')

cek('nama toko dari badge Star', cariTokoEcommerce(teks, profil) === 'Mulih Kopi')
cek('nomor referensi pesanan', cariReferensi(SHOPEE, profil) === '2612077XP4E07P')

const barangEco = cariBarangEcommerce(teks, profil)
cek('satu barang e-commerce terbaca', barangEco.length === 1)
cek('nama barang = produk, bukan "Rp Rp" / nama penerima', /Kopi Venesia/.test(barangEco[0].nama))
cek('varian + qty terbaca', barangEco[0].varian === 'Giling Halus' && barangEco[0].qty === 1)
cek('harga barang = angka terakhir (bukan coret)', barangEco[0].harga === 19602)

// Pembayar sudah dikenal kode lama (bukan P5) — kunci supaya tidak regresi.
cek('metode pembayaran SeaBank terbaca', cariPembayar(teks)?.nama === 'Seabank')

// ---- P4: pemeringkat kandidat nominal ----
const total = pilihTotal(teks, profil)
cek('total harus Total Pesanan, bukan harga barang', total.nilai === 12486)

const kandidat = kumpulkanKandidatNominal(teks, profil)
const nilai = kandidat.map((k) => k.nilai)
cek('semua angka rupiah jadi kandidat', nilai.includes(19602) && nilai.includes(21780) && nilai.includes(9385))
cek('21.780 harus ditandai harga coret', kandidat.find((k) => k.nilai === 21780).coret)
cek('harga barang berlabel Harga barang, bukan angka', kandidat.find((k) => k.nilai === 19602).label === 'Harga barang')
cek('nilai hemat berlabel singkat Hemat', kandidat.find((k) => k.nilai === 9385).label === 'Hemat')
cek('total berlabel Total Pesanan', kandidat.find((k) => k.nilai === 12486).label === 'Total Pesanan')
cek('nilai hemat harus kalah dari total', kandidat.findIndex((k) => k.nilai === 12486) < kandidat.findIndex((k) => k.nilai === 9385))
cek('total jadi kandidat pertama', kandidat[0].nilai === 12486)

// ---- Pengayaan ujung-ke-ujung (seperti yang dipakai scanDokumenKeuangan) ----
const hasilMentah = {
  teks: SHOPEE,
  total: 12486,
  merchant: 'Rincian Pesanan',
  tanggal: null,
  jenis: 'pengeluaran',
  keterangan: 'Yozep Bakti (+ ) - -, Star Mulih Kopi, Kopi Venesia Espresso House Blend Ar..., Giling Halus X +7 lainnya',
  kategoriNama: 'Makanan',
}
const kaya = perkayaHasilStruk(hasilMentah)
cek('pengayaan: merchant jadi nama toko', kaya.merchant === 'Mulih Kopi')
cek('pengayaan: total tetap 12.486', kaya.total === 12486)
cek('pengayaan: keterangan bersih dari nama penerima', /Kopi Venesia/.test(kaya.keterangan) && !/Yozep/.test(kaya.keterangan))
cek('pengayaan: nomor referensi dilampirkan', kaya.nomorReferensi === '2612077XP4E07P')
cek('pengayaan: kandidat dilampirkan untuk chip', kaya.kandidat.length >= 3 && kaya.kandidat[0].nilai === 12486)
cek('pengayaan: profilId Shopee', kaya.profilId === 'shopee')

// ---- Tanpa profil: struk kertas tidak berubah ----
const KERTAS = `TOKO KOPI SENJA
Jl. Merdeka No. 12
Kopi Tubruk  x2  Rp20.000
TOTAL  Rp20.000
TUNAI  Rp50.000
KEMBALI  Rp30.000`
const kayaKertas = perkayaHasilStruk({ teks: KERTAS, total: 20000, merchant: 'Toko Kopi Senja', jenis: 'pengeluaran' })
cek('tanpa profil: merchant tidak diubah', kayaKertas.merchant === 'Toko Kopi Senja')
cek('tanpa profil: total tidak diubah', kayaKertas.total === 20000)
cek('tanpa profil: profilId null', kayaKertas.profilId === null)

import { cariTanggal } from './ocrStruk.js'

// ---- Fixture OCR NYATA (bukan rekonstruksi audit) ----
// Teks hasil tesseract.js (mesin yang sama dengan aplikasi, ind+eng,
// tessdata_fast) dari screenshot Shopee ASLI Boss
// (Screenshot_2026-12-07-01-17-03-944_com.shopee.id_0_lpcg.jpg).
// PSM 6 dan PSM 4 — dua mode segmentasi yang dipakai jalankanOcr.
// Perbedaan penting vs fixture audit: ada "Waktu Pemesanan 06-12-2026
// 23:24" (tanggal + jam pesanan ADA di layar), badge "Star" tidak terbaca
// OCR (teks putih di lencana merah), nomor telepon salah baca
// ("0050" -> "UU5U"), titik ribuan salah baca ("Rp21-780"), nama produk
// terseret teks thumbnail ("Rs: \"Kopi..."), dan ada bagian rekomendasi
// "Kamu Mungkin Juga Suka" di bawah pesanan.
const OCR_ASLI_6 = `117 m                        var ONE sill all 672
< Rincian Pesanan
(0) YOZep BakU (+62) 895-3184-UU5U
Perumahan De Wira Green View, Blok M14, RT.6/RW.... Lihat
 Mulih Kopi
Rs:       "Kopi Venesia Espresso House Blend Ar...
=  Giling Halus                                   x1
TA                                     Rp21-780 Rp19.602
Total Pesanan: Rp12.486
«iia Dengan VIP, kamu sudah hemat Rp9.385.
Butuh Bantuan?
D Hubungi Penjual
©) Customer Service Prioritas
No. Pesanan                        2612077XP4E07P | Salin
Metode Pembayaran                            SeaBank Bayar Instan
Waktu Pemesanan                                   06-12-2026 23:24
Waktu Pembayaran                                   06-12-2026 23:24
Lihat Lebih Sedikit
— Kamu Mungkin Juga Suka ——
— “4                 mea         =
,               WEL Peel
Batalkan Pesanan           Hubungi Penjual`

const OCR_ASLI_4 = `1:17 Ww                      ton NE will atl! SGD 67%

< Rincian Pesanan

(0) Yozep BAKU (+62) 895-3184-UUSU
Perumahan De Wira Green View, Blok M14, RT.6/RW.... Lihat

 Mulih Kopi

Rs:       ~ Kopi Venesia Espresso House Blend Ar...

“= 2  Giling Halus                           x1
wee
Nek                       Rp21-780 Rp19.602

Total Pesanan: Rp12.486
«iia Dengan VIP, kamu sudah hemat Rp9.385.

Butuh Bantuan?

D Hubungi Penjual

©) Customer Service Prioritas

No. Pesanan                          2612077XP4E07P | Salin

Metode Pembayaran                            SeaBank Bayar Instan

Waktu Pemesanan                                   06-12-2026 23:24

Waktu Pembayaran                                   06-12-2026 23:24
Lihat Lebih Sedikit

Kamu Mungkin Juga Suka

-8%                    Bank Tous          -37%
,                 WEL Pape

Batalkan Pesanan           Hubungi Penjual`

for (const [label, OCR] of [['PSM 6', OCR_ASLI_6], ['PSM 4', OCR_ASLI_4]]) {
  const b = bersihkanKebisinganLayar(OCR)
  cek(`[${label}] baris telepon dibuang walau digitnya salah baca`, !/895-3184/.test(b.teks) && !/Yozep|YOZep/.test(b.teks))
  cek(`[${label}] rekomendasi + harga rekomendasi dibuang`, !/Kamu Mungkin Juga Suka/.test(b.teks) && !/-8%/.test(b.teks) && !/-37%/.test(b.teks))
  cek(`[${label}] "Lihat Lebih Sedikit" dibuang`, !/Lihat Lebih Sedikit/.test(b.teks))
  cek(`[${label}] tanggal pesanan asli terbaca (bukan hari ini)`, cariTanggal(OCR) === '2026-12-06')
  const { profil: pAsli } = kenaliProfil(OCR)
  cek(`[${label}] profil Shopee dari OCR asli`, pAsli?.id === 'shopee')
  cek(`[${label}] toko dari baris pertama sebelum harga (badge tak terbaca)`, cariTokoEcommerce(b.teks, pAsli) === 'Mulih Kopi')
  cek(`[${label}] nomor referensi dari OCR asli`, cariReferensi(OCR, pAsli) === '2612077XP4E07P')
  const brg = cariBarangEcommerce(b.teks, pAsli)
  cek(`[${label}] satu barang dari OCR asli`, brg.length === 1)
  cek(`[${label}] nama barang bersih dari sampah OCR`, /Kopi Venesia/.test(brg[0].nama) && !/Rs:|"|wee|Nek|^TA/.test(brg[0].nama))
  cek(`[${label}] varian + qty dari OCR asli`, brg[0].varian === 'Giling Halus' && brg[0].qty === 1)
  cek(`[${label}] harga barang dari OCR asli`, brg[0].harga === 19602)
  const kAsli = kumpulkanKandidatNominal(b.teks, pAsli)
  cek(`[${label}] total dari OCR asli`, pilihTotal(b.teks, pAsli).nilai === 12486)
  cek(`[${label}] harga coret terbaca walau titik jadi strip`, kAsli.find((k) => k.nilai === 21780)?.coret === true)
  cek(`[${label}] label harga barang bersih`, kAsli.find((k) => k.nilai === 19602)?.label === 'Harga barang')
  const k2 = perkayaHasilStruk({ teks: OCR, total: 12486, merchant: 'Rincian Pesanan', tanggal: '2026-12-06', jenis: 'pengeluaran', keterangan: '', kategoriNama: '' })
  cek(`[${label}] pengayaan OCR asli: merchant + keterangan bersih`, k2.merchant === 'Mulih Kopi' && /Kopi Venesia/.test(k2.keterangan) && !/Rs:|wee|Nek/.test(k2.keterangan))
  cek(`[${label}] pengayaan OCR asli: 4 kandidat chip`, k2.kandidat.length === 4 && k2.kandidat[0].nilai === 12486)
}


// Regresi 8 Des 2026: toko tanpa badge terbaca jadi nama barang dan produk
// turun jadi varian ("RJ Abadie (Batu Asah ...)"). Keterangan harus produk saja.
for (const barisToko of ['RJ Abadie', 'Star RJ Abadie']) {
  const teksRJ = `Rincian Pesanan
SPX Standard
${barisToko}
Batu Asah Pengasah Mata Sugu Serut ....
Rp6.398
Total Pesanan Rp6.398
Metode Pembayaran SeaBank`
  const rRJ = perkayaHasilStruk({ teks: teksRJ, total: 6398, merchant: '', jenis: 'pengeluaran' })
  cek(`toko "${barisToko}" tidak nyangkut di keterangan`, rRJ.merchant === 'RJ Abadie' && rRJ.keterangan.startsWith('Batu Asah Pengasah Mata Sugu') && !/RJ Abadie/.test(rRJ.keterangan))
}


// Jam dari struk: Waktu Pembayaran menang atas Waktu Pemesanan.
const teksJam = `Rincian Pesanan
Star+ Zahira Center >
Siwak Basah Al KHAIR PREMIUM JUMB...
SIWAK AS SUNNAH x3
100% GARANSI PRODUK ASLI Rp3.470
Total Pesanan: Rp11.296
Waktu Pemesanan 08-12-2026 09:35
Waktu Pembayaran 08-12-2026 17:11`
const rJam = perkayaHasilStruk({ teks: teksJam, total: 11296, merchant: '', jenis: 'pengeluaran' })
cek('jam terisi dari Waktu Pembayaran', rJam.jam === '17:11')
cek('merchant bersih tanpa tanda ekor', rJam.merchant === 'Zahira Center')
cek('keterangan tanpa garansi', !/garansi/i.test(rJam.keterangan) && /Siwak Basah/.test(rJam.keterangan))

console.log(`profilStruk: ${lulus} cek lulus`)

// Nota Shopee (fixture disanitasi): penjual eksplisit + tabel produk.
const NOTA_SHOPEE = `Nota Pesanan
Nama Pembeli: Pembeli Contoh Nama Penjual: Deocare Official Store
No. Pesanan Tanggal Transaksi Metode Pembayaran
Rincian Pesanan
No. Produk Variasi Harga Produk Kuantitas Subtotal
Deocare Eau De Parfum 30mi Tahan Lama A       Embun Pa
roma Natural                                    fum, 30ml
Subtotal Rp27.600
Total Kuantitas (Aktif) 1 produk
Total Pembayaran Rp15.757`
const { profil: profilNota } = kenaliProfil(NOTA_SHOPEE)
cek('nota: merchant dari Nama Penjual, bukan pembeli', cariTokoEcommerce(NOTA_SHOPEE, profilNota) === 'Deocare Official Store')
const barangNota = cariBarangEcommerce(NOTA_SHOPEE, profilNota)
cek('nota: produk tabel terbaca utuh', barangNota[0]?.nama === 'Deocare Eau De Parfum 30ml Tahan Lama Aroma Natural' && barangNota[0]?.qty === 1)
const hasilNota = perkayaHasilStruk({ teks: NOTA_SHOPEE, total: 15757, merchant: '', jenis: 'pengeluaran' })
cek('nota: perkaya merchant + keterangan', hasilNota.merchant === 'Deocare Official Store' && /Deocare Eau De Parfum/.test(hasilNota.keterangan))
