// Regresi bug ikon ligatur + font teks beda: Material Symbols dan Manrope
// wajib lokal (subset), bukan Google Fonts. Bila CDN lambat/gagal/cache PWA
// basi, ikon tampil sebagai potongan teks ("ho", "ap", "tre") dan teks
// jatuh ke font sistem yang tampilannya beda di layar Boss.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const baca = (p) => readFileSync(join(root, p), 'utf8')
let lulus = 0
let total = 0
const galat = []
const cek = (nama, ok) => {
  total += 1
  if (ok) lulus += 1
  else galat.push(nama)
}

const html = baca('index.html')
const css = baca('src/styles/index.css')
const vite = baca('vite.config.js')
const firebase = baca('firebase.json')
const daftar = baca('src/styles/material-symbols-icons.txt')
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean)
const terdaftar = new Set(daftar)
const berkasFont = 'public/fonts/material-symbols-subset-v1.woff2'

cek('index tidak memuat Material Symbols dari Google Fonts',
  !/fonts\.googleapis\.com[^"']*Material/i.test(html))
cek('font ikon lokal ada dan bukan berkas kosong',
  existsSync(join(root, berkasFont)) && statSync(join(root, berkasFont)).size > 1000)
cek('@font-face ikon menunjuk berkas lokal dengan font-display block',
  /@font-face\s*\{[^}]*font-family:\s*'Material Symbols Outlined';[^}]*font-display:\s*block;[^}]*src:\s*url\('\/fonts\/material-symbols-subset-v1\.woff2'\)\s*format\('woff2'\);/s.test(css))
cek('index mem-preload font ikon lokal',
  html.includes('rel="preload" href="/fonts/material-symbols-subset-v1.woff2" as="font" type="font/woff2" crossorigin'))
cek('service worker mem-precache font ikon lokal',
  vite.includes("'fonts/*.woff2'"))
cek('font ikon berversi di-cache immutable',
  firebase.includes('"/fonts/**"'))
cek('guard anti-ligatur 1em tetap ada',
  /\.material-symbols-outlined \{[^}]*width: 1em;[^}]*overflow: hidden;/s.test(css))
cek('daftar ikon subset terurut dan tanpa duplikat',
  daftar.length === terdaftar.size && daftar.join('\n') === [...daftar].sort().join('\n'))

const berkasManrope = 'public/fonts/manrope-latin-v1.woff2'
cek('tidak ada Google Fonts sama sekali di index/vite/firebase',
  !/fonts\.(googleapis|gstatic)\.com/.test(html + vite + firebase))
cek('font Manrope lokal ada dan bukan berkas kosong',
  existsSync(join(root, berkasManrope)) && statSync(join(root, berkasManrope)).size > 1000)
cek('@font-face Manrope lokal variabel 400-800 font-display swap',
  /@font-face\s*\{[^}]*font-family:\s*'Manrope';[^}]*font-weight:\s*400 800;[^}]*font-display:\s*swap;[^}]*src:\s*url\('\/fonts\/manrope-latin-v1\.woff2'\)\s*format\('woff2'\);/s.test(css))
cek('index mem-preload font Manrope lokal',
  html.includes('rel="preload" href="/fonts/manrope-latin-v1.woff2" as="font" type="font/woff2" crossorigin'))
cek('lisensi Manrope (OFL) ikut disimpan',
  existsSync(join(root, 'public/fonts/Manrope-OFL.txt')))

// Audit nama ikon dari kode: teks langsung di span ikon, ekspresi ternary,
// field/prop icon|ikon, dan variabel bernama *icon*/*ikon*.
const dipakai = new Set()
const jalan = (dir) => {
  for (const entri of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entri.name)
    if (entri.isDirectory()) jalan(p)
    else if (/\.(jsx|js)$/.test(entri.name) && !entri.name.endsWith('.test.mjs')) {
      const s = readFileSync(p, 'utf8')
      for (const m of s.matchAll(/material-symbols-outlined[^>]*>\s*([a-z][a-z0-9_]*)\s*<\/span>/gs)) dipakai.add(m[1])
      for (const m of s.matchAll(/material-symbols-outlined[^>]*>\s*\{([^}]+)\}\s*<\/span>/gs)) {
        // Hanya nilai hasil ternary (sesudah ? atau :), bukan pembanding level/status.
        for (const q of m[1].matchAll(/[?:]\s*['"]([a-z][a-z0-9_]*)['"]/g)) dipakai.add(q[1])
      }
      for (const m of s.matchAll(/\b(?:icon|ikon)\s*[:=]\s*['"]([a-z][a-z0-9_]*)['"]/g)) dipakai.add(m[1])
      for (const m of s.matchAll(/\b(?:const|let)\s+\w*(?:icon|ikon)\w*\s*=([^;]+);/gis)) {
        if (/^\s*[[{]/.test(m[1])) continue // daftar objek: field icon ditangkap pola di atas
        for (const q of m[1].matchAll(/[?:]\s*['"]([a-z][a-z0-9_]*)['"]/g)) dipakai.add(q[1])
      }
    }
  }
}
jalan(join(root, 'src'))
const hilang = [...dipakai].filter((n) => !terdaftar.has(n)).sort()
cek(`semua ${dipakai.size} ikon di kode masuk subset${hilang.length ? ` (hilang: ${hilang.join(', ')})` : ''}`,
  hilang.length === 0)

console.log(`\n${galat.length ? 'GAGAL' : 'LULUS'}: ${lulus}/${total} cek font ikon lolos`)
if (galat.length) throw new Error(`Uji fontIkon gagal: ${galat.join(' | ')}`)
