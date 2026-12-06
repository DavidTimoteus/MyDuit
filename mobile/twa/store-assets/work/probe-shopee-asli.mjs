// Probe: parser + pengayaan ASLI MyDuit di atas teks OCR NYATA dari
// screenshot Shopee Boss (tesseract.js PSM 6 & 4) + fixture audit (teks bersih).
import { readFileSync } from 'node:fs'
import { cariTotal, cariTanggal, cariMerchant, cariJenis } from '/home/hatch/workspace/MyDuit/src/lib/ocrStruk.js'
import { cariPembayar } from '/home/hatch/workspace/MyDuit/src/lib/strukMeta.js'
import { perkayaHasilStruk } from '/home/hatch/workspace/MyDuit/src/lib/perkayaStruk.js'

const KERJA = '/home/hatch/workspace/MyDuit/mobile/twa/store-assets/work'
for (const [nama, teks] of [
  ['PSM 6 (asli)', readFileSync(`${KERJA}/ocr-shopee-asli-psm6.txt`, 'utf8')],
  ['PSM 4 (asli)', readFileSync(`${KERJA}/ocr-shopee-asli-psm4.txt`, 'utf8')],
]) {
  console.log(`\n===== ${nama} =====`)
  console.log('cariTotal   :', JSON.stringify(cariTotal(teks)))
  console.log('cariTanggal :', JSON.stringify(cariTanggal(teks)))
  console.log('cariMerchant:', JSON.stringify(cariMerchant(teks)))
  console.log('cariPembayar:', JSON.stringify(cariPembayar(teks)))
  const kaya = perkayaHasilStruk({
    teks, total: cariTotal(teks).total, merchant: cariMerchant(teks),
    tanggal: cariTanggal(teks), jenis: cariJenis(teks),
    keterangan: '', kategoriNama: '',
  })
  console.log('kaya.merchant   :', JSON.stringify(kaya.merchant))
  console.log('kaya.total      :', kaya.total, '| sumber:', JSON.stringify(kaya.totalSumber))
  console.log('kaya.tanggal    :', JSON.stringify(kaya.tanggal))
  console.log('kaya.keterangan :', JSON.stringify(kaya.keterangan))
  console.log('kaya.kategori   :', JSON.stringify(kaya.kategoriNama))
  console.log('kaya.ref        :', JSON.stringify(kaya.nomorReferensi))
  console.log('kaya.kandidat   :', JSON.stringify(kaya.kandidat?.map((k) => [k.nilai, k.label, k.coret])))
  console.log('kaya.barang     :', JSON.stringify(kaya.barang))
}
