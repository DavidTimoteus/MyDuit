import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { KONFIRMASI_HAPUS, hapusAkunSupabase, hapusSemuaDataSupabase, konfirmasiHapusCocok } from './hapusSupabase.js'

let lulus = 0
const cek = async (nama, fn) => { await fn(); lulus++; console.log('OK  ', nama) }

await cek('konfirmasi salah ditolak sebelum server dipanggil', async () => {
  let dipanggil = 0
  await assert.rejects(
    hapusSemuaDataSupabase('uid-1', 'hapus', { adaptor: { hapusSemuaData: async () => { dipanggil++ } } }),
    /DELETE ALL DATA/,
  )
  assert.equal(dipanggil, 0)
})

await cek('uid kosong ditolak', async () => {
  await assert.rejects(hapusSemuaDataSupabase('', 'DELETE ALL DATA', { adaptor: {} }), /uid/i)
})

await cek('sukses: server dulu, lalu lokal+outbox per-UID dibersihkan', async () => {
  const urutan = []
  const hasil = await hapusSemuaDataSupabase('uid-1', ' delete all data ', {
    adaptor: { pastikanMigrasiLengkap: async () => urutan.push('gerbang'), hapusSemuaData: async (k) => { urutan.push(`server:${k}`); return { status: 'ok', total: 7, per_tabel: { transaksi: 3 } } } },
    hapusDbLokal: async (uid) => { urutan.push(`lokal:${uid}`); return true },
    hapusDbOutbox: async (uid) => { urutan.push(`outbox:${uid}`); return true },
    umumkan: () => urutan.push('event'),
  })
  assert.deepEqual(urutan, ['gerbang', 'server:DELETE ALL DATA', 'lokal:uid-1', 'outbox:uid-1', 'event'])
  assert.equal(hasil.deleted, 7)
})

await cek('server gagal: lokal tidak disentuh', async () => {
  let lokal = 0
  await assert.rejects(
    hapusSemuaDataSupabase('uid-1', 'DELETE ALL DATA', {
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
      hapusSemuaDataSupabase('uid-1', 'DELETE ALL DATA', { adaptor, hapusDbLokal: async () => { disentuh++ }, hapusDbOutbox: async () => { disentuh++ } }),
      /pastikanMigrasiLengkap|MIGRASI_BELUM_LENGKAP/,
    )
  }
  assert.equal(disentuh, 0)
})

await cek('hapus akun: JWT pemilik ke Edge Function, lalu lokal+sesi dibersihkan', async () => {
  const urutan = []
  const hasil = await hapusAkunSupabase('uid-1', 'DELETE ALL DATA', {
    konfigurasi: { aktif: true, url: 'https://contoh.supabase.co', anonKey: 'anon-publik' },
    sesi: { access_token: 'jwt-pemilik', user: { id: 'uid-1' } },
    adaptor: { pastikanMigrasiLengkap: async () => urutan.push('gerbang') },
    fetchFn: async (url, opsi) => {
      urutan.push(`fetch:${url}`)
      assert.equal(opsi.method, 'POST')
      assert.equal(opsi.headers.apikey, 'anon-publik')
      assert.equal(opsi.headers.Authorization, 'Bearer jwt-pemilik')
      assert.deepEqual(JSON.parse(opsi.body), { konfirmasi: 'HAPUS AKUN' })
      return { ok: true, status: 200, json: async () => ({ status: 'ok' }) }
    },
    hapusDbLokal: async (uid) => urutan.push(`lokal:${uid}`),
    hapusDbOutbox: async (uid) => urutan.push(`outbox:${uid}`),
    hapusSesi: () => urutan.push('sesi'),
    umumkan: () => urutan.push('event'),
  })
  assert.deepEqual(urutan, ['gerbang', 'fetch:https://contoh.supabase.co/functions/v1/hapus-akun', 'lokal:uid-1', 'outbox:uid-1', 'sesi', 'event'])
  assert.equal(hasil.accountDeleted, true)
})

await cek('hapus akun: uid sesi beda/function gagal, lokal+sesi tidak disentuh', async () => {
  let disentuh = 0
  const deps = {
    konfigurasi: { aktif: true, url: 'https://contoh.supabase.co', anonKey: 'anon' },
    adaptor: { pastikanMigrasiLengkap: async () => {} },
    hapusDbLokal: async () => { disentuh++ },
    hapusDbOutbox: async () => { disentuh++ },
    hapusSesi: () => { disentuh++ },
  }
  await assert.rejects(hapusAkunSupabase('uid-1', 'DELETE ALL DATA', {
    ...deps, sesi: { access_token: 'jwt', user: { id: 'uid-lain' } },
    fetchFn: async () => { disentuh++; return { ok: true, json: async () => ({ status: 'ok' }) } },
  }), /sesi/i)
  await assert.rejects(hapusAkunSupabase('uid-1', 'DELETE ALL DATA', {
    ...deps, sesi: { access_token: 'jwt', user: { id: 'uid-1' } },
    fetchFn: async () => ({ ok: false, status: 503, json: async () => ({ error: 'rahasia server' }) }),
  }), (e) => /503/.test(e.message) && !/rahasia/.test(e.message))
  assert.equal(disentuh, 0)
})

await cek('frasa baku 0040: persis cocok, trim+lipat huruf seperti lama, sisanya ditolak', async () => {
  assert.equal(KONFIRMASI_HAPUS, 'DELETE ALL DATA')
  for (const ok of ['DELETE ALL DATA', ' delete all data ', 'Delete All Data']) {
    assert.equal(konfirmasiHapusCocok(ok), true, ok)
  }
  for (const tolak of ['', 'HAPUS SEMUA', 'DELETE MY DATA', 'DELETE  ALL DATA',
    'DELETE ALL', 'DELETE ALL DATA!', null, undefined]) {
    assert.equal(konfirmasiHapusCocok(tolak), false, String(tolak))
  }
  // Frasa lama yang diketik di klien baru ditolak sebelum server dipanggil
  // (server menerimanya hanya untuk klien lama ter-cache, migrasi 0040).
  let dipanggil = 0
  await assert.rejects(
    hapusSemuaDataSupabase('uid-1', 'HAPUS SEMUA', { adaptor: { pastikanMigrasiLengkap: async () => {}, hapusSemuaData: async () => { dipanggil++ } } }),
    /DELETE ALL DATA/,
  )
  assert.equal(dipanggil, 0)
})

await cek('modal memakai konstanta bersama + teks progres dwibahasa, tanpa frasa lama', async () => {
  const modal = readFileSync(new URL('./BackupModal.jsx', import.meta.url), 'utf8')
  assert.ok(!modal.includes('HAPUS SEMUA'), 'frasa lama masih di modal')
  assert.ok(!modal.includes('DELETE ALL DATA'), 'frasa jangan diduplikasi di modal')
  assert.match(modal, /konfirmasiHapusCocok\(konfirmTeks\)/)
  assert.match(modal, /konfirm_label', \{ kata: KONFIRMASI_HAPUS \}/)
  assert.match(modal, /placeholder=\{KONFIRMASI_HAPUS\}/)
  assert.match(modal, /t\('menghapus_progres', \{ done: progress\.done, total: progress\.total \}\)/)
  assert.ok(!/Menghapus… \$\{/.test(modal), 'teks progres Indonesia mentah masih ada')
})

console.log(`\n${lulus} lulus, 0 gagal`)
