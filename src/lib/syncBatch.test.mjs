// Batch outbox: 250 op = 3 panggilan batch; RPC belum ada -> fallback.
import assert from 'node:assert/strict'
const dbs = new Map()
function req(fn) { const r = {}; queueMicrotask(() => { r.result = fn(); r.onsuccess() }); return r }
globalThis.indexedDB = {
  open: (nama) => req(() => {
    if (!dbs.has(nama)) dbs.set(nama, new Map())
    const stores = dbs.get(nama)
    return {
      objectStoreNames: { contains: () => true },
      transaction: () => {
        const tx = { objectStore: (n) => {
          if (!stores.has(n)) stores.set(n, new Map())
          const m = stores.get(n)
          return {
            getAll: () => req(() => [...m.values()]),
            get: (k) => req(() => m.get(k) ?? null),
            put: (v) => m.set(v.opId ?? v.kunci ?? v.tabel, structuredClone(v)),
            delete: (k) => m.delete(k),
          }
        } }
        queueMicrotask(() => tx.oncomplete?.())
        return tx
      },
      close: () => {},
    }
  }),
  deleteDatabase: (nama) => req(() => dbs.delete(nama)),
}
const { antreOp, daftarOp, sinkronOutbox } = await import('./outbox.js')

for (let i = 0; i < 250; i++) {
  await antreOp('uid-batch', { tipe: i % 2 ? 'umum' : 'transaksi', tabel: 'transaksi', id: `id-${i}`, dibuat: i, data: {} })
}
let panggilanBatch = 0; const ukuran = []
const hasil = await sinkronOutbox('uid-batch', async () => ({ status: 'ok' }), async (ops) => {
  panggilanBatch++; ukuran.push(ops.length)
  return ops.map((op) => ({ op_id: op.opId, status: 'ok' }))
})
assert.equal(panggilanBatch, 3)
assert.deepEqual(ukuran, [100, 100, 50])
assert.equal(hasil.terkirim, 250)
assert.equal((await daftarOp('uid-batch')).length, 0)

// Fallback: batch 404 -> sekuensial, semua tetap terkirim.
for (let i = 0; i < 5; i++) await antreOp('uid-fallback', { tipe: 'transaksi', id: `f-${i}`, dibuat: i, data: {} })
let sekuensial = 0
const hasil2 = await sinkronOutbox('uid-fallback', async () => { sekuensial++; return { status: 'ok' } },
  async () => { const e = new Error('not found'); e.statusHttp = 404; throw e })
assert.equal(sekuensial, 5)
assert.equal(hasil2.terkirim, 5)
console.log('syncBatch OK: 250 op 3 batch, fallback 404 sekuensial')
