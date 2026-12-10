// Uji gerbang anti huruf liar OCR. Jalankan: node src/lib/saringGarble.test.mjs
import { tokenGarble, saringNilaiOcr, saringHasilOcr } from './saringGarble.js'

let lulus = 0
let gagal = 0
const galat = []
function cek(nama, dapat, harap) {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else { gagal++; galat.push(`  ✗ ${nama}\n      harap: ${JSON.stringify(harap)}\n      dapat: ${JSON.stringify(dapat)}`) }
}

cek('token tanpa vokal garble', tokenGarble('CSRS'), true)
cek('token simbol garble', tokenGarble('£'), true)
cek('token digit-huruf garble', tokenGarble('Sm575011'), true)
cek('nominal bukan nama', tokenGarble('Rp4.990'), true)
cek('ukuran sah', tokenGarble('30ml'), false)
cek('qty sah', tokenGarble('1pcs'), false)
cek('domain toko sah', tokenGarble('seventwo.id'), false)
cek('kata kamus sah', tokenGarble('Kemeja'), false)

cek('merchant bersih lolos', saringNilaiOcr('Indomaret').nilai, 'Indomaret')
cek('merchant garble dikosongkan', saringNilaiOcr('AMGPANDAN', null, { merchant: true }).nilai, '')
cek('prefix garble merchant ragu dikosongkan', saringNilaiOcr('ET De ARra', null, { merchant: true }).nilai, '')
cek('keterangan garble total dikosongkan', saringNilaiOcr('GD Ul Ail =: GD').nilai, '')
cek('item bersih dipertahankan', saringNilaiOcr('Kemeja Premium Kain Toyobo').nilai, 'Kemeja Premium Kain Toyobo')
cek('nominal di keterangan dibuang', saringNilaiOcr('Em Ens Nu Rp4.990').nilai, '')
cek('satu kata kamus pendek tak selamatkan garble', saringNilaiOcr('Tulep Darl (tol) Uudu').nilai, '')
cek('token berulang didedupe', saringNilaiOcr('Siwak Basah Premium Jumbo Premium Jumbo 1pcs').nilai, 'Siwak Basah Premium Jumbo 1pcs')

const kandidat = [
  { merchant: 'Zahira Center', keterangan: 'Siwak Basah Premium 1pcs' },
  { merchant: 'Zahira Center', keterangan: 'Siwak Basah Premium Jumbo 1pcs' },
  { merchant: 'Zahira Center', keterangan: 'Siwak Basah Premium 3pcs' },
]
const hasil = saringHasilOcr(
  { merchant: 'Zahira Center', keterangan: 'Xyzabc Siwak Basah Premium 1pcs', barang: [{ nama: 'Siwak Basah', qty: 1 }] },
  kandidat,
)
cek('token sekali muncul dibuang voting', hasil.keterangan, 'Siwak Basah Premium 1pcs')
cek('merchant voting lolos', hasil.merchant, 'Zahira Center')

const ragu = saringHasilOcr({ merchant: 'CNL Il', keterangan: 'GD Ul Ail' }, kandidat)
cek('merchant ragu kosong', ragu.merchant, '')
cek('keterangan ragu kosong', ragu.keterangan, '')
cek('peringatan garble ditandai', ragu.peringatanGarble, true)

console.log(`saringGarble: ${lulus} lulus, ${gagal} gagal`)
if (galat.length) { console.log(galat.join('\n')); process.exit(1) }
