import assert from 'node:assert/strict'
import { hapusSemuaDataSupabase } from './hapusSupabase.js'

let lulus = 0
const cek = async (nama, fn) => { await fn(); lulus++; console.log('OK  ', nama) }

await cek('konfirmasi salah ditolak sebelum server dipanggil', async () => {
  let dipanggil = 0
  await assert.rejects(
    hapusSemuaDataSupabase('uid-1', 'hapus', { adaptor: { hapusSemuaData: async () => { dipanggil++ } } }),
    /HAPUS SEMUA/,
  )
  assert.equal(dipanggil, 0)
})

await cek('uid kosong ditolak', async () => {
  await assert.rejects(hapusSemuaDataSupabase('', 'HAPUS SEMUA', { adaptor: {} }), /uid/i)
})

await cek('sukses: server dulu, lalu lokal+outbox per-UID dibersihkan', async () => {
  const urutan = []
  const hasil = await hapusSemuaDataSupabase('uid-1', ' hapus semua ', {
    adaptor: { pastikanMigrasiLengkap: async () => urutan.push('gerbang'), hapusSemuaData: async (k) => { urutan.push(`server:${k}`); return { status: 'ok', total: 7, per_tabel: { transaksi: 3 } } } },
    hapusDbLokal: async (uid) => { urutan.push(`lokal:${uid}`); return true },
    hapusDbOutbox: async (uid) => { urutan.push(`outbox:${uid}`); return true },
    umumkan: () => urutan.push('event'),
  })
  assert.deepEqual(urutan, ['gerbang', 'server:HAPUS SEMUA', 'lokal:uid-1', 'outbox:uid-1', 'event'])
  assert.equal(hasil.deleted, 7)
})

await cek('server gagal: lokal tidak disentuh', async () => {
  let lokal = 0
  await assert.rejects(
    hapusSemuaDataSupabase('uid-1', 'HAPUS SEMUA', {
      adaptor: { pastikanMigrasiLengkap: async () => {}, hapusSemuaData: async () => { throw new Error('Supabase 500') } },
      hapusDbLokal: async () => { lokal++ },
      hapusDbOutbox: async () => { lokal++ },
    }),
    /500/,
  )
  assert.equal(lokal, 0)
})

await cek('gerbang migrasi wajib: tanpa/gagal gerbang, server+lokal tidak disentuh', async () => {
  let disentuh = 0
  for (const adaptor of [
    { hapusSemuaData: async () => { disentuh++ } },
    { pastikanMigrasiLengkap: async () => { throw new Error('MIGRASI_BELUM_LENGKAP: uji') }, hapusSemuaData: async () => { disentuh++ } },
  ]) {
    await assert.rejects(
      hapusSemuaDataSupabase('uid-1', 'HAPUS SEMUA', { adaptor, hapusDbLokal: async () => { disentuh++ }, hapusDbOutbox: async () => { disentuh++ } }),
      /pastikanMigrasiLengkap|MIGRASI_BELUM_LENGKAP/,
    )
  }
  assert.equal(disentuh, 0)
})

console.log(`\n${lulus} lulus, 0 gagal`)
