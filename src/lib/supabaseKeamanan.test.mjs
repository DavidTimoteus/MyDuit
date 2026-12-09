import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { namaDbOutbox } from './outbox.js'
import { namaDbLokal, saringBarisTertunda } from './supabaseSync.js'
import { buatAdaptorSupabase } from './supabaseAdapter.js'
import * as auth from './supabaseAuth.js'

// V-04: IndexedDB per-UID, bukan nama global yang bocor antar akun.
assert.equal(namaDbOutbox('uid-a'), 'myduit-outbox-uid-a')
assert.equal(namaDbLokal('uid-a'), 'myduit-lokal-uid-a')
assert.notEqual(namaDbOutbox('uid-a'), namaDbOutbox('uid-b'))
assert.notEqual(namaDbLokal('uid-a'), namaDbLokal('uid-b'))
assert.throws(() => namaDbOutbox(''), /uid/i)
assert.throws(() => namaDbOutbox(null), /uid/i)
assert.throws(() => namaDbLokal(undefined), /uid/i)
assert.throws(() => namaDbLokal('  '), /uid/i)

// UID sesi: dari user.id, atau klaim sub JWT bila user tidak ikut tersimpan.
assert.equal(auth.uidDariSesi({ user: { id: 'uid-a' } }), 'uid-a')
const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'uid-b' })).toString('base64url')}.y`
assert.equal(auth.uidDariSesi({ access_token: jwt }), 'uid-b')
assert.equal(auth.uidDariSesi(null), null)
assert.equal(auth.uidDariSesi({ access_token: 'bukan-jwt' }), null)

// V-03: implicit-flow hash sudah dihapus, PKCE satu-satunya jalur callback.
assert.equal(auth.sesiDariHash, undefined)
const shell = readFileSync(new URL('../components/Shell.jsx', import.meta.url), 'utf8')
assert.doesNotMatch(shell, /sesiDariHash/)

// V-05: operasi tanpa token ditolak di klien, tidak terkirim sebagai anon.
let fetchDipanggil = false
const adaptorTanpaToken = buatAdaptorSupabase({
  url: 'https://x.supabase.co', anonKey: 'anon', token: '',
  fetchFn: async () => { fetchDipanggil = true; return { ok: true, text: async () => '[]' } },
})
await assert.rejects(() => adaptorTanpaToken.daftarTransaksi(), /PERLU_LOGIN/)
await assert.rejects(() => adaptorTanpaToken.terapkanOp({ opId: 'o', id: 'i', data: {} }), /PERLU_LOGIN/)
assert.equal(fetchDipanggil, false)

// V-10: pull tidak menimpa baris yang masih punya op lokal tertunda, dan
// kursor tidak melompati baris yang dilewati.
const baris = [
  { id: '1', updated_at: '2026-12-09T01:00:00Z' },
  { id: '2', updated_at: '2026-12-09T02:00:00Z' },
  { id: '3', updated_at: '2026-12-09T03:00:00Z' },
]
const hasil = saringBarisTertunda('transaksi', baris, new Set(['transaksi:2']))
assert.deepEqual(hasil.simpan.map((r) => r.id), ['1', '3'])
assert.equal(hasil.kursorBaris.id, '1')
const semuaTertunda = saringBarisTertunda('transaksi', baris, new Set(['transaksi:1']))
assert.equal(semuaTertunda.kursorBaris, null)
const bebas = saringBarisTertunda('transaksi', baris, new Set())
assert.deepEqual(bebas.simpan.map((r) => r.id), ['1', '2', '3'])
assert.equal(bebas.kursorBaris.id, '3')

console.log('supabaseKeamanan.test: OK')
