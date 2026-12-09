import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const baca = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const privasi = baca('../../public/privacy.html')
const ketentuan = baca('../../public/terms.html')
const auth = baca('../components/AuthScreen.jsx')
const readme = baca('../../README.md')
const readmeEn = baca('../../README.en.md')

for (const [nama, html] of [['privasi', privasi], ['ketentuan', ketentuan]]) {
  assert.match(html, /lang="id"/, `${nama}: bahasa dokumen`)
  assert.match(html, /10 Desember 2026/, `${nama}: tanggal ID`)
  assert.match(html, /10 December 2026/, `${nama}: tanggal EN`)
  assert.match(html, /Bahasa Indonesia/, `${nama}: bagian ID`)
  assert.match(html, /English/, `${nama}: bagian EN`)
  assert.doesNotMatch(html, /Cloud Firestore|Firebase Authentication|Firestore Security Rules/, `${nama}: backend lama`)
  assert.doesNotMatch(html, /tersertifikasi|certified|jaminan cadangan|guaranteed backup/i, `${nama}: klaim berlebih`)
}

assert.match(privasi, /Supabase Auth/)
assert.match(privasi, /PostgreSQL/)
assert.match(privasi, /Row Level Security/)
assert.match(privasi, /Firebase Hosting hanya menyajikan berkas aplikasi/)
assert.match(privasi, /Firebase Hosting only serves the application files/)
assert.match(privasi, /Tesseract\.js.*perangkat/s)
assert.match(privasi, /Gemini.*opsional.*kunci API milik pengguna/s)
assert.match(privasi, /optional.*Gemini.*user's own API key/s)
assert.match(privasi, /IndexedDB/)
assert.match(privasi, /localStorage/)
assert.match(privasi, /90 hari/)
assert.match(privasi, /90 days/)
assert.match(privasi, /hapus akun/i)
assert.match(privasi, /delete-account\.html/)
assert.match(privasi, /jangan.*data keuangan.*GitHub/is)
assert.match(privasi, /do not.*financial data.*GitHub/is)

assert.match(ketentuan, /bukan.*nasihat keuangan/is)
assert.match(ketentuan, /not.*financial advice/is)
assert.match(ketentuan, /cadangan JSON/i)
assert.match(ketentuan, /JSON backup/i)
assert.match(ketentuan, /tanpa jaminan|apa adanya/i)
assert.match(ketentuan, /as is/i)
assert.match(ketentuan, /Supabase/)

assert.match(auth, /href="\/privacy\.html"/)
assert.match(auth, /href="\/terms\.html"/)
assert.match(readme, /privacy\.html/)
assert.match(readme, /terms\.html/)
assert.match(readmeEn, /privacy\.html/)
assert.match(readmeEn, /terms\.html/)

// Ketetapan hukum: sitasi resmi, tanpa overclaim kepatuhan/sertifikasi.
for (const [nama, html] of [['privasi', privasi], ['ketentuan', ketentuan]]) {
  assert.match(html, /Undang-Undang Nomor 27 Tahun 2022/, `${nama}: UU PDP`)
  assert.match(html, /Undang-Undang Nomor 11 Tahun 2008.*Undang-Undang Nomor 1 Tahun 2024/s, `${nama}: UU ITE`)
  assert.match(html, /Peraturan Pemerintah Nomor 71 Tahun 2019/, `${nama}: PP 71/2019`)
  assert.match(html, /Undang-Undang Nomor 8 Tahun 1999/, `${nama}: UU Perlindungan Konsumen`)
  assert.match(html, /Regulation \(EU\) 2016\/679/, `${nama}: GDPR`)
  assert.match(html, /UK GDPR/, `${nama}: UK GDPR`)
  assert.match(html, /CCPA.*CPRA/s, `${nama}: CCPA/CPRA`)
  assert.match(html, /tidak.*menyatakan.*patuh|bukan.*pernyataan kepatuhan/is, `${nama}: tanpa overclaim ID`)
  assert.match(html, /does not.*claim.*complian|not a statement of compliance/is, `${nama}: tanpa overclaim EN`)
  assert.doesNotMatch(html, /GDPR compliant|patuh GDPR|CCPA compliant|patuh CCPA/i, `${nama}: klaim patuh asing`)
}
assert.match(privasi, /hak.*subjek data/is)
assert.match(privasi, /data subject rights/i)
assert.match(ketentuan, /hukum Republik Indonesia/)
assert.match(ketentuan, /laws of the Republic of Indonesia/)
assert.match(ketentuan, /tidak mengurangi hak.*tidak dapat dikesampingkan/is)
assert.match(ketentuan, /does not limit.*rights.*cannot be waived/is)

console.log('Halaman publik privasi dan ketentuan lulus.')
