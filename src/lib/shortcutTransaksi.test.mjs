// Pengujian parser pintasan keyboard tambah transaksi.
// Jalankan: node src/lib/shortcutTransaksi.test.mjs
import assert from "node:assert/strict";
import { aksiTransaksiDariKeyboard } from "./shortcutTransaksi.js";

function event(overrides = {}) {
  return {
    code: "",
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    ...overrides,
  };
}

assert.equal(
  aksiTransaksiDariKeyboard(
    event({
      code: "KeyI",
      ctrlKey: true,
      altKey: true,
    }),
  ),
  "pemasukan",
);

assert.equal(
  aksiTransaksiDariKeyboard(
    event({
      code: "KeyE",
      ctrlKey: true,
      altKey: true,
    }),
  ),
  "pengeluaran",
);

assert.equal(
  aksiTransaksiDariKeyboard(event({ code: "KeyI" })),
  null,
);

assert.equal(
  aksiTransaksiDariKeyboard(
    event({
      code: "KeyI",
      ctrlKey: true,
      altKey: true,
      repeat: true,
    }),
  ),
  null,
);

assert.equal(
  aksiTransaksiDariKeyboard(
    event({
      code: "KeyE",
      ctrlKey: true,
      altKey: true,
      isComposing: true,
    }),
  ),
  null,
);

assert.equal(
  aksiTransaksiDariKeyboard(
    event({
      code: "KeyI",
      ctrlKey: true,
      altKey: true,
      shiftKey: true,
    }),
  ),
  null,
);

console.log("shortcutTransaksi: semua pengujian lulus");
