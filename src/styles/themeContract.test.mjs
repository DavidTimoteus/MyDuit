// Kontrak pastel neumorphism Hijau Flat Pastel (Boss 13 Des 2026).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const css = fs.readFileSync('src/styles/index.css', 'utf8');
console.log('--- Uji Theme Contract (Pastel Neumorphism Hijau Flat Pastel) ---');
const ada = (p, m) => { assert.ok(css.includes(p), m); console.log('  ok   ', m); };
ada('[data-theme="neumorphism"]', 'selector tema neumorphism');
for (const [t, h] of [['--color-neu-bg','#F7FAF7'],['--color-neu-surface','#F7FAF7'],['--color-neu-shadow-dark','#A9C4AF'],['--color-neu-text','#173324'],['--color-neu-primary','#A9D9BC'],['--color-neu-on-primary','#173F2A'],['--color-neu-income','#0E7A45'],['--color-neu-expense','#B23A48'],['--color-neu-info','#33617F'],['--color-neu-invest-soft','#EAD8C0']])
  ada(`${t}: ${h};`, `token ${t} pastel`);
ada('--color-primary: var(--color-neu-primary);', 'primary memakai token pastel');
ada('--clay-h-primary: 111, 185, 140;', 'RGB triple primary pastel');
const TERLARANG = ['#E5E5E5','#36AE7C','#EB5353','#187498','#F9D923','#1E6B48','#A92E2E'];
const jalan = (d) => fs.readdirSync(d, {withFileTypes:true}).flatMap(e => e.isDirectory() ? jalan(path.join(d,e.name)) : [path.join(d,e.name)]);
for (const f of jalan('src')) {
  if (!/\.(css|jsx|js)$/.test(f) || f.includes('.test.')) continue;
  const isi = fs.readFileSync(f,'utf8').toUpperCase();
  for (const hex of TERLARANG) assert.ok(!isi.includes(hex), `${f} masih memuat ${hex}`);
}
console.log('  ok    src non-tes bebas hex jenuh lama');
ada('box-shadow: 9px 9px 22px var(--color-neu-shadow-dark), -9px -9px 22px #FFFFFF !important;', 'shadow kartu neumorphism.io');
ada('box-shadow: inset 6px 6px 14px var(--color-neu-shadow-dark), inset -6px -6px 14px #FFFFFF !important;', 'shadow input cekung neumorphism.io');
assert.ok(!/background[^;{}]*(linear|radial)-gradient/.test(css), 'masih ada gradasi background UI');
console.log('  ok    UI flat tanpa gradasi background');
console.log('\nLULUS: Theme Contract pastel.\n');
