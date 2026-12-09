import assert from 'node:assert/strict'
import { buatBackupDariBarisLokal } from './backupSupabase.js'
import { laporanImpor, petakanBackup, verifikasiImpor } from './imporSupabase.js'
import { normalisasiDataBackup } from './normalisasiBackup.js'

const uid = '11111111-1111-4111-8111-111111111111'
const baris = {
  akun: [
    { id: 'a1', user_id: uid, nama: 'Dompet', tipe: 'Tunai', saldo_cache: 50000, version: 3, deleted_at: null },
    { id: 'a2', user_id: uid, nama: 'Bank', tipe: 'Rekening Utama', saldo_cache: 200000, version: 1, deleted_at: null },
  ],
  kategori: [{ id: 'k1', user_id: uid, nama: 'Makanan', jenis: 'pengeluaran', version: 1, deleted_at: null }],
  utang: [{
    id: 'u1', user_id: uid, nama_pihak: 'Toko', deskripsi: '', arah: 'utang', tipe: 'Utang',
    total: 30000, sisa_cache: 20000, cicilan_per_bulan: null, tgl_jatuh_tempo: null,
    status: 'Belum Lunas', version: 2, deleted_at: null,
  }],
  transaksi: [
    {
      id: 't1', user_id: uid, jenis: 'pengeluaran', jumlah: 10000, akun_id: 'a1', dari_id: null,
      ke_id: null, kategori_id: 'k1', utang_id: 'u1', pembayaran_utang_id: 'p1',
      tanggal: '2026-12-09', jam: '10:00', catatan: 'Bayar utang Toko', version: 1, deleted_at: null,
    },
    {
      id: 't2', user_id: uid, jenis: 'pindah', jumlah: 25000, akun_id: null, dari_id: 'a1',
      ke_id: 'a2', kategori_id: null, utang_id: null, pembayaran_utang_id: null,
      tanggal: '2026-12-09', jam: '11:00', catatan: '', version: 1, deleted_at: null,
    },
  ],
  pembayaran_utang: [{
    id: 'p1', user_id: uid, utang_id: 'u1', transaksi_id: 't1', akun_id: 'a1',
    jumlah: 10000, kredit: 10000, potongan: 0, tanggal: '2026-12-09', version: 1, deleted_at: null,
  }],
  budget: [{
    id: 'b1', user_id: uid, kategori_id: 'k1', bulan: '2026-12', batas: 500000,
    version: 1, deleted_at: null,
  }],
  mutasi_log: [{
    id: 'm1', user_id: uid, akun_id: 'a1', transaksi_id: null, aksi: 'koreksi saldo',
    delta: -5000, created_at: '2026-12-09T03:00:00.000Z', version: 1, deleted_at: null,
  }],
}

const backup = buatBackupDariBarisLokal(baris, { uid, baseCurrency: 'IDR', exportedAt: '2026-12-09T08:00:00.000Z' })
assert.equal(backup.app, 'MyDuit')
assert.equal(backup.version, 1)
assert.equal(backup.data.akun[0].saldo, 50000)
assert.equal(backup.data.transaksi[1].jenis, 'pindah saldo')
assert.equal(backup.data.transaksi[1].dariId, 'a1')
assert.equal(backup.data.transaksi[1].keId, 'a2')
assert.equal(backup.data.budget[0].bulan, 11)
assert.equal(backup.data.budget[0].limitNominal, 500000)
assert.equal(backup.data.pembayaranUtang[0].kredit, 10000)
assert.equal(backup.data.mutasiLog.length, 1)
assert.equal(backup.data.mutasiLog[0].akunId, 'a1')
assert.equal(backup.data.mutasiLog[0].delta, -5000)
// Kolom internal server tidak bocor ke berkas backup.
assert.equal(JSON.stringify(backup).includes('user_id'), false)
assert.equal(JSON.stringify(backup).includes('saldo_cache'), false)
assert.equal(JSON.stringify(backup).includes('"version":3'), false)

// Round-trip: backup hasil ekspor Supabase bisa diimpor kembali tanpa
// pindah saldo berubah jadi pengeluaran dan tanpa masalah verifikasi.
const bersih = normalisasiDataBackup(backup.data)
const kembali = await petakanBackup(bersih, uid)
assert.deepEqual(verifikasiImpor(bersih, kembali), [])
const pindah = kembali.transaksi.find((t) => t.jumlah === 25000)
assert.equal(pindah.jenis, 'pindah')
assert.equal(pindah.akun_id, null)
assert.ok(pindah.dari_id && pindah.ke_id && pindah.dari_id !== pindah.ke_id)

// Impor backup Firestore lama: 'pindah saldo' tetap pindah, bukan pengeluaran.
const lama = structuredClone(bersih)
const barisLama = await petakanBackup(lama, uid)
assert.equal(barisLama.transaksi.find((t) => t.jumlah === 25000).jenis, 'pindah')

// Pindah saldo tanpa akun tujuan memblokir impor (V-11), bukan mendarat diam-diam.
const rusak = structuredClone(bersih)
delete rusak.transaksi.find((t) => t.jenis === 'pindah saldo').keId
const masalah = verifikasiImpor(rusak, await petakanBackup(rusak, uid))
assert.ok(masalah.some((m) => m.includes('pindah saldo')), masalah.join('; '))


// Round-trip lengkap: piutang + potongan cicilan + soft-delete tidak ikut ekspor.
const baris2 = structuredClone(baris)
baris2.utang[0].sisa_cache = 10000 // total 30000 - kredit p1 10000 - kredit p3 10000
baris2.utang.push({ id:'u2', user_id:uid, nama_pihak:'Budi', deskripsi:'', arah:'piutang', tipe:'Piutang', total:40000, sisa_cache:30000, cicilan_per_bulan:null, tgl_jatuh_tempo:null, status:'Belum Lunas', version:1, deleted_at:null })
baris2.transaksi.push(
  { id:'t3', user_id:uid, jenis:'pemasukan', jumlah:10000, akun_id:'a2', dari_id:null, ke_id:null, kategori_id:null, utang_id:'u2', pembayaran_utang_id:'p2', tanggal:'2026-12-09', jam:'12:00', catatan:'Terima piutang Budi', version:1, deleted_at:null },
  { id:'t4', user_id:uid, jenis:'pengeluaran', jumlah:9750, akun_id:'a1', dari_id:null, ke_id:null, kategori_id:null, utang_id:'u1', pembayaran_utang_id:'p3', tanggal:'2026-12-09', jam:'13:00', catatan:'Bayar cicilan Toko', version:1, deleted_at:null },
  { id:'t5', user_id:uid, jenis:'pengeluaran', jumlah:999, akun_id:'a1', dari_id:null, ke_id:null, kategori_id:'k1', utang_id:null, pembayaran_utang_id:null, tanggal:'2026-12-09', jam:'14:00', catatan:'sudah dihapus', version:2, deleted_at:'2026-12-09T07:00:00.000Z' },
)
baris2.pembayaran_utang.push(
  { id:'p2', user_id:uid, utang_id:'u2', transaksi_id:'t3', akun_id:'a2', jumlah:10000, kredit:10000, potongan:0, tanggal:'2026-12-09', version:1, deleted_at:null },
  { id:'p3', user_id:uid, utang_id:'u1', transaksi_id:'t4', akun_id:'a1', jumlah:9750, kredit:10000, potongan:250, tanggal:'2026-12-09', version:1, deleted_at:null },
)
const ekspor2 = buatBackupDariBarisLokal(baris2, { uid })
assert.equal(ekspor2.data.transaksi.some((t)=>t.id==='t5'), false, 'soft-delete tidak ikut ekspor')
const bersih2 = normalisasiDataBackup(structuredClone(ekspor2.data))
const kembali2 = await petakanBackup(bersih2, uid)
assert.deepEqual(verifikasiImpor(bersih2, kembali2), [])
assert.ok(Object.values(laporanImpor(bersih2)).every((n) => n === 0), JSON.stringify(laporanImpor(bersih2)))
const piutang = kembali2.utang.find((u)=>u.arah==='piutang')
assert.ok(piutang && piutang.sisa_cache === 30000)
const potongan = kembali2.pembayaran_utang.find((b)=>b.potongan===250)
assert.ok(potongan && potongan.jumlah===9750 && potongan.kredit===10000)

// Field legacy GAS ternormalisasi lalu terpetakan tanpa masalah.
const legacy = structuredClone(bersih2)
legacy.transaksi.push({ ID:'t9', Nominal:7000, Jenis:'Pengeluaran', KategoriID:'k1', AkunID:'a1', Tanggal:'2026-12-08', Keterangan:'legacy' })
const bersihLegacy = normalisasiDataBackup(legacy)
const kembaliLegacy = await petakanBackup(bersihLegacy, uid)
assert.deepEqual(verifikasiImpor(bersihLegacy, kembaliLegacy), [])
assert.ok(kembaliLegacy.transaksi.some((t)=>t.jumlah===7000 && t.jenis==='pengeluaran'))

console.log('backupSupabase.test: OK')
