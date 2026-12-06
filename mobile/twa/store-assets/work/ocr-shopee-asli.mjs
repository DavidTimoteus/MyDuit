// OCR screenshot Shopee ASLI (bukan fixture audit) dengan mesin yang sama
// dengan aplikasi (tesseract.js dari node_modules MyDuit) + traineddata
// tessdata_fast di ~/workspace/tessdata. Teks hasil OCR disimpan sebagai
// fixture di work/ untuk uji regresi (bukan di /tmp — /tmp dibersihkan).
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire('/home/hatch/workspace/MyDuit/package.json')
const { createWorker } = require('tesseract.js')

const GAMBAR = '/home/hatch/workspace/user/files/Screenshot_2026-12-07-01-17-03-944_com.shopee.id_0_lpcg.jpg'
const KELUAR = '/home/hatch/workspace/MyDuit/mobile/twa/store-assets/work/ocr-shopee-asli-psm'

const worker = await createWorker(['ind', 'eng'], 1, {
  langPath: '/home/hatch/workspace/tessdata/',
  logger: (m) => { if (m.status === 'recognizing text') process.stdout.write(`\rprogres: ${Math.round(m.progress * 100)}%`) },
})

for (const psm of ['6', '4']) {
  await worker.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: '1' })
  const r = await worker.recognize(GAMBAR)
  const teks = r.data.text || ''
  const alnum = (teks.match(/[A-Za-z0-9]/g) || []).length
  console.log(`\n--- PSM ${psm} | confidence ${Math.round(r.data.confidence || 0)} | alnum ${alnum} ---`)
  console.log(teks)
  writeFileSync(`${KELUAR}${psm}.txt`, teks)
}

await worker.terminate()
console.log('\nSELESAI')
