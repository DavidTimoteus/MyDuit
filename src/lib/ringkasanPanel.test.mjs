// Panel kanan lazy-load: ringkasan yang dikirim view sebelum panel mount
// tidak boleh hilang (panel tampil nol padahal data utama ada).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { ambilRingkasanPanel, kirimRingkasanPanel } from './ringkasanPanel.js'

const terkirim = []
globalThis.window = { dispatchEvent: (e) => { terkirim.push([e.type, e.detail]); return true } }

// Kirim SEBELUM panel mount (belum ada pendengar) — tetap harus bisa diambil.
kirimRingkasanPanel('myduit:utang-update', 'uid-a', { aktifCount: 6 })
assert.deepEqual(terkirim, [['myduit:utang-update', { aktifCount: 6 }]])
assert.deepEqual(ambilRingkasanPanel('myduit:utang-update', 'uid-a'), { aktifCount: 6 })

// Isolasi per-UID: ringkasan user lain tidak boleh terbaca.
assert.equal(ambilRingkasanPanel('myduit:utang-update', 'uid-b'), null)
assert.equal(ambilRingkasanPanel('myduit:statistik-update', 'uid-a'), null)

// Kiriman terbaru menimpa yang lama.
kirimRingkasanPanel('myduit:utang-update', 'uid-a', { aktifCount: 5 })
assert.deepEqual(ambilRingkasanPanel('myduit:utang-update', 'uid-a'), { aktifCount: 5 })
delete globalThis.window

// Kontrak pemakaian: view mengirim lewat helper, panel menginisialisasi dari cache.
const baca = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
for (const [view, panel, event] of [
  ['../features/utang/UtangView.jsx', '../features/utang/UtangAsidePanel.jsx', 'myduit:utang-update'],
  ['../features/statistik/StatistikView.jsx', '../features/statistik/StatistikAsidePanel.jsx', 'myduit:statistik-update'],
  ['../features/budget/BudgetView.jsx', '../features/budget/BudgetAsidePanel.jsx', 'myduit:budget-update'],
]) {
  assert.ok(baca(view).includes(`kirimRingkasanPanel('${event}'`) || baca(view).includes(`kirimRingkasanPanel("${event}"`), `${view} harus kirim lewat helper`)
  assert.ok(baca(panel).includes(`ambilRingkasanPanel('${event}'`), `${panel} harus inisialisasi dari cache`)
}

console.log('ringkasanPanel: lulus')
