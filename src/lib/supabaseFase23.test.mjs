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
