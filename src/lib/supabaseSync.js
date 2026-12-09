// Mesin sync Supabase di belakang flag: push outbox lalu pull delta ke
// IndexedDB lokal. Konflik tidak ditimpa; disimpan persisten oleh outbox.
import { daftarKonflik, sinkronOutbox } from './outbox.js'

const DB_NAMA = 'myduit-lokal'
const TABEL = ['akun', 'kategori', 'utang', 'transaksi', 'pembayaran_utang', 'budget']

function bukaDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAMA, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('baris')) db.createObjectStore('baris', { keyPath: 'kunci' })
      if (!db.objectStoreNames.contains('kursor')) db.createObjectStore('kursor', { keyPath: 'tabel' })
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
export async function simpanBarisLokal(tabel, baris) {
  if (!baris?.length) return
  await transaksi(['baris', 'kursor'], 'readwrite', (tx) => {
    const store = tx.objectStore('baris')
    for (const r of baris) store.put({ kunci: `${tabel}:${r.id}`, tabel, ...r })
    const terakhir = baris[baris.length - 1]
    tx.objectStore('kursor').put({ tabel, sejak: terakhir.updated_at, idTerakhir: terakhir.id })
  })
}
export async function daftarBarisLokal(tabel) {
  const db = await bukaDb()
  const semua = await new Promise((resolve, reject) => {
    const req = db.transaction('baris').objectStore('baris').getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return semua.filter((r) => r.tabel === tabel && !r.deleted_at)
}
async function bacaKursor(tabel) {
  const db = await bukaDb()
  return new Promise((resolve, reject) => {
    const req = db.transaction('kursor').objectStore('kursor').get(tabel)
    req.onsuccess = () => resolve(req.result || null)
    req.onerror = () => reject(req.error)
  })
}
export function buatPengirim(adaptor) {
  return async (op) => {
    if (op.tipe === 'transaksi') return adaptor.terapkanOp(op)
    if (op.tipe === 'umum') return adaptor.terapkanOpUmum(op)
    if (op.tipe === 'bayar_utang') return adaptor.bayarUtang(op.data)
    if (op.tipe === 'pindah_saldo') return adaptor.pindahSaldo({ opId: op.opId, deviceId: op.deviceId, ...op.data })
    return { status: 'tidak_valid' }
  }
}
export async function tarikSemua(adaptor) {
  let total = 0
  for (const tabel of TABEL) {
    const kursor = await bacaKursor(tabel)
    const hasil = await adaptor.tarikPerubahan({
      tabel, sejak: kursor?.sejak || null, idTerakhir: kursor?.idTerakhir || null, batas: 1000,
    })
    const baris = hasil?.baris || []
    await simpanBarisLokal(tabel, baris)
    total += baris.length
  }
  return total
}
export async function sinkronSupabase(adaptor) {
  const push = await sinkronOutbox(buatPengirim(adaptor))
  const ditarik = push.gagal ? 0 : await tarikSemua(adaptor)
  return { ...push, ditarik, konflikTersimpan: await daftarKonflik() }
}
