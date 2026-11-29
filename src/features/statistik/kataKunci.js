// Pencocokan kata kunci untuk kartu "Cek pengeluaran" di StatistikView.
// Definisi yang dikunci (29 Nov 2026, keputusan Boss — opsi A):
// - yang dicocokkan HANYA `catatan` (keterangan), bukan nama kategori,
//   nama rekening, atau jumlah — supaya totalnya punya arti yang jelas.
// - kata UTUH + huruf kecil: "kopi" cocok di "Kopi Kenangan", TIDAK di
//   "kopiko" (permen) dan TIDAK di "Starbucks" (nama merchant tanpa kata
//   "kopi"). Itu keterbatasan yang jujur dari pendekatan kata kunci,
//   bukan bug — lihat tesnya.
// - kata kunci boleh beberapa kata ("kopi susu"): semua kata harus ada
//   di catatan, urutan bebas; satu kata hilang -> tidak cocok.
// - hanya jenis "pengeluaran"; "pindah saldo" dan yang dihapus tidak
//   pernah dihitung.
// - sumber data = dokumen rentang aktif StatistikView (sebulan penuh),
//   BUKAN daftar transaksi yang dipaginasi — total dari daftar yang
//   baru dimuat separuh adalah total yang salah diam-diam.

// Pecah teks jadi kata-kata kecil (huruf/angka Unicode saja).
export function kataDariTeks(teks) {
  return String(teks ?? "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

// Apakah semua kata dalam kataKunci muncul sebagai kata utuh di catatan?
export function cocokKataKunci(catatan, kataKunci) {
  const kunci = kataDariTeks(kataKunci);
  if (!kunci.length) return false;
  const kataCatatan = new Set(kataDariTeks(catatan));
  return kunci.every((k) => kataCatatan.has(k));
}

// Saring dokumen transaksi untuk total kata kunci.
// akunId 'semua' (atau kosong) = semua rekening.
export function filterKataKunci(docs, kataKunci, akunId = "semua") {
  if (!kataDariTeks(kataKunci).length) return [];
  return (docs || []).filter(
    (t) =>
      t &&
      t.jenis === "pengeluaran" &&
      !t.deleted &&
      cocokKataKunci(t.catatan, kataKunci) &&
      (akunId === "semua" || !akunId || t.akunId === akunId),
  );
}
