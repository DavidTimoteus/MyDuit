import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const fb = readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8')
const csp = fb.match(/default-src[^"]+/)[0]
const dir = (n) => csp.split(';').find((d) => d.trim().startsWith(n)) || ''
assert.ok(!dir('script-src').includes('jsdelivr'), 'script-src tanpa CDN (OCR self-host)')
const ocr = readFileSync(new URL('./ocrStruk.js', import.meta.url), 'utf8')
assert.ok(ocr.includes("workerPath: '/ocr/worker.min.js'") && ocr.includes("corePath: '/ocr'") && ocr.includes("langPath: '/ocr/lang'"), 'aset OCR same-origin')
assert.ok(!dir('worker-src').includes('jsdelivr'), 'worker-src tanpa CDN umum')
assert.ok(dir('connect-src').includes('cdn.jsdelivr.net'), 'kurs tetap bisa connect')
assert.ok(new Set(dir('connect-src').split(/\s+/)).has('https://api.coinbase.com'), 'kurs intraday Coinbase bisa connect')
assert.ok(csp.includes("object-src 'none'") && csp.includes("frame-ancestors 'none'"))
assert.ok(existsSync(new URL('../../.github/dependabot.yml', import.meta.url)), 'Dependabot ada')
assert.ok(existsSync(new URL('../../.github/workflows/codeql.yml', import.meta.url)), 'CodeQL ada')
console.log('keamananHeader: lulus')
// Pengerasan 0034: action dipin SHA, log klien tanpa objek galat mentah,
// jalur hapus akun server-side ada (belum deploy = belum terbukti live).
import { readdirSync } from 'node:fs'
for (const f of readdirSync(new URL('../../.github/workflows/', import.meta.url))) {
  const isi = readFileSync(new URL(`../../.github/workflows/${f}`, import.meta.url), 'utf8')
  for (const m of isi.matchAll(/uses:\s*([^\s]+)/g)) {
    assert.match(m[1], /@[0-9a-f]{40}$/, `${f}: ${m[1]} wajib pin SHA`)
  }
}
const boundary = readFileSync(new URL('../components/ErrorBoundary.jsx', import.meta.url), 'utf8')
assert.doesNotMatch(boundary, /console\.error\([^)]*,\s*error/)
assert.ok(existsSync(new URL('../../supabase/functions/hapus-akun/index.ts', import.meta.url)))
const fnHapus = readFileSync(new URL('../../supabase/functions/hapus-akun/index.ts', import.meta.url), 'utf8')
assert.match(fnHapus, /status === 204 \? null/, 'OPTIONS 204 tanpa body (preflight tidak 500)')
assert.ok(existsSync(new URL('../../docs/KEAMANAN-ASVS-L2.md', import.meta.url)))
console.log('keamananPengerasan: lulus')
