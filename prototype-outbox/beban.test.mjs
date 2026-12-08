import assert from 'node:assert'
import { buatKlien, buatServerSimulasi } from './outbox.mjs'

const penyimpanan = () => {
  const baris = {}, ops = new Map(); let meta = { konflik: [], kursor: 0 }
  return {
    putBaris: (k, v) => { baris[k] = v },
    putOp: (op) => ops.set(op.opId, op),
    hapusOp: (id) => ops.delete(id),
    putMeta: (s) => { meta = { konflik: s.konflik, kursor: s.kursor } },
    muat: () => ({ baris: { ...baris }, antrean: [...ops.values()], ...meta }),
  }
}

// 1 pengguna, 10.000 transaksi offline (sekitar 1,5 tahun pemakaian berat)
{
  const server = buatServerSimulasi()
  const klien = buatKlien(penyimpanan())
  const t0 = performance.now()
  for (let i = 0; i < 10000; i++) {
    klien.mutasi({ opId: `op-${i}`, tabel: 'transaksi', id: `tx-${i}`, jenis: 'tambah', data: { jumlah: 1000 + i, catatan: `transaksi ${i}` } })
  }
  const tAntre = performance.now() - t0
  const t1 = performance.now()
  await klien.sinkron(server)
  const tSinkron = performance.now() - t1
  assert.equal(Object.keys(server.baris).length, 10000)
  assert.equal(klien.state.antrean.length, 0)
  console.log(`ok - 10.000 transaksi offline: antre ${tAntre.toFixed(0)}ms, sinkron ${tSinkron.toFixed(0)}ms`)
}

// 100 pengguna bersamaan, masing-masing 100 transaksi
{
  const server = buatServerSimulasi()
  const t0 = performance.now()
  await Promise.all(Array.from({ length: 100 }, async (_, u) => {
    const klien = buatKlien(penyimpanan())
    for (let i = 0; i < 100; i++) {
      klien.mutasi({ opId: `u${u}-op-${i}`, tabel: 'transaksi', id: `u${u}-tx-${i}`, jenis: 'tambah', data: { jumlah: 5000 } })
    }
    await klien.sinkron(server)
  }))
  assert.equal(Object.keys(server.baris).length, 10000)
  console.log(`ok - 100 pengguna x 100 transaksi bersamaan: ${(performance.now() - t0).toFixed(0)}ms`)
}

// Campuran tambah/ubah/hapus 5.000 operasi
{
  const server = buatServerSimulasi()
  const klien = buatKlien(penyimpanan())
  for (let i = 0; i < 2500; i++) klien.mutasi({ opId: `a-${i}`, tabel: 'transaksi', id: `tx-${i}`, jenis: 'tambah', data: { jumlah: i } })
  await klien.sinkron(server)
  for (let i = 0; i < 1250; i++) klien.mutasi({ opId: `u-${i}`, tabel: 'transaksi', id: `tx-${i}`, jenis: 'ubah', data: { jumlah: i * 2 }, baseVersion: 1 })
  for (let i = 1250; i < 2500; i++) klien.mutasi({ opId: `h-${i}`, tabel: 'transaksi', id: `tx-${i}`, jenis: 'hapus', baseVersion: 1 })
  const hasil = await klien.sinkron(server)
  assert.equal(hasil.konflik, 0)
  assert.equal(Object.values(server.baris).filter((b) => b.deleted).length, 1250)
  console.log('ok - campuran 2.500 tambah + 1.250 ubah + 1.250 hapus tanpa konflik')
}
