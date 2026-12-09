// Kontrak file gabungan migrasi: isi harus persis gabungan migrasi 0004+
// terbaru (anti-drift), dibungkus satu transaksi, urutan versi naik.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bangunGabungan, daftarMigrasi } from '../../scripts/gabung-migrasi-supabase.mjs'

const daftar = daftarMigrasi()
assert.ok(daftar.length >= 12, 'migrasi 0004+ harus ada')
const versi = daftar.map((n) => Number(n.slice(8, 12)))
assert.deepEqual(versi, [...versi].sort((a, b) => a - b), 'urutan versi harus naik')
assert.equal(new Set(versi).size, versi.length, 'versi migrasi tidak boleh dobel')

const { nama, isi } = bangunGabungan()
const diDisk = readFileSync(new URL(`../../supabase/${nama}`, import.meta.url), 'utf8')
assert.equal(diDisk, isi, `supabase/${nama} drift — regenerate: node scripts/gabung-migrasi-supabase.mjs`)
assert.match(isi, /\nbegin;\n/, 'gabungan wajib satu transaksi (begin)')
assert.ok(isi.trimEnd().endsWith('commit;'), 'gabungan wajib ditutup commit')
for (const n of daftar) assert.ok(isi.includes(`-- ===== ${n} =====`), `penanda ${n} hilang`)

console.log('gabungMigrasi: ok')
