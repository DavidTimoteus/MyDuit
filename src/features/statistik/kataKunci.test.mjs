// Tes definisi kata kunci "Cek pengeluaran" (StatistikView).
// Jalankan: node src/features/statistik/kataKunci.test.mjs
import assert from "node:assert/strict";
import {
  kataDariTeks,
  cocokKataKunci,
  filterKataKunci,
} from "./kataKunci.js";

// (1) Kata utuh, huruf besar/kecil sama saja.
assert.deepEqual(kataDariTeks("Kopi Kenangan"), ["kopi", "kenangan"]);
assert.equal(cocokKataKunci("Kopi Kenangan", "kopi"), true);
assert.equal(cocokKataKunci("kopi susu gula aren", "KOPI"), true);
console.log("  ok    kata utuh + huruf kecil");

// (2) Substring TIDAK cukup — "kopiko" bukan "kopi".
assert.equal(cocokKataKunci("beli kopiko 1 bungkus", "kopi"), false);
assert.equal(cocokKataKunci("Kopiko", "kopi"), false);
console.log("  ok    substring ditolak (kopiko)");

// (3) Nama merchant tanpa kata itu tidak cocok — keterbatasan jujur.
assert.equal(cocokKataKunci("Starbucks", "kopi"), false);
assert.equal(cocokKataKunci("Janji Jiwa", "kopi"), false);
console.log("  ok    merchant tanpa kata tidak cocok");

// (4) Catatan kosong / kata kunci kosong tidak pernah cocok.
assert.equal(cocokKataKunci("", "kopi"), false);
assert.equal(cocokKataKunci("kopi susu", ""), false);
assert.equal(cocokKataKunci("kopi susu", "   "), false);
console.log("  ok    catatan/kata kunci kosong");

// (5) Beberapa kata: semua harus ada, urutan bebas.
assert.equal(cocokKataKunci("beli kopi susu gula aren", "kopi susu"), true);
assert.equal(cocokKataKunci("kopi susu", "susu kopi"), true);
assert.equal(cocokKataKunci("kopi saja", "kopi susu"), false);
console.log("  ok    kata kunci multi-kata");

// (6) Tanda baca bukan pemisah kata yang menghalangi.
assert.equal(cocokKataKunci("kopi, pagi ini", "kopi"), true);
assert.equal(cocokKataKunci("kopi-susu", "kopi susu"), true);
console.log("  ok    tanda baca");

// (7) Filter: hanya pengeluaran, bukan yang dihapus, bukan pindah saldo.
const docs = [
  { id: "a", jenis: "pengeluaran", catatan: "Kopi Kenangan", akunId: "a1", deleted: false },
  { id: "b", jenis: "pengeluaran", catatan: "kopi susu", akunId: "a2", deleted: false },
  { id: "c", jenis: "pemasukan", catatan: "kopi", akunId: "a1", deleted: false },
  { id: "d", jenis: "pengeluaran", catatan: "kopi", akunId: "a1", deleted: true },
  { id: "e", jenis: "pindah saldo", catatan: "kopi", akunId: "a1", deleted: false },
  { id: "f", jenis: "pengeluaran", catatan: "Starbucks", akunId: "a1", deleted: false },
  { id: "g", jenis: "pengeluaran", catatan: "kopiko", akunId: "a1", deleted: false },
];
assert.deepEqual(
  filterKataKunci(docs, "kopi", "semua").map((t) => t.id),
  ["a", "b"],
);
assert.deepEqual(
  filterKataKunci(docs, "kopi", "a1").map((t) => t.id),
  ["a"],
);
assert.deepEqual(filterKataKunci(docs, "", "semua"), []);
assert.deepEqual(filterKataKunci(docs, "teh", "semua"), []);
console.log("  ok    filter: pengeluaran saja + per rekening");

console.log("kataKunci.test.mjs: semua tes lolos");
