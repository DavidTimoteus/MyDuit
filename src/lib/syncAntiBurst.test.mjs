// Anti-burst sync: jitter + lewati sync segar + pull batch 3 + backoff.
// Tes RED dulu untuk perilaku baru (modul syncAntiBurst.js belum ada).
import assert from 'node:assert/strict'
import {
  KONKURENSI_PULL,
  MAKS_PERCOBAAN_SYNC,
  SYNC_SEGAR_MS,
  bagiMenjadiBatch,
  bacaSyncTerakhir,
  cobaDenganBackoff,
  hitungBackoff,
  hitungJedaSync,
  layakCobaLagi,
  perluSync,
  tulisSyncTerakhir,
} from './syncAntiBurst.js'

// (a) Jeda/jitter dalam rentang, deterministik lewat acak injeksi.
{
  // acak 0 -> batas bawah, acak ~1 -> batas atas.
  assert.equal(hitungJedaSync({ adaOpTertunda: true, acak: () => 0 }), 0)
  assert.equal(hitungJedaSync({ adaOpTertunda: true, acak: () => 0.999 }), 4995)
  assert.equal(hitungJedaSync({ adaOpTertunda: false, acak: () => 0 }), 5000)
  assert.equal(hitungJedaSync({ adaOpTertunda: false, acak: () => 0.999 }), 29975)
  // 100 sampel acak semu tetap di dalam rentang.
  let bibit = 42
  const acakSemu = () => { bibit = (bibit * 1103515245 + 12345) % 2147483648; return bibit / 2147483648 }
  for (let i = 0; i < 100; i++) {
    const jedaOp = hitungJedaSync({ adaOpTertunda: true, acak: acakSemu })
    const jedaKosong = hitungJedaSync({ adaOpTertunda: false, acak: acakSemu })
    assert.ok(jedaOp >= 0 && jedaOp <= 5000, `jeda op ${jedaOp} di luar 0-5000`)
    assert.ok(jedaKosong >= 5000 && jedaKosong <= 30000, `jeda kosong ${jedaKosong} di luar 5000-30000`)
  }
}

// (b) Lewati sync bila masih segar: sukses < 3 menit lalu + outbox kosong + tanpa konflik.
{
  const buatSimpanan = () => {
    const isi = new Map()
    return {
      getItem: (k) => (isi.has(k) ? isi.get(k) : null),
      setItem: (k, v) => isi.set(k, String(v)),
    }
  }
  const simpanan = buatSimpanan()
  const sekarang = Date.now()
  // Belum pernah sync -> perlu.
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, sekarang }), true)
  tulisSyncTerakhir(simpanan, 'u1', sekarang)
  assert.equal(bacaSyncTerakhir(simpanan, 'u1'), sekarang)
  // Baru sukses 1 menit lalu, bersih -> lewati.
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, sekarang: sekarang + 60000 }), false)
  // Ada op tertunda -> tetap sync walau segar.
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: true, adaKonflik: false, sekarang: sekarang + 60000 }), true)
  // Ada konflik tertunda -> tetap sync walau segar.
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: true, sekarang: sekarang + 60000 }), true)
  // Sukses 4 menit lalu (lewat SYNC_SEGAR_MS) -> perlu sync lagi.
  assert.equal(SYNC_SEGAR_MS, 180000)
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, sekarang: sekarang + 240000 }), true)
  // Penyimpanan rusak/gagal baca -> fail-open: sync tetap jalan.
  const rusak = { getItem: () => { throw new Error('storage rusak') }, setItem: () => { throw new Error('storage rusak') } }
  assert.equal(perluSync({ penyimpanan: rusak, uid: 'u1', adaOpTertunda: false, adaKonflik: false, sekarang }), true)
  assert.equal(perluSync({ penyimpanan: null, uid: 'u1', adaOpTertunda: false, adaKonflik: false, sekarang }), true)
  // UID lain tidak ikut-ikutan segar.
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u2', adaOpTertunda: false, adaKonflik: false, sekarang: sekarang + 60000 }), true)
}

// (c) Pull berjalan dalam batch terbatas (maks 3 tabel sekaligus).
{
  assert.deepEqual(bagiMenjadiBatch([1, 2, 3, 4, 5, 6, 7], 3), [[1, 2, 3], [4, 5, 6], [7]])
  assert.deepEqual(bagiMenjadiBatch([], 3), [])
  assert.equal(KONKURENSI_PULL, 3)
  // Tarik nyata: IndexedDB palsu minimal seperti syncPerf.test.mjs.
  const storeKosong = () => ({
    getAll: () => { const r = {}; queueMicrotask(() => { r.result = []; r.onsuccess() }); return r },
    get: () => { const r = {}; queueMicrotask(() => { r.result = null; r.onsuccess() }); return r },
    put: () => {}, delete: () => {},
  })
  globalThis.indexedDB = {
    open: () => {
      const r = {}
      queueMicrotask(() => {
        r.result = {
          objectStoreNames: { contains: () => true },
          transaction: () => {
            const tx = { objectStore: storeKosong }
            queueMicrotask(() => tx.oncomplete?.())
            return tx
          },
          close: () => {},
        }
        r.onsuccess()
      })
      return r
    },
  }
  const { tarikSemua } = await import('./supabaseSync.js')
  let aktif = 0; let maksAktif = 0
  const adaptor = {
    tarikPerubahan: async () => {
      aktif++; maksAktif = Math.max(maksAktif, aktif)
      await new Promise((res) => setTimeout(res, 30))
      aktif--
      return { baris: [] }
    },
  }
  const t0 = Date.now()
  assert.equal(await tarikSemua(adaptor, 'uid-burst'), 0)
  const durasi = Date.now() - t0
  assert.ok(maksAktif <= 3, `pull batch maks 3, terukur ${maksAktif}`)
  assert.ok(maksAktif >= 2, `pull tetap paralel dalam batch, terukur ${maksAktif}`)
  assert.ok(durasi < 150, `pull kosong ${durasi}ms (3 batch x 30ms, bukan 7x30ms berurutan)`)
}

// (d) Backoff tidak retry langsung; hormati Retry-After; berhenti sesudah maks percobaan.
{
  assert.equal(MAKS_PERCOBAAN_SYNC, 3)
  // Basis eksponensial 5s / 15s / 45s + jitter 0-1s.
  const d1 = hitungBackoff(1, null, () => 0)
  const d2 = hitungBackoff(2, null, () => 0)
  const d3 = hitungBackoff(3, null, () => 0)
  assert.equal(d1, 5000)
  assert.equal(d2, 15000)
  assert.equal(d3, 45000)
  assert.ok(hitungBackoff(1, null, () => 0.5) >= 5000 && hitungBackoff(1, null, () => 0.5) <= 6000)
  assert.ok(hitungBackoff(9, null, () => 0) <= 46000, 'backoff dijepit di 45s + jitter')
  // Retry-After 120 detik dihormati (bukan ditimpa basis 5 detik).
  const galatRetry = new Error('Supabase 429')
  galatRetry.statusHttp = 429
  galatRetry.retryAfterMs = 120000
  assert.equal(hitungBackoff(1, galatRetry, () => 0), 120000)
  // Klasifikasi layak retry: 429/5xx/jaringan ya; auth/gerbang/konflik tidak.
  const galat = (status, pesan = '') => { const e = new Error(pesan || `Supabase ${status}`); e.statusHttp = status; return e }
  assert.equal(layakCobaLagi(galat(429)), true)
  assert.equal(layakCobaLagi(galat(500)), true)
  assert.equal(layakCobaLagi(galat(503)), true)
  assert.equal(layakCobaLagi(new Error('Failed to fetch')), true)
  assert.equal(layakCobaLagi(new Error('jaringan putus')), true)
  assert.equal(layakCobaLagi(galat(401)), false)
  assert.equal(layakCobaLagi(galat(403)), false)
  assert.equal(layakCobaLagi(galat(409)), false)
  assert.equal(layakCobaLagi(new Error('MIGRASI_BELUM_LENGKAP: uji')), false)
  assert.equal(layakCobaLagi(new Error('PERLU_LOGIN: sesi tidak ada')), false)

  // Gagal 2x lalu sukses: jeda yang dicatat = backoff 5s lalu 15s, total 3 percobaan.
  const jedaTercatat = []
  let percobaan = 0
  const hasil = await cobaDenganBackoff(async () => {
    percobaan++
    if (percobaan < 3) throw galat(503)
    return 'ok'
  }, { tidur: async (ms) => { jedaTercatat.push(ms) }, acak: () => 0 })
  assert.equal(hasil, 'ok')
  assert.equal(percobaan, 3)
  assert.deepEqual(jedaTercatat, [5000, 15000])
  // Gagal terus (429): berhenti sesudah 3 percobaan, 2 jeda, galat terakhir dilempar.
  percobaan = 0
  jedaTercatat.length = 0
  await assert.rejects(
    () => cobaDenganBackoff(async () => { percobaan++; throw galat(429) }, { tidur: async (ms) => { jedaTercatat.push(ms) }, acak: () => 0 }),
    /429/,
  )
  assert.equal(percobaan, 3)
  assert.deepEqual(jedaTercatat, [5000, 15000])
  // Galat tidak-retryable: 1 percobaan saja, tanpa jeda.
  percobaan = 0
  jedaTercatat.length = 0
  await assert.rejects(
    () => cobaDenganBackoff(async () => { percobaan++; throw new Error('MIGRASI_BELUM_LENGKAP: uji') }, { tidur: async (ms) => { jedaTercatat.push(ms) }, acak: () => 0 }),
    /MIGRASI_BELUM_LENGKAP/,
  )
  assert.equal(percobaan, 1)
  assert.deepEqual(jedaTercatat, [])
}

console.log('syncAntiBurst: semua tes lulus')
