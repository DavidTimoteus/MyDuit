// Mode Supabase: baris lokal berubah (mutasi optimistis / pull) harus
// mengumumkan event supaya pembaca lokal memuat ulang tanpa reload halaman,
// dan semua pembaca memakai UID eksplisit (isolasi per-UID, audit V-04).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { EVENT_DATA_LOKAL, umumkanDataLokalBerubah } from './supabaseSync.js'

assert.equal(EVENT_DATA_LOKAL, 'myduit:data-lokal-berubah')
const terkirim = []
globalThis.window = { dispatchEvent: (e) => { terkirim.push(e.type); return true } }
umumkanDataLokalBerubah()
assert.deepEqual(terkirim, ['myduit:data-lokal-berubah'])
delete globalThis.window
umumkanDataLokalBerubah() // tanpa window (node/SSR): tidak boleh melempar

const baca = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
const PEMBACA = [
  './useAkunKategori.js',
  '../features/budget/useBudgetBulan.js',
  '../features/budget/useMutasiLog.js',
  '../features/utang/useUtangList.js',
  '../features/transaksi/useTransaksi.js',
]
for (const p of PEMBACA) {
  const isi = baca(p)
  assert.ok(
    isi.includes("addEventListener('myduit:data-lokal-berubah'"),
    `${p} harus memuat ulang saat data lokal berubah`,
  )
  assert.ok(
    !/daftarBarisLokal\('[a-z_]+'\)/.test(isi),
    `${p} tidak boleh membaca baris lokal tanpa UID eksplisit`,
  )
}

// Provider tidak boleh menginisialisasi Firebase di mode Supabase/demo.
const provider = baca('./AkunKategoriProvider.jsx')
assert.ok(provider.includes('konfigurasiSupabase'), 'provider harus menjaga getFirebase di mode Supabase')
const mandiri = baca('./useAkunKategori.js')
assert.ok(
  mandiri.indexOf('konfigurasiSupabase') < mandiri.indexOf('getFirebase()'),
  'cek mode Supabase harus sebelum getFirebase()',
)

// Mode demo: simpanUtang/bayarUtang mengubah MOCK_AKUN lalu mengumumkan
// myduit:utang-changed; langganan demo harus meneruskannya sebagai salinan
// array baru, kalau tidak saldo di UI Rekening basi (bug uji piutang live:
// transaksi beri-piutang tercatat tapi saldo BCA tampil tidak berkurang).
const langganan = baca('./useAkunKategori.js')
assert.ok(
  langganan.includes("'myduit:utang-changed'") && langganan.includes('addEventListener'),
  'langganan demo harus memuat ulang akun/kategori saat utang berubah',
)
// Saldo demo juga bergerak lewat simpanTransaksi (impor CSV/catat cepat).
assert.ok(
  langganan.includes("'myduit:transaksi-added'"),
  'langganan demo harus memuat ulang akun saat transaksi ditambah',
)
assert.ok(
  langganan.includes('onAkun([...MOCK_AKUN])'),
  'langganan demo harus mengirim salinan MOCK_AKUN baru agar React render ulang',
)

console.log('dataLokalBerubah: lulus')
