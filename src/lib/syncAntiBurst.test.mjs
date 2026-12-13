// Kebijakan waktu sync per pemicu + pull batch 3 + backoff + simulasi burst.
import assert from 'node:assert/strict'
import {
  KONKURENSI_PULL,
  MAKS_PERCOBAAN_SYNC,
  DEBOUNCE_MUTASI_MS,
  INTERVAL_SYNC_MS,
  JARAK_MIN_SYNC_MS,
  bagiMenjadiBatch,
  bacaSyncTerakhir,
  cobaDenganBackoff,
  hitungBackoff,
  hitungJedaSync,
  layakCobaLagi,
  perluSync,
  tulisSyncTerakhir,
} from './syncAntiBurst.js'

// (a) Jeda per pemicu: besar hanya untuk kembali online; mount nyaris
// langsung; perubahan sendiri tidak pernah ditahan. Regresi 11 Des 2026:
// buka aplikasi TIDAK BOLEH lagi menunggu 5-30 detik.
{
  // Online (bisa serentak massal): op 0-5 dtk, tanpa op 5-30 dtk.
  assert.equal(hitungJedaSync({ adaOpTertunda: true, pemicu: 'online', acak: () => 0 }), 0)
  assert.equal(hitungJedaSync({ adaOpTertunda: true, pemicu: 'online', acak: () => 0.999 }), 4995)
  assert.equal(hitungJedaSync({ adaOpTertunda: false, pemicu: 'online', acak: () => 0 }), 5000)
  assert.equal(hitungJedaSync({ adaOpTertunda: false, pemicu: 'online', acak: () => 0.999 }), 29975)
  // Mount: tanpa op jitter <=1 detik, ada op langsung 0.
  assert.equal(hitungJedaSync({ adaOpTertunda: false, pemicu: 'mount', acak: () => 0 }), 0)
  assert.ok(hitungJedaSync({ adaOpTertunda: false, pemicu: 'mount', acak: () => 0.999 }) <= 1000)
  assert.equal(hitungJedaSync({ adaOpTertunda: true, pemicu: 'mount', acak: () => 0.999 }), 0)
  // Pemicu bawaan = mount, bukan online.
  assert.ok(hitungJedaSync({ adaOpTertunda: false, acak: () => 0.999 }) <= 1000)
  // Fokus/interval/mutasi: tanpa jeda buatan sama sekali.
  for (const pemicu of ['fokus', 'interval', 'mutasi']) {
    assert.equal(hitungJedaSync({ adaOpTertunda: false, pemicu, acak: () => 0.999 }), 0, pemicu)
    assert.equal(hitungJedaSync({ adaOpTertunda: true, pemicu, acak: () => 0.999 }), 0, pemicu)
  }
  let bibit = 42
  const acakSemu = () => { bibit = (bibit * 1103515245 + 12345) % 2147483648; return bibit / 2147483648 }
  for (let i = 0; i < 100; i++) {
    assert.ok(hitungJedaSync({ adaOpTertunda: false, pemicu: 'mount', acak: acakSemu }) <= 1000)
    const jedaOnline = hitungJedaSync({ adaOpTertunda: false, pemicu: 'online', acak: acakSemu })
    assert.ok(jedaOnline >= 5000 && jedaOnline <= 30000)
  }
}

// (b) Tidak ada jendela buta antar-perangkat: mount/online/mutasi selalu
// sync walau sync perangkat ini baru sukses; hanya pemicu pasif yang
// dihormati jarak minimum pendeknya.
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
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, sekarang }), true)
  tulisSyncTerakhir(simpanan, 'u1', sekarang)
  assert.equal(bacaSyncTerakhir(simpanan, 'u1'), sekarang)
  // Skenario keluhan: sync sukses 1 menit lalu, perangkat lain berubah
  // sesudahnya, aplikasi dibuka lagi -> WAJIB sync (dulu dilewati <3 menit).
  for (const pemicu of ['mount', 'online', 'mutasi']) {
    assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, pemicu, sekarang: sekarang + 60000 }), true, pemicu)
    assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, pemicu, sekarang: sekarang + 1000 }), true, pemicu)
  }
  // Fokus: beruntun <10 detik dilewati, sesudahnya jalan.
  assert.equal(JARAK_MIN_SYNC_MS.fokus, 10000)
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, pemicu: 'fokus', sekarang: sekarang + 5000 }), false)
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, pemicu: 'fokus', sekarang: sekarang + 10000 }), true)
  // Interval 60 detik, jarak minimum 30 detik (sync fokus barusan tidak didobel).
  assert.equal(INTERVAL_SYNC_MS, 60000)
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, pemicu: 'interval', sekarang: sekarang + 20000 }), false)
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: false, pemicu: 'interval', sekarang: sekarang + 60000 }), true)
  // Op/konflik menembus jarak minimum pemicu pasif sekalipun.
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: true, adaKonflik: false, pemicu: 'interval', sekarang: sekarang + 1000 }), true)
  assert.equal(perluSync({ penyimpanan: simpanan, uid: 'u1', adaOpTertunda: false, adaKonflik: true, pemicu: 'fokus', sekarang: sekarang + 1000 }), true)
  // Debounce mutasi pendek: catat beruntun satu batch, bukan menahan kirim.
  assert.ok(DEBOUNCE_MUTASI_MS <= 1000)
  // Penyimpanan rusak/gagal baca -> fail-open: sync tetap jalan.
  const rusak = { getItem: () => { throw new Error('storage rusak') }, setItem: () => { throw new Error('storage rusak') } }
  assert.equal(perluSync({ penyimpanan: rusak, uid: 'u1', adaOpTertunda: false, adaKonflik: false, pemicu: 'fokus', sekarang }), true)
  assert.equal(perluSync({ penyimpanan: null, uid: 'u1', adaOpTertunda: false, adaKonflik: false, pemicu: 'fokus', sekarang }), true)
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
  // Bukti batch deterministik = maksAktif 2..3; durasi dinding rapuh di
  // mesin lambat (timer 30ms molor), jadi tidak diasertakan.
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

// (e) Simulasi burst deterministik 500 pengguna, RTT hangat 150ms
// (terukur VM -> Supabase Mumbai 11 Des 2026: 129-168ms keep-alive).
// Sync = gerbang 1 request lalu pull batch 3/3/1. Angka dikunci sebagai
// rentang supaya perubahan kebijakan waktu kelihatan harga burst-nya.
{
  const rng = (bibit) => { let b = bibit; return () => { b = (b * 1103515245 + 12345) % 2147483648; return b / 2147483648 } }
  const puncak = ({ jeda, ronde = [3, 3, 1], n = 500, rtt = 150, bibit = 42 }) => {
    const acak = rng(bibit); const ev = []
    for (let i = 0; i < n; i++) {
      let t = jeda(acak)
      ev.push([t, 1], [t + rtt, -1]); t += rtt
      for (const r of ronde) { ev.push([t, r], [t + rtt, -r]); t += rtt }
    }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    let kini = 0; let maks = 0
    for (const [, d] of ev) { kini += d; maks = Math.max(maks, kini) }
    return maks
  }
  const median = (opsi) => [42, 7, 1234, 999, 2026].map((b) => puncak({ ...opsi, bibit: b })).sort((a, b) => a - b)[2]
  // Sebelum anti-burst: tanpa jeda + 7 paralel = 3.500 request bersamaan.
  assert.equal(puncak({ jeda: () => 0, ronde: [7] }), 3500)
  // Kembali online massal tetap dilindungi penuh (kebijakan tidak berubah).
  const online = median({ jeda: (a) => hitungJedaSync({ adaOpTertunda: false, pemicu: 'online', acak: a }) })
  assert.ok(online < 60, `puncak online massal ${online}`)
  const onlineOp = median({ jeda: (a) => hitungJedaSync({ adaOpTertunda: true, pemicu: 'online', acak: a }) })
  assert.ok(onlineOp < 200, `puncak online ber-op ${onlineOp}`)
  // Mount tidak punya pemicu serentak (tidak ada notifikasi/jadwal yang
  // membuka aplikasi semua orang di detik sama): 500 buka tersebar alami
  // dalam semenit tetap kecil. 500 mount di detik yang PERSIS sama naik
  // ke ratusan request bersamaan — harga jujur jitter <=1 detik, ditahan
  // antrean PostgREST/pooler + backoff 429, bukan dibayar tiap pengguna
  // tiap hari dengan tunggu 5-30 detik.
  const mountAlami = median({ jeda: (a) => a() * 60000 + hitungJedaSync({ adaOpTertunda: false, pemicu: 'mount', acak: a }) })
  assert.ok(mountAlami < 45, `puncak mount alami ${mountAlami}`)
  const mountSerentak = median({ jeda: (a) => hitungJedaSync({ adaOpTertunda: false, pemicu: 'mount', acak: a }) })
  assert.ok(mountSerentak > 400 && mountSerentak < 800, `puncak mount serentak ${mountSerentak}`)
  console.log(`burst 500: online=${online} online-op=${onlineOp} mount-alami=${mountAlami} mount-serentak=${mountSerentak}`)
}

console.log('syncAntiBurst: semua tes lulus')
