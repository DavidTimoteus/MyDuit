// Drill backup-restore lokal: ekspor baris Supabase -> berkas cadangan ->
// petakan kembali ke baris impor -> verifikasi hitungan. Tanpa data asli.
import assert from 'node:assert/strict'
import { buatBackupDariBarisLokal } from './backupSupabase.js'
import { petakanBackup, verifikasiImpor } from './imporSupabase.js'

const uid = '11111111-1111-1111-1111-111111111111'
const akun = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const baris = {
  akun: [{ id: akun, user_id: uid, nama: 'Dompet', tipe: 'Tunai', saldo_awal: 100000, saldo_cache: 95000, version: 2, deleted_at: null }],
  kategori: [],
  transaksi: [{ id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', user_id: uid, jenis: 'pengeluaran', jumlah: 5000, akun_id: akun, kategori_id: null, utang_id: null, pembayaran_utang_id: null, tanggal: '2026-12-09', jam: '10:00', catatan: 'Drill', ref_struk: null, version: 1, deleted_at: null }],
  budget: [], utang: [], pembayaran_utang: [], mutasi_log: [],
}
const cadangan = buatBackupDariBarisLokal(baris, { uid, exportedAt: '2026-12-10T00:00:00.000Z' })
assert.equal(cadangan.app, 'MyDuit')
assert.equal(cadangan.data.akun.length, 1)
assert.equal(cadangan.data.transaksi.length, 1)
assert.ok(!JSON.stringify(cadangan).includes('saldo_cache'), 'kolom internal tidak ikut cadangan')
const pulih = await petakanBackup(cadangan.data, uid)
assert.deepEqual(verifikasiImpor(cadangan.data, pulih), [])
assert.equal(pulih.akun[0].saldo_awal, 100000)
assert.equal(pulih.transaksi[0].jumlah, 5000)
console.log('drillCadangan: ekspor->petakan->verifikasi lulus')
