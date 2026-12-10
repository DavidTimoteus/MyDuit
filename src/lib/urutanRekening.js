// Urutan kartu rekening pilihan user. Disimpan lokal per-UID (preferensi
// tampilan perangkat ini); rekening baru yang belum ada di daftar urutan
// tampil sesudahnya mengikuti urutan data, yang sudah dihapus diabaikan.
export const EVENT_URUTAN_REKENING = 'myduit:urutan-rekening-berubah'

export function kunciUrutanRekening(uid) {
  return `myduit:urutan-rekening:${String(uid || '').trim()}`
}

export function bacaUrutanRekening(uid, storage = globalThis.localStorage) {
  if (!uid || !storage) return []
  try {
    const ids = JSON.parse(storage.getItem(kunciUrutanRekening(uid)) || '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && id) : []
  } catch { return [] }
}

export function simpanUrutanRekening(uid, ids, storage = globalThis.localStorage) {
  const bersih = [...new Set((ids || []).filter((id) => typeof id === 'string' && id))]
  try { storage?.setItem(kunciUrutanRekening(uid), JSON.stringify(bersih)) } catch { /* abaikan */ }
  try { globalThis.dispatchEvent?.(new CustomEvent(EVENT_URUTAN_REKENING)) } catch { /* abaikan */ }
  return bersih
}

export function urutkanAkun(akunList, urutanIds) {
  const posisi = new Map((urutanIds || []).map((id, i) => [id, i]))
  return [...(akunList || [])].sort((a, b) => {
    const pa = posisi.has(a.id) ? posisi.get(a.id) : Number.MAX_SAFE_INTEGER
    const pb = posisi.has(b.id) ? posisi.get(b.id) : Number.MAX_SAFE_INTEGER
    return pa - pb
  })
}

// Pindah satu id ke posisi target (drag web / seret sentuh / tombol naik-turun).
export function pindahUrutan(ids, idPindah, idTarget) {
  const daftar = [...(ids || [])]
  const dari = daftar.indexOf(idPindah)
  const ke = daftar.indexOf(idTarget)
  if (dari < 0 || ke < 0 || dari === ke) return daftar
  daftar.splice(dari, 1)
  daftar.splice(ke, 0, idPindah)
  return daftar
}

export function geserUrutan(ids, id, arah) {
  const daftar = [...(ids || [])]
  const i = daftar.indexOf(id)
  const j = i + (arah < 0 ? -1 : 1)
  if (i < 0 || j < 0 || j >= daftar.length) return daftar
  ;[daftar[i], daftar[j]] = [daftar[j], daftar[i]]
  return daftar
}
