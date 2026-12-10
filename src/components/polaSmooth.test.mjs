import assert from 'node:assert'
import { readFileSync } from 'node:fs'
const jsx = readFileSync(new URL('./AppLockGate.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../styles/index.css', import.meta.url), 'utf8')
const main = readFileSync(new URL('../main.jsx', import.meta.url), 'utf8')
const firebase = readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8')
// Canvas direct-draw: gambar sinkron di pointermove, tanpa rAF-coalesce
// (rAF menambah 1 frame latensi input-to-paint) dan tanpa setState per gerakan.
for (const s of ['canvasRef', 'getCoalescedEvents', 'tangkapSegmen', 'navigator.vibrate', 'pola-shake', "ubahFase('gagal')", "ubahFase('sukses')"])
  assert.ok(jsx.includes(s), `hilang: ${s}`)
assert.ok(!jsx.includes('requestAnimationFrame'), 'rAF-coalesce = latensi 1 frame')
assert.ok(!jsx.includes('backdrop-blur'), 'backdrop-blur mahal di HP')
assert.ok(!jsx.includes("transition: 'box-shadow"), 'transisi box-shadow repaint')
assert.ok(jsx.includes('rectRef'), 'rect harus di-cache saat pointerdown')
assert.ok(css.includes('@keyframes polaShake'))
assert.ok(css.includes('prefers-reduced-motion'))
// Update PWA cepat terdeteksi: cek SW saat resume/fokus/online, bukan load saja.
for (const s of ['visibilitychange', "'focus'", "'online'", 'setInterval(cekUpdate'])
  assert.ok(main.includes(s), `cek update SW hilang: ${s}`)
// Root '/' tidak boleh ter-cache 1 jam (header /index.html tidak menjangkaunya).
assert.ok(firebase.includes('"source": "/"'), 'header no-cache untuk / hilang')
console.log('polaSmooth.test: OK')
