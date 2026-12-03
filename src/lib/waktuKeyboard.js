// Logika keyboard murni untuk pemilih jam (dipakai ClayTimeInput).
// Dipisah supaya bisa diuji node tanpa browser.

// Nilai berikutnya dalam satu kolom (jam 00-23 atau menit 00-59),
// membungkus di ujung (23 + 1 -> 00, 00 - 1 -> 23).
export function nilaiBerikut(daftar, aktif, delta) {
  if (!Array.isArray(daftar) || !daftar.length) return aktif
  let i = daftar.indexOf(aktif)
  if (i < 0) i = delta > 0 ? -1 : 0
  const n = daftar.length
  return daftar[((i + delta) % n + n) % n]
}
