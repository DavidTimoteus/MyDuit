// Kontrak pastel neumorphism Mint Cream (Boss 13 Des 2026).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const css = fs.readFileSync('src/styles/index.css', 'utf8');
console.log('--- Uji Theme Contract (Pastel Neumorphism Mint Cream) ---');
const ada = (p, m) => { assert.ok(css.includes(p), m); console.log('  ok   ', m); };
ada('[data-theme="neumorphism"]', 'selector tema neumorphism');
for (const [t, h] of [['--color-neu-bg','#EAF3EC'],['--color-neu-surface','#EAF3EC'],['--color-neu-shadow-dark','#C2D6C6'],['--color-neu-text','#2E4038'],['--color-neu-primary','#A9D9BC'],['--color-neu-on-primary','#173F2A'],['--color-neu-income','#1F6B45'],['--color-neu-expense','#A63D40'],['--color-neu-info','#33617F'],['--color-neu-invest-soft','#EAD8C0']])
  ada(`${t}: ${h};`, `token ${t} pastel`);
ada('--color-primary: var(--color-neu-primary);', 'primary memakai token pastel');
ada('--clay-h-primary: 111, 181, 140;', 'RGB triple primary pastel');
const TERLARANG = ['#E5E5E5','#36AE7C','#EB5353','#187498','#F9D923','#1E6B48','#A92E2E'];
const jalan = (d) => fs.readdirSync(d, {withFileTypes:true}).flatMap(e => e.isDirectory() ? jalan(path.join(d,e.name)) : [path.join(d,e.name)]);
for (const f of jalan('src')) {
  if (!/\.(css|jsx|js)$/.test(f) || f.includes('.test.')) continue;
  const isi = fs.readFileSync(f,'utf8').toUpperCase();
  for (const hex of TERLARANG) assert.ok(!isi.includes(hex), `${f} masih memuat ${hex}`);
}
console.log('  ok    src non-tes bebas hex jenuh lama');
console.log('\nLULUS: Theme Contract pastel.\n');
