// Outbox offline per baris di IndexedDB (Fase 2 migrasi Supabase).
// Konflik dipindah ke store persisten dalam transaksi IndexedDB yang sama
// dengan penghapusan dari antrean, jadi reload tidak menghilangkan konflik.
const DB_NAMA = 'myduit-outbox'
const STORE = 'ops'
const STORE_KONFLIK = 'konflik'

function bukaDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAMA, 2)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'opId' })
      if (!db.objectStoreNames.contains(STORE_KONFLIK)) db.createObjectStore(STORE_KONFLIK, { keyPath: 'opId' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function transaksi(stores, mode, fn) {
  const db = await bukaDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode)
    const hasil = fn(tx)
    tx.oncomplete = () => resolve(hasil?.result)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}
export async function antreOp(op) {
  const lengkap = { opId: crypto.randomUUID(), dibuat: Date.now(), percobaan: 0, ...op }
  await transaksi([STORE], 'readwrite', (tx) => tx.objectStore(STORE).put(lengkap))
  return lengkap
}
async function daftarStore(store) {
  const db = await bukaDb()
  const semua = await new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return semua.sort((a, b) => a.dibuat - b.dibuat)
}
export function daftarOp() { return daftarStore(STORE) }
export function daftarKonflik() { return daftarStore(STORE_KONFLIK) }
export async function hapusOp(opId) {
  await transaksi([STORE], 'readwrite', (tx) => tx.objectStore(STORE).delete(opId))
}
export async function hapusKonflik(opId) {
  await transaksi([STORE_KONFLIK], 'readwrite', (tx) => tx.objectStore(STORE_KONFLIK).delete(opId))
}
export async function mintaStoragePersisten() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist()
  } catch { /* abaikan */ }
  return false
}
export function keputusanHasilOp(hasil) {
  if (hasil?.status === 'ok' || hasil?.status === 'duplikat') return 'hapus'
  if (hasil?.status === 'proses') return 'coba-lagi'
  return 'konflik'
}
// Kirim berurutan. Gagal jaringan/status proses: op tetap di antrean dan
// sinkron berhenti agar urutan tidak rusak. Konflik persisten untuk user.
export async function sinkronOutbox(pengirim) {
  const ops = await daftarOp()
  const konflik = []
  let terkirim = 0
  for (const op of ops) {
    let hasil
    try {
      hasil = await pengirim(op)
    } catch (e) {
      return { terkirim, konflik, gagal: e, sisa: ops.length - terkirim }
    }
    const keputusan = keputusanHasilOp(hasil)
    if (keputusan === 'coba-lagi') {
      await transaksi([STORE], 'readwrite', (tx) => tx.objectStore(STORE).put({
        ...op, percobaan: (op.percobaan || 0) + 1, percobaanTerakhir: Date.now(),
      }))
      return { terkirim, konflik, cobaLagi: true, sisa: ops.length - terkirim }
    }
    if (keputusan === 'konflik') {
      const catatan = { ...op, hasil, konflikPada: Date.now() }
      await transaksi([STORE, STORE_KONFLIK], 'readwrite', (tx) => {
        tx.objectStore(STORE_KONFLIK).put(catatan)
        tx.objectStore(STORE).delete(op.opId)
      })
      konflik.push(catatan)
    } else {
      await hapusOp(op.opId)
    }
    terkirim++
  }
  return { terkirim, konflik, sisa: 0 }
}
