// src/styles/themeContract.test.mjs
// Verifikasi integritas kontrak tema [data-theme="neumorphism"] dan palet 4-warna
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync('src/styles/index.css', 'utf8');

console.log('--- Menjalankan Uji Theme Contract (Neumorphism & 4-Color Palette) ---');

function assertContains(pattern, msg) {
  assert.ok(css.includes(pattern), msg);
  console.log('  ok   ', msg);
}

// 1. Selector tema
assertContains('[data-theme="neumorphism"]', 'selector tema [data-theme="neumorphism"] terdefinisi');

// 2. Permukaan kanvas abu terang neumorphism #E9EEF2 (Boss 13 Des 2026)
assertContains('--clay-bg: #E9EEF2;', 'token --clay-bg disetel ke #E9EEF2');
assertContains('background-color: #E9EEF2 !important;', 'background-color #E9EEF2 terpasang pada kartu/sheet/body');

// 3. Palet 4-warna terstandarisasi
assertContains('--color-primary: #A9D9BC;', 'token primary flat pastel (#A9D9BC)');
assertContains('--color-danger: #F3B8B8;', 'token danger flat pastel (#F3B8B8)');
assertContains('--color-info: #A9C7E8;', 'token info flat pastel (#A9C7E8)');
assertContains('--color-warning: #F5DE8A;', 'token warning flat pastel (#F5DE8A)');
assertContains('--clay-h-primary: 54, 174, 124;', 'RGB triple primary disetel ke (54, 174, 124)');
assertContains('--clay-h-danger: 235, 83, 83;', 'RGB triple danger disetel ke (235, 83, 83)');
assertContains('--clay-h-blue: 24, 116, 152;', 'RGB triple blue disetel ke (24, 116, 152)');
assertContains('--clay-h-amber: 249, 217, 35;', 'RGB triple amber disetel ke (249, 217, 35)');

// 4. Dual directional shadows
assertContains('-8px -8px 20px rgba(255, 255, 255, 0.75)', 'dual shadow dropShadow (raised) terpasang');
assertContains('inset -4px -4px 8px rgba(255, 255, 255, 0.80)', 'dual shadow innerShadow (sunken) terpasang');
assertContains('text-shadow:', '3D relief text-shadow terpasang untuk tipografi timbul');

console.log('\nLULUS: Semua uji Theme Contract lolos.\n');
