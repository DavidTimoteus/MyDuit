import assert from 'node:assert'
import { readFileSync } from 'node:fs'
const jsx = readFileSync(new URL('./AppLockGate.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../styles/index.css', import.meta.url), 'utf8')
for (const s of ['requestAnimationFrame', 'tangkapSegmen', 'navigator.vibrate', 'pola-shake', "fase === 'gagal'", "setFase('sukses')", 'cubic-bezier(0.34,1.8,0.64,1)'])
  assert.ok(jsx.includes(s), `hilang: ${s}`)
// Perf HP: drag pola tidak boleh repaint mahal per gerakan.
assert.ok(!jsx.includes('backdrop-blur'), 'backdrop-blur mahal di HP')
assert.ok(!jsx.includes('jejakRef'), 'glow polyline mahal')
assert.ok(!jsx.includes("transition: 'box-shadow"), 'transisi box-shadow repaint')
assert.ok(jsx.includes('rectRef'), 'rect harus di-cache saat pointerdown')
assert.ok(css.includes('@keyframes polaShake'))
assert.ok(css.includes('prefers-reduced-motion'))
console.log('polaSmooth.test: OK')
