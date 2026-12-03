// Parser pintasan keyboard tambah transaksi (Ctrl+Alt+I / Ctrl+Alt+E).
// Dipakai Shell.jsx untuk membuka form Pemasukan/Pengeluaran tanpa mouse,
// lewat jalur aksi cepat yang sama dengan tombol panel kanan
// (event `myduit:aksi-cepat`), jadi tidak ada logika form yang diduplikasi.
//
// Memakai `event.code` (posisi tombol fisik), bukan `event.key`, supaya
// pintasan tetap jalan walau Caps Lock aktif atau huruf kapital.
// Ctrl+Alt dipilih agar tidak bentrok dengan Ctrl+Shift+I (DevTools browser).
export const SHORTCUT_TRANSAKSI = Object.freeze({
  pemasukan: {
    code: "KeyI",
    label: "Ctrl+Alt+I",
    aria: "Control+Alt+I",
  },
  pengeluaran: {
    code: "KeyE",
    label: "Ctrl+Alt+E",
    aria: "Control+Alt+E",
  },
});

export function aksiTransaksiDariKeyboard(event) {
  if (!event) return null;

  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.metaKey ||
    !event.ctrlKey ||
    !event.altKey ||
    event.shiftKey
  ) {
    return null;
  }

  if (event.code === SHORTCUT_TRANSAKSI.pemasukan.code) {
    return "pemasukan";
  }

  if (event.code === SHORTCUT_TRANSAKSI.pengeluaran.code) {
    return "pengeluaran";
  }

  return null;
}
