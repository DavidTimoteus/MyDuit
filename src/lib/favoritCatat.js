// Favorit Catat Cepat: teks contoh yang sering dipakai ("kopi 15rb
// gopay") disimpan LOKAL per perangkat per pengguna di localStorage.
// Sengaja tidak masuk skema sync/outbox/server — tanpa migrasi, dan
// favorit tidak ikut pindah antar perangkat (disebut di UI/README).
// Ketuk chip hanya mengisi kolom + pratinjau; simpan tetap keputusan
// pengguna karena nominal hari ini bisa beda.

export const MAKS_FAVORIT = 12
const MAKS_TEKS = 200

export function kunciFavorit(uid) {
  return `myduit:favorit-catat:${String(uid ?? '')}`
}

// Teks bebas dari pengguna: buang tag/kontrol, rapikan spasi, batasi.
export function sanitasiFavorit(teks) {
  return String(teks ?? '')
    .replace(/<[^>]*>/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAKS_TEKS)
}

function penyimpananAman(storage) {
  if (storage) return storage
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}

export function muatFavorit(uid, storage) {
  const s = penyimpananAman(storage)
  if (!s || !uid) return []
  try {
    const mentah = JSON.parse(s.getItem(kunciFavorit(uid)) || '[]')
    if (!Array.isArray(mentah)) return []
    const bersih = []
    for (const item of mentah) {
      const teks = sanitasiFavorit(item)
      if (teks && !bersih.some((b) => b.toLowerCase() === teks.toLowerCase())) bersih.push(teks)
      if (bersih.length >= MAKS_FAVORIT) break
    }
    return bersih
  } catch {
    return []
  }
}

function tulisFavorit(uid, daftar, storage) {
  const s = penyimpananAman(storage)
  if (!s || !uid) return false
  try {
    s.setItem(kunciFavorit(uid), JSON.stringify(daftar))
    return true
  } catch {
    return false
  }
}

// Hasil: { ok, daftar, alasan? } — alasan 'kosong'|'duplikat'|'penuh'|'gagal'
export function tambahFavorit(uid, teks, storage) {
  const bersih = sanitasiFavorit(teks)
  const daftar = muatFavorit(uid, storage)
  if (!bersih) return { ok: false, daftar, alasan: 'kosong' }
  if (daftar.some((d) => d.toLowerCase() === bersih.toLowerCase())) {
    return { ok: false, daftar, alasan: 'duplikat' }
  }
  if (daftar.length >= MAKS_FAVORIT) return { ok: false, daftar, alasan: 'penuh' }
  const baru = [...daftar, bersih]
  if (!tulisFavorit(uid, baru, storage)) return { ok: false, daftar, alasan: 'gagal' }
  return { ok: true, daftar: baru }
}

export function hapusFavorit(uid, teks, storage) {
  const daftar = muatFavorit(uid, storage)
  const baru = daftar.filter((d) => d !== teks)
  if (baru.length === daftar.length) return { ok: false, daftar }
  if (!tulisFavorit(uid, baru, storage)) return { ok: false, daftar, alasan: 'gagal' }
  return { ok: true, daftar: baru }
}
