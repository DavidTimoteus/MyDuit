// Helper MURNI untuk kelola kategori (tanpa Firestore — bisa diuji di node).
// Dipakai db.js (updateKategori) + FormKategoriModal (validasi instan di UI).

// Kanonik nama kategori: trim + cap 100 karakter — sama seperti potongTeks
// di db.js dan batas rules validKategori (nama string ≤ 100).
export function normalisasiNamaKategori(nama) {
  const s = String(nama ?? '').trim()
  return s.length > 100 ? s.slice(0, 100) : s
}

// Cari kategori LAIN dengan nama + jenis yang sama (case-insensitive, trim).
// `kecualiId` = kategori yang sedang diedit (boleh memakai namanya sendiri).
// Nama sama di jenis BERBEDA tetap boleh ('Lainnya' ada di keduanya);
// kategori yang sudah soft-delete tidak dihitung (boleh dipakai lagi).
export function cariDuplikatKategori(daftar, nama, jenis, kecualiId = null) {
  const target = String(nama ?? '').trim().toLowerCase()
  if (!target) return null
  const jn = String(jenis ?? '').toLowerCase()
  return (
    (daftar || []).find(
      (k) =>
        k &&
        !k.deleted &&
        k.id !== kecualiId &&
        String(k.nama ?? '').trim().toLowerCase() === target &&
        String(k.jenis ?? '').toLowerCase() === jn,
    ) ?? null
  )
}
