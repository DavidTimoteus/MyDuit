// Uji validasi matematika struk OCR: cocok diam, selisih disorot,
// kekurangan item jujur sebagai 'kurang', data kurang = tidak memvonis.
// Jalankan: node src/lib/validasiStruk.test.mjs
import { validasiMatematikaStruk, ekstrakPenyesuaian, TOLERANSI_PEMBULATAN } from './validasiStruk.js'
import { cariBarang } from './strukMeta.js'

let lulus = 0
let gagal = 0
const galat = []
function cek(nama, dapat, harap) {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else { gagal++; galat.push(`  ✗ ${nama}\n      harap: ${JSON.stringify(harap)}\n      dapat: ${JSON.stringify(dapat)}`) }
}
const status = (masukan) => validasiMatematikaStruk(masukan).status
const item = (...harga) => harga.map((h, i) => ({ nama: `Barang ${i + 1}`, qty: 1, harga: h }))

// Struk Indomaret Boss (foto 4578): item 13.500+14.700+7.500=35.700,
// voucher -(1.600+1.500+1.500)=-4.600, total 31.100 -> COCOK, diam.
const teksIndomaret = [
  'Indomaret', 'IDM ABON AYAM 80G 1 13500', 'VOUCHER -1.600',
  'TOP COFF CAPPCNO 6S 1 14700', 'VOUCHER -1.500',
  'INDFD SM C LI 5X18G 1 7500', 'VOUCHER -1.500',
  'TOTAL 31.100', 'DPP 28.091 PPN 3.009',
].join('\n')
const vIndo = validasiMatematikaStruk({ teks: teksIndomaret, barang: cariBarang(teksIndomaret), total: 31100 })
cek('indomaret cocok', [vIndo.status, vIndo.hitung, vIndo.selisih], ['cocok', 31100, 0])

// Item ketiga hilang dari keterangan (kelemahan OCR diketahui): jujur
// 'kurang' soal keterangan, bukan vonis total salah.
const vKurang = validasiMatematikaStruk({
  teks: teksIndomaret, barang: item(13500, 14700), total: 31100,
})
cek('item hilang = kurang', [vKurang.status, vKurang.selisih], ['kurang', -7500])

// Cocok polos + selisih kecil pembulatan kasir (<= toleransi) diam.
cek('cocok polos', status({ teks: '', barang: item(10000, 5000), total: 15000 }), 'cocok')
cek('pembulatan 100 diam', status({ teks: '', barang: item(10000, 5050), total: 14950 }), 'cocok')
cek('toleransi persis', TOLERANSI_PEMBULATAN, 100)

// Selisih besar: hitungan melebihi total -> selisih (total/keterangan ragu).
const vLebih = validasiMatematikaStruk({ teks: '', barang: item(20000, 15000), total: 30000 })
cek('lebih = selisih', [vLebih.status, vLebih.selisih], ['selisih', 5000])

// Pajak + layanan restoran: subtotal tercetak + service + PPN = total.
const teksResto = ['SUBTOTAL 100.000', 'SERVICE CHARGE 5.000', 'PPN 11.550', 'TOTAL 116.550'].join('\n')
cek('resto pajak+layanan cocok',
  status({ teks: teksResto, barang: item(60000, 40000), total: 116550 }), 'cocok')
// Aritmetika tercetak tidak menjumlah (total salah baca) -> selisih.
cek('subtotal tak menjumlah = selisih',
  status({ teks: teksResto, barang: item(60000, 40000), total: 106550 }), 'selisih')

// Diskon persen bernominal + voucher ringkasan hemat tidak dobel hitung.
const teksDiskon = ['DISKON 10% -5.000', 'ANDA HEMAT 5.000', 'TOTAL 45.000'].join('\n')
cek('diskon+hemat tidak dobel', status({ teks: teksDiskon, barang: item(50000), total: 45000 }), 'cocok')

// DPP/PPN rincian pajak-termasuk tidak ditambah dua kali.
cek('dpp/ppn tidak dobel',
  status({ teks: 'TOTAL 31.100\nDPP 28.091 PPN 3.009', barang: item(31100), total: 31100 }), 'cocok')

// Harga satuan x qty (layout tanpa total baris) tetap cocok.
cek('qty x harga satuan',
  status({ teks: '', barang: [{ nama: 'Kopi', qty: 2, harga: 10000 }], total: 20000 }), 'cocok')

// Total item tercetak = item terbaca tetapi jumlah kurang -> selisih.
cek('total item lengkap tapi kurang = selisih',
  status({ teks: 'TOTAL ITEM 2\nTOTAL 30.000', barang: item(10000, 15000), total: 30000 }), 'selisih')

// Data tidak cukup: diam, tidak mengarang vonis.
cek('total tidak terbaca', status({ teks: teksIndomaret, barang: item(13500), total: null }), 'tidak-bisa')
cek('tanpa item ber-harga', status({ teks: 'TOTAL 31.100', barang: [{ nama: 'Kopi', qty: 1, harga: null }], total: 31100 }), 'tidak-bisa')
cek('voucher tanpa nominal menahan vonis lebih',
  status({ teks: 'VOUCHER\nTOTAL 30.000', barang: item(35000), total: 30000 }), 'tidak-bisa')
cek('pajak persen saja menahan vonis kurang',
  status({ teks: 'PPN 11%\nTOTAL 33.300', barang: item(30000), total: 33300 }), 'tidak-bisa')

// Ekstraksi penyesuaian: format nominal Indonesia.
const p = ekstrakPenyesuaian('SUBTOTAL 1.234.500\nVOUCHER -12.500\nBIAYA LAYANAN 2.500\nTOTAL 1.224.500')
cek('ekstrak format ID', [p.subtotal, p.potongan, p.biaya], [1234500, [12500], [2500]])
cek('format ID cocok',
  status({ teks: 'SUBTOTAL 1.234.500\nVOUCHER -12.500\nBIAYA LAYANAN 2.500\nTOTAL 1.224.500', barang: [], total: 1224500 }),
  'cocok')

// Baris voucher terulang dari gabungan kandidat OCR: subset yang benar cocok.
cek('voucher dobel gabungan cocok',
  status({ teks: 'VOUCHER -1.600\nVOUCHER -1.500\nVOUCHER -1.500\nVOUCHER -1.600\nVOUCHER -1.500\nVOUCHER -1.500\nTOTAL 31.100', barang: item(13500, 14700, 7500), total: 31100 }),
  'cocok')
// Ekstraksi garble/tidak lengkap: diam, bukan peringatan palsu.
cek('hitungan negatif tidak memvonis',
  status({ teks: 'DISKON 18.110\nTOTAL 11.296', barang: item(4990), total: 11296 }), 'tidak-bisa')
cek('kurang jauh tidak memvonis',
  status({ teks: 'TOTAL 99.590', barang: item(10000), total: 99590 }), 'tidak-bisa')
cek('lebih absurd tidak memvonis',
  status({ teks: 'TOTAL 43.389', barang: item(519000), total: 43389 }), 'tidak-bisa')

cek('item garble melebihi total dibuang',
  validasiMatematikaStruk({ teks: 'TOTAL 70.000', barang: [...item(50000, 30000), { nama: 'Toko Sejahtera', qty: 10, harga: 91226 }], total: 70000 }).selisih,
  10000)

console.log(`validasiStruk: ${lulus} lulus, ${gagal} gagal`)
if (galat.length) { console.log(galat.join('\n')); process.exit(1) }
