import assert from 'node:assert'
import { buatKlien, buatServerSimulasi } from './outbox.mjs'

let lulus = 0
const cek = (nama, fn) => { fn(); lulus++; console.log('ok -', nama) }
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

// 1. Offline seharian: banyak mutasi antre, lalu sinkron sekali.
{
  const server = buatServerSimulasi()
  const klien = buatKlien(penyimpanan())
  for (let i = 0; i < 50; i++) {
    klien.mutasi({ opId: `op-${i}`, tabel: 'transaksi', id: `tx-${i}`, jenis: 'tambah', data: { jumlah: 1000 + i } })
  }
  assert.equal(klien.state.antrean.length, 50)
  await klien.sinkron(server)
  cek('offline 50 transaksi terkirim semua', () => {
    assert.equal(Object.keys(server.baris).length, 50)
    assert.equal(klien.state.antrean.length, 0)
  })
}

// 2. Gagal di tengah pengiriman, kirim ulang tidak dobel.
{
  const server = buatServerSimulasi()
  const klien = buatKlien(penyimpanan())
  for (let i = 0; i < 10; i++) {
    klien.mutasi({ opId: `op-${i}`, tabel: 'transaksi', id: `tx-${i}`, jenis: 'tambah', data: { jumlah: 500 } })
  }
  let hitung = 0
  const serverPutus = {
    terima: async (op) => { if (++hitung === 5) throw new Error('jaringan putus'); return server.terima(op) },
    tarik: (k) => server.tarik(k),
  }
  await assert.rejects(() => klien.sinkron(serverPutus))
  await klien.sinkron(server)
  cek('putus di tengah lalu kirim ulang tanpa dobel', () => {
    assert.equal(Object.keys(server.baris).length, 10)
    assert.equal(klien.state.antrean.length, 0)
  })
}

// 3. Dua perangkat edit transaksi sama: yang kedua konflik, bukan menimpa diam-diam.
{
  const server = buatServerSimulasi()
  const a = buatKlien(penyimpanan())
  const b = buatKlien(penyimpanan())
  a.mutasi({ opId: 'a1', tabel: 'transaksi', id: 'tx-1', jenis: 'tambah', data: { jumlah: 10000 } })
  await a.sinkron(server)
  await b.sinkron(server)
  a.mutasi({ opId: 'a2', tabel: 'transaksi', id: 'tx-1', jenis: 'ubah', data: { jumlah: 12000 }, baseVersion: 1 })
  b.mutasi({ opId: 'b2', tabel: 'transaksi', id: 'tx-1', jenis: 'ubah', data: { jumlah: 15000 }, baseVersion: 1 })
  await a.sinkron(server)
  const hasil = await b.sinkron(server)
  cek('edit bersamaan jadi konflik terdeteksi', () => {
    assert.equal(hasil.konflik, 1)
    assert.equal(server.baris['transaksi:tx-1'].jumlah, 12000)
  })
}

// 4. Hapus vs edit: konflik.
{
  const server = buatServerSimulasi()
  const a = buatKlien(penyimpanan())
  const b = buatKlien(penyimpanan())
  a.mutasi({ opId: 'a1', tabel: 'transaksi', id: 'tx-1', jenis: 'tambah', data: { jumlah: 7000 } })
  await a.sinkron(server); await b.sinkron(server)
  a.mutasi({ opId: 'a2', tabel: 'transaksi', id: 'tx-1', jenis: 'hapus', baseVersion: 1 })
  b.mutasi({ opId: 'b2', tabel: 'transaksi', id: 'tx-1', jenis: 'ubah', data: { jumlah: 8000 }, baseVersion: 1 })
  await a.sinkron(server)
  const hasil = await b.sinkron(server)
  cek('hapus vs edit jadi konflik', () => assert.equal(hasil.konflik, 1))
}

// 5. Antrean bertahan sesudah app ditutup (state dimuat ulang).
{
  const simpan = penyimpanan()
  const klien = buatKlien(simpan)
  klien.mutasi({ opId: 'op-1', tabel: 'akun', id: 'ak-1', jenis: 'tambah', data: { nama: 'Dompet' } })
  const klienBaru = buatKlien(simpan)
  cek('antrean bertahan sesudah restart', () => assert.equal(klienBaru.state.antrean.length, 1))
}

console.log(`\n${lulus}/5 skenario lulus`)
