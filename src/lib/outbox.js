// Outbox offline per baris di IndexedDB (Fase 2 migrasi Supabase).
// Antrean operasi idempoten: opId UUID stabil, dikirim berurutan,
// konflik dicatat untuk diputuskan pengguna, tidak ditimpa diam-diam.
const DB_NAMA = 'myduit-outbox'
const STORE = 'ops'

function bukaDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAMA, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'opId' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function transaksi(mode, fn) {
  const db = await bukaDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const hasil = fn(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(hasil?.result)
    tx.onerror = () => reject(tx.error)
  })
}
export async function antreOp(op) {
  const lengkap = { opId: crypto.randomUUID(), dibuat: Date.now(), ...op }
  await transaksi('readwrite', (s) => s.put(lengkap))
  return lengkap
}
export async function daftarOp() {
  const db = await bukaDb()
  const semua = await new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return semua.sort((a, b) => a.dibuat - b.dibuat)
}
export async function hapusOp(opId) {
  await transaksi('readwrite', (s) => s.delete(opId))
}
// Minta storage persisten agar antrean tidak di-evict browser.
export async function mintaStoragePersisten() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist()
  } catch { /* abaikan */ }
  return false
}
// Kirim antrean berurutan lewat pengirim(op) -> {status:'ok'|'duplikat'|'konflik'}.
// Gagal jaringan: berhenti, sisa antrean tetap ada untuk kirim ulang.
export async function sinkronOutbox(pengirim) {
  const ops = await daftarOp()
  const konflik = []
  let terkirim = 0
  for (const op of ops) {
    const hasil = await pengirim(op)
    if (hasil.status === 'konflik') konflik.push(op)
    await hapusOp(op.opId)
    terkirim++
  }
  return { terkirim, konflik }
}
