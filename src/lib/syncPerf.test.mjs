// Regresi performa sync: gerbang migrasi di-cache per sesi dan pull
// 7 tabel berjalan per batch 3 (anti-burst: puncak 7 -> 3 RTT bersamaan,
// bukan 7 RTT berurutan maupun 7x30ms sekuensial).
import assert from 'node:assert/strict'
import { buatAdaptorSupabase, _resetGerbangMigrasiUntukUji } from './supabaseAdapter.js'

const penanda = { versi: 46 }
for (const k of ['guard_multi_tabel','status_utang_turunan','update_langsung_tertutup','rebuild_tanpa_bump_palsu','kunci_basis_mata_uang','grant_berbahaya_tertutup','fungsi_internal_tertutup','delete_langsung_tertutup','guard_kategori_terpakai','guard_baris_aktif','guard_transaksi_aktif','guard_pembayaran_aktif','guard_utang_tertaut','guard_total_utang','guard_op_racun','guard_hapus_khusus','guard_tautkan_impor','guard_op_racun_umum','guard_op_tidak_diizinkan','impor_ulang_rekening','impor_ulang_pindah','jam_bayar_cicilan','guard_saldo_tidak_minus','investasi_0043','investasi_0044','jam_pindah_0045','rincian_0046']) penanda[k] = true

_resetGerbangMigrasiUntukUji()
let fetchGerbang = 0
const buat = () => buatAdaptorSupabase({
  url: 'https://sync-perf.supabase.co', anonKey: 'anon', token: 'tok',
  fetchFn: async () => { fetchGerbang++; return { ok: true, text: async () => JSON.stringify(penanda) } },
})
await buat().pastikanMigrasiLengkap()
await buat().pastikanMigrasiLengkap()
await buat().pastikanMigrasiLengkap()
assert.equal(fetchGerbang, 1, 'gerbang hanya 1 RTT per sesi, adaptor baru ikut cache')

// Kegagalan gerbang tidak di-cache.
_resetGerbangMigrasiUntukUji()
let fetchGagal = 0
const adaptorGagal = buatAdaptorSupabase({
  url: 'https://sync-perf.supabase.co', anonKey: 'anon', token: 'tok',
  fetchFn: async () => { fetchGagal++; return { ok: true, text: async () => JSON.stringify({ versi: 1 }) } },
})
await assert.rejects(() => adaptorGagal.pastikanMigrasiLengkap(), /MIGRASI_BELUM_LENGKAP/)
await assert.rejects(() => adaptorGagal.pastikanMigrasiLengkap(), /MIGRASI_BELUM_LENGKAP/)
assert.equal(fetchGagal, 2, 'gerbang gagal dicek ulang, tidak di-cache')

// Pull paralel: IndexedDB palsu minimal (kursor kosong, outbox kosong).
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
assert.equal(await tarikSemua(adaptor, 'uid-perf'), 0)
const durasi = Date.now() - t0
assert.ok(maksAktif <= 3, `pull batch maks 3 (maks aktif ${maksAktif})`)
assert.ok(maksAktif >= 2, `pull tetap paralel dalam batch (maks aktif ${maksAktif})`)
// Bukti batch deterministik = maksAktif 2..3 di atas; durasi dinding rapuh
// di mesin lambat/CI bersama (timer 30ms bisa molor), jadi tidak diasertakan.
console.log(`syncPerf OK: gerbang 1 RTT/sesi, pull batch-3 maks ${maksAktif}, ${durasi}ms`)
