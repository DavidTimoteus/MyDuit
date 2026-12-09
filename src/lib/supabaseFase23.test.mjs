import assert from 'node:assert/strict'
import { keputusanHasilOp } from './outbox.js'
import { normalisasiSesi, urlLoginGoogle } from './supabaseAuth.js'
import { konfigurasiSupabase } from './supabaseAdapter.js'
import { laporanImpor } from '../features/backup/imporSupabase.js'

assert.equal(keputusanHasilOp({ status: 'ok' }), 'hapus')
assert.equal(keputusanHasilOp({ status: 'duplikat' }), 'hapus')
assert.equal(keputusanHasilOp({ status: 'konflik' }), 'konflik')
assert.equal(keputusanHasilOp({ status: 'proses' }), 'coba-lagi')
assert.equal(keputusanHasilOp({ status: 'tidak_valid' }), 'konflik')

const sesi = normalisasiSesi({ access_token: 'a', refresh_token: 'r', expires_in: 60 }, 1000)
assert.equal(sesi.expires_at, 61000)
assert.match(urlLoginGoogle('https://x.supabase.co', 'https://app', 'challenge'), /code_challenge=challenge/)
assert.match(urlLoginGoogle('https://x.supabase.co', 'https://app', 'challenge'), /code_challenge_method=S256/)
assert.throws(() => konfigurasiSupabase({ VITE_BACKEND: 'Supabase' }), /VITE_BACKEND/)
assert.deepEqual(
  laporanImpor({ transaksi: [{ jumlah: 0, akunId: 'a' }, { jumlah: 5, akunId: null }] }),
  { transaksiNominalNol: 1, transaksiTanpaAkun: 1 },
)
console.log('supabaseFase23.test: OK')
import { buatPengirim } from './supabaseSync.js'
const kirim = buatPengirim({
  terapkanOp: async () => ({ status: 'ok' }),
  terapkanOpUmum: async () => ({ status: 'konflik' }),
  bayarUtang: async () => ({ status: 'ok' }),
  pindahSaldo: async () => ({ status: 'duplikat' }),
})
assert.equal((await kirim({ tipe: 'transaksi' })).status, 'ok')
assert.equal((await kirim({ tipe: 'umum' })).status, 'konflik')
assert.equal((await kirim({ tipe: 'bayar_utang', data: {} })).status, 'ok')
assert.equal((await kirim({ tipe: 'pindah_saldo', opId: 'x', data: {} })).status, 'duplikat')
assert.equal((await kirim({ tipe: 'aneh' })).status, 'tidak_valid')
import { barisKeBudget, barisKeTransaksi, opBudget, opTransaksi } from './supabaseDb.js'
const id = '11111111-1111-4111-8111-111111111111'
assert.equal(barisKeTransaksi({ id, akun_id: id, catatan: null }).akunId, id)
assert.deepEqual(barisKeBudget({ id, kategori_id: id, bulan: '2026-12', batas: 5 }),
  { id, kategoriId: id, limitNominal: 5, bulan: 11, tahun: 2026, version: undefined })
assert.equal(opBudget('simpan', { id, kategoriId: id, bulan: 0, tahun: 2026, limitNominal: 5 }).data.bulan, '2026-01')
assert.equal(opTransaksi('simpan', { id, jenis: 'pengeluaran', jumlah: 10, tanggal: '2026-12-09' }).tipe, 'transaksi')
assert.throws(() => opTransaksi('simpan', { id: 'bukan-uuid' }), /UUID/)
