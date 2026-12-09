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
