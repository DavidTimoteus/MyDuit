// UUIDv5 deterministik untuk impor backup: impor ulang file yang sama
// menghasilkan UUID yang sama, jadi tidak dobel (audit migrasi F-09).
const NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8' // namespace DNS standar
function hexKeBytes(hex) {
  const bersih = hex.replace(/-/g, '')
  return Uint8Array.from(bersih.match(/../g).map((h) => parseInt(h, 16)))
}
export async function uuidv5(nama) {
  const ns = hexKeBytes(NAMESPACE)
  const teks = new TextEncoder().encode(nama)
  const gabung = new Uint8Array(ns.length + teks.length)
  gabung.set(ns); gabung.set(teks, ns.length)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', gabung))
  const b = hash.slice(0, 16)
  b[6] = (b[6] & 0x0f) | 0x50
  b[8] = (b[8] & 0x3f) | 0x80
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`
}
export async function idImpor(userId, tipe, idLama) {
  return uuidv5(`myduit:${userId}:${tipe}:${idLama}`)
}
