// Kontrak kontras WCAG AA palet pastel Hijau Gradasi (Boss 13 Des 2026):
// pastel di permukaan/CTA, teks makna versi gelap di atas latar pastel.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
function luminansi(hex){const[r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);const f=c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4;return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b);}
function rasio(fg,bg){const[a,b]=[luminansi(fg),luminansi(bg)].sort((x,y)=>y-x);return(a+0.05)/(b+0.05);}
const BG='#F7FAF7';
console.log('--- Uji Contrast Contract pastel (WCAG AA) ---');
for (const [fg,bg,nama] of [
 ['#173324',BG,'teks utama'],['#496453',BG,'teks muted'],['#52705E',BG,'teks faint'],
 ['#0E7A45',BG,'pemasukan'],['#B23A48',BG,'pengeluaran'],['#33617F',BG,'info/cicilan'],
 ['#7A5A12',BG,'peringatan'],['#713F12','#EAD8C0','investasi di beige'],['#7C2D12','#F6DDC8','tukar'],
 ['#173F2A','#A9D9BC','teks CTA hijau flat pastel'],['#FFFFFF','#0E6B3E','teks hijau strong'],
 ['#6B2226','#F3C2C6','teks CTA danger pastel'],['#1E4258','#C2D9E8','teks CTA info pastel'],
 ['#5E4708','#F2DFA7','teks CTA warning pastel'],
]) { const r=rasio(fg,bg); assert.ok(r>=4.5,`${nama} ${r.toFixed(2)}<4.5`); console.log(`  ok    ${nama}: ${r.toFixed(2)}:1`); }
const DIR=dirname(fileURLToPath(import.meta.url));
const css=readFileSync(join(DIR,'index.css'),'utf8');
for (const s of ['.text-primary { color: var(--color-neu-income) !important; }',
 'html[data-theme] .solid-primary.solid-primary','background-color: var(--color-neu-primary) !important;',
 'color: var(--color-neu-on-primary) !important;','.flatpickr-calendar'])
  assert.ok(css.includes(s),`index.css tidak memuat ${s}`);
console.log('  ok    css: override pastel solid/teks/kalender terpasang');
const toast=readFileSync(join(DIR,'..','components','ToastHost.jsx'),'utf8');
assert.ok(!toast.includes('aria-hidden="true"'),'ToastHost aria-hidden');
const clayUi=readFileSync(join(DIR,'..','components','clay-ui.jsx'),'utf8');
assert.ok(!clayUi.includes(".style.outline = 'none'"),'clay-ui outline');
console.log('\nLULUS: Contrast Contract pastel.\n');
