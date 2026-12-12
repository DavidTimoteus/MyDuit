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
// OWASP minimisasi data sensitif: sesi yang disimpan lokal hanya field yang
// dipakai UI. Token provider Google/identitas mentah dari respons auth tidak
// boleh ikut tersimpan di localStorage.
const sesiPenuh = normalisasiSesi({
  access_token: 'a', refresh_token: 'r', token_type: 'bearer', expires_in: 60,
  provider_token: 'google-access', provider_refresh_token: 'google-refresh',
  user: {
    id: 'uid-1', email: 'boss@example.com', phone: '+62000',
    app_metadata: { provider: 'google' },
    user_metadata: { full_name: 'Boss', avatar_url: 'https://x/foto', rahasia: 'x' },
    identities: [{ identity_data: { sub: 'google-sub' } }],
  },
}, 1000)
assert.deepEqual(sesiPenuh, {
  access_token: 'a', refresh_token: 'r', token_type: 'bearer', expires_at: 61000,
  user: {
    id: 'uid-1', email: 'boss@example.com',
    user_metadata: { full_name: 'Boss', avatar_url: 'https://x/foto' },
  },
})
assert.match(urlLoginGoogle('https://x.supabase.co', 'https://app', 'challenge'), /code_challenge=challenge/)
assert.match(urlLoginGoogle('https://x.supabase.co', 'https://app', 'challenge'), /code_challenge_method=S256/)
assert.throws(() => konfigurasiSupabase({ VITE_BACKEND: 'Supabase' }), /VITE_BACKEND/)
// OWASP transport: token sesi tidak boleh dikirim lewat http cleartext
// atau URL ber-kredensial; localhost dev tetap boleh.
const cfgSb = (url) => ({ VITE_BACKEND: 'supabase', VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: 'anon' })
assert.equal(konfigurasiSupabase(cfgSb('https://x.supabase.co/')).url, 'https://x.supabase.co')
assert.equal(konfigurasiSupabase(cfgSb('http://localhost:54321')).url, 'http://localhost:54321')
assert.equal(konfigurasiSupabase(cfgSb('http://127.0.0.1:54321')).url, 'http://127.0.0.1:54321')
for (const buruk of ['http://x.supabase.co', 'https://user:pass@x.supabase.co', 'bukan-url', 'https://x.supabase.co/rest/v1', 'https://x.supabase.co/?a=1']) {
  assert.throws(() => konfigurasiSupabase(cfgSb(buruk)), /VITE_SUPABASE_URL/, buruk)
  assert.throws(() => buatAdaptorSupabase({ url: buruk, anonKey: 'anon', token: 't' }), /URL Supabase/, buruk)
  assert.throws(() => urlLoginGoogle(buruk, 'https://app', 'c'), /URL Supabase/, buruk)
}
assert.deepEqual(
  laporanImpor({
    akun: [{ id: 'a' }],
    transaksi: [{ jumlah: 0, akunId: 'a' }, { jumlah: 5, akunId: null }, { jumlah: 5, akunId: 'hilang' }],
    pembayaranUtang: [{ utangId: 'hilang', transaksiId: null, akunId: null, jumlah: 0 }],
  }),
  {
    transaksiNominalNol: 1, transaksiTanpaAkun: 1, pindahTidakLengkap: 0,
    transaksiAkunMenggantung: 1, pembayaranTanpaUtang: 1,
    pembayaranTanpaTransaksi: 1, pembayaranAkunMenggantung: 1,
    pembayaranNominalTidakValid: 1,
  investasiMenggantung: 0, pembayaranPasanganTidakCocok: 0,
  },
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
assert.equal(barisKeTransaksi({ id, jenis: 'pindah', kategori_id: id }).jenis, 'pindah saldo', 'jenis DB pindah dinormalisasi ke UI')
assert.equal(barisKeTransaksi({ id, jenis: 'pindah', kategori_id: id }).kategoriId, null, 'pindah saldo tanpa kategori')
assert.equal(opTransaksi('simpan', { id, jenis: 'pindah saldo', jumlah: 10, tanggal: '2026-12-09' }).data.jenis, 'pindah')
assert.deepEqual(barisKeBudget({ id, kategori_id: id, bulan: '2026-12', batas: 5 }),
  { id, kategoriId: id, limitNominal: 5, bulan: 11, tahun: 2026, version: undefined })
assert.equal(opBudget('simpan', { id, kategoriId: id, bulan: 0, tahun: 2026, limitNominal: 5 }).data.bulan, '2026-01')
assert.equal(opTransaksi('simpan', { id, jenis: 'pengeluaran', jumlah: 10, tanggal: '2026-12-09' }).tipe, 'transaksi')
assert.throws(() => opTransaksi('simpan', { id: 'bukan-uuid' }), /UUID/)
import { barisKePembayaran, barisKeUtang, normalisasiAksi, opUtang } from './supabaseDb.js'
assert.equal(normalisasiAksi('simpan', null), 'insert')
assert.equal(normalisasiAksi('simpan', 3), 'update')
assert.equal(normalisasiAksi('hapus', 3), 'delete')
assert.equal(opUtang('simpan', { id, namaPihak: 'X', total: 10 }).aksi, 'insert')
assert.equal(opTransaksi('hapus', { id, version: 2, jenis: 'pengeluaran', jumlah: 10, tanggal: '2026-12-09' }).data.deleted, true)
assert.equal(barisKeUtang({ id, nama_pihak: 'X', sisa_cache: 7 }).sisa, 7)
assert.deepEqual(
  barisKePembayaran({ id, utang_id: id, jumlah: 8, kredit: 10, potongan: 2, tanggal: '2026-12-09' }),
  { id, utangId: id, transaksiId: undefined, akunId: undefined, jumlah: 8, kredit: 10, potongan: 2, tanggal: '2026-12-09', jam: '00:00', version: undefined },
)
// Adapter harus mengirim aksi op umum sebagai p_operasi (bukan undefined).
import { buatAdaptorSupabase } from './supabaseAdapter.js'
let badanRpc = null
const adaptorUji = buatAdaptorSupabase({
  url: 'https://x.supabase.co', anonKey: 'anon', token: 't',
  fetchFn: async (_url, opsi) => { badanRpc = JSON.parse(opsi.body); return { ok: true, text: async () => '{"status":"ok"}' } },
})
await adaptorUji.terapkanOpUmum(opUtang('simpan', { id, namaPihak: 'X', total: 10 }))
assert.equal(badanRpc.p_operasi, 'insert')
