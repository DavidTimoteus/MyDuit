import assert from 'node:assert/strict'
import { barisCiptaanOpKonflik, bisaCobaLagiSaldo, opPakaiVersiSaya, ringkasKonflik, targetVersiKonflik } from './konflikInfo.js'

const op = { opId: 'x', tipe: 'transaksi', aksi: 'update', id: 't1', baseVersion: 2, dibuat: 1000, konflikPada: 2000, hasil: { status: 'konflik' }, data: { jumlah: 15000, catatan: 'Kopi', tanggal: '2026-12-10' } }
const r = ringkasKonflik(op)
assert.equal(r.judul, 'Transaksi')
assert.equal(r.bisaPakaiSaya, true)
assert.ok(r.rincian.some((x) => x.nilai === 'Rp15.000'))
assert.deepEqual(targetVersiKonflik(op), { tabel: 'transaksi', id: 't1' })
const baru = opPakaiVersiSaya(op, 5)
assert.equal(baru.baseVersion, 5)
assert.equal(baru.opId, undefined)
assert.equal(baru.hasil, undefined)

const bayar = { tipe: 'bayar_utang', data: { utangId: 'u1', jumlah: 100, baseVersion: 1 }, hasil: { status: 'konflik', version_server: 3 } }
assert.equal(ringkasKonflik(bayar).versiServer, 3)
assert.equal(opPakaiVersiSaya(bayar, 3).data.baseVersion, 3)

const pindah = { tipe: 'pindah_saldo', data: { transaksiId: 't9', jumlah: 5 }, hasil: { status: 'konflik' } }
assert.equal(ringkasKonflik(pindah).bisaPakaiSaya, false)
const racun = { tipe: 'umum', tabel: 'akun', aksi: 'update', id: 'a1', data: { nama: 'Krom' }, hasil: { status: 'tidak_valid' } }
assert.equal(ringkasKonflik(racun).tidakValid, true)
assert.equal(ringkasKonflik(racun).bisaPakaiSaya, false)
assert.throws(() => opPakaiVersiSaya(op, null))
console.log('konflikInfo: semua lulus')

// Alasan server harus terbaca user, bukan penjelasan generik: guard
// hapus khusus + tidak_valid saldo + pindah saldo yang memang tidak
// bisa dikirim ulang (tombol disabled wajib beralasan).
const guardHapus = { tipe: 'hapus_pembayaran_utang', data: { transaksiId: 't2' }, hasil: { status: 'konflik', alasan: 'pembayaran_sudah_terhapus' } }
assert.match(ringkasKonflik(guardHapus).penjelasan, /sudah terhapus/)
const saldoKurang = { tipe: 'bayar_utang', data: { utangId: 'u1', jumlah: 100 }, hasil: { status: 'tidak_valid', alasan: 'saldo_tidak_mencukupi' } }
assert.match(ringkasKonflik(saldoKurang).penjelasan, /saldo/i)
assert.equal(ringkasKonflik(saldoKurang).bisaPakaiSaya, false)
assert.ok(ringkasKonflik(pindah).alasanTidakBisa)
assert.ok(ringkasKonflik(racun).alasanTidakBisa)
console.log('konflikInfo alasan: lulus')

// Beli aset BARU ditolak saldo: tombol pakai versi saya aktif untuk coba
// lagi tanpa target versi; alasan tidak_valid lain tetap buntu.
const beliBaruSaldo = { tipe: 'investasi_beli', data: { asetId: 'a-baru', investasiId: 'inv-1', txPokokId: 'tx-1', txFeeId: 'tx-2', baseVersion: null }, hasil: { status: 'tidak_valid', alasan: 'saldo_tidak_mencukupi' } }
assert.equal(bisaCobaLagiSaldo(beliBaruSaldo), true)
assert.equal(ringkasKonflik(beliBaruSaldo).bisaPakaiSaya, true)
assert.equal(ringkasKonflik(beliBaruSaldo).alasanTidakBisa, null)
assert.equal(targetVersiKonflik(beliBaruSaldo), null)
const antreUlang = opPakaiVersiSaya(beliBaruSaldo, null)
assert.equal(antreUlang.opId, undefined)
assert.equal(antreUlang.data.baseVersion, null)
assert.equal(antreUlang.data.investasiId, 'inv-1')
const beliBaruLain = { ...beliBaruSaldo, hasil: { status: 'tidak_valid', alasan: 'investasi_tidak_valid' } }
assert.equal(ringkasKonflik(beliBaruLain).bisaPakaiSaya, false)
assert.throws(() => opPakaiVersiSaya(beliBaruLain, null))
console.log('konflikInfo beli-baru saldo: lulus')

// Ghost pasca-buang: baris ciptaan op dibuang, aset lama jangan dihapus.
assert.deepEqual(barisCiptaanOpKonflik(beliBaruSaldo), [
  { tabel: 'investasi_transaksi', id: 'inv-1' },
  { tabel: 'transaksi', id: 'tx-1' },
  { tabel: 'transaksi', id: 'tx-2' },
  { tabel: 'investasi_aset', id: 'a-baru' },
])
const jualLama = { tipe: 'investasi_jual', data: { asetId: 'a-lama', investasiId: 'inv-2', txPokokId: 'tx-3', txFeeId: 'tx-4', txHasilId: 'tx-5', baseVersion: 3 } }
assert.deepEqual(barisCiptaanOpKonflik(jualLama).map((r) => r.id), ['inv-2', 'tx-3', 'tx-4', 'tx-5'])
const tukarTujuanBaru = { tipe: 'investasi_tukar', data: { asetId: 'a-lama', asetTujuanId: 'a-tujuan', investasiId: 'inv-3', txPokokTujuanId: 'tx-6', baseVersion: 2, baseVersionTujuan: null } }
assert.ok(barisCiptaanOpKonflik(tukarTujuanBaru).some((r) => r.tabel === 'investasi_aset' && r.id === 'a-tujuan'))
assert.ok(!barisCiptaanOpKonflik(tukarTujuanBaru).some((r) => r.id === 'a-lama'))
const tukarTujuanLama = { ...tukarTujuanBaru, data: { ...tukarTujuanBaru.data, baseVersionTujuan: 5 } }
assert.ok(!barisCiptaanOpKonflik(tukarTujuanLama).some((r) => r.tabel === 'investasi_aset'))
assert.deepEqual(barisCiptaanOpKonflik({ tipe: 'umum', tabel: 'kategori', aksi: 'insert', id: 'k-1' }), [{ tabel: 'kategori', id: 'k-1' }])
assert.deepEqual(barisCiptaanOpKonflik({ tipe: 'transaksi', aksi: 'insert', id: 't-1' }), [{ tabel: 'transaksi', id: 't-1' }])
assert.deepEqual(barisCiptaanOpKonflik({ tipe: 'umum', tabel: 'akun', aksi: 'update', id: 'a-1' }), [])
assert.deepEqual(barisCiptaanOpKonflik({ tipe: 'investasi_harga', data: { asetId: 'a-lama', baseVersion: 2 } }), [])
console.log('konflikInfo baris ciptaan: lulus')

// Tukar: target versi mencakup aset asal DAN tujuan; op antre ulang
// menulis kedua baseVersion segar.
assert.deepEqual(targetVersiKonflik(tukarTujuanLama), {
  tabel: 'investasi_aset', id: 'a-lama',
  tujuan: { tabel: 'investasi_aset', id: 'a-tujuan' },
})
const tukarBaru = opPakaiVersiSaya({ ...tukarTujuanLama, hasil: { status: 'konflik' } }, 9, 4)
assert.equal(tukarBaru.data.baseVersion, 9)
assert.equal(tukarBaru.data.baseVersionTujuan, 4)
assert.equal(opPakaiVersiSaya(tukarTujuanBaru, 9, null).data.baseVersionTujuan, null)
console.log('konflikInfo tukar dua versi: lulus')

// Koreksi investasi (0044): label, alasan, target dua aset, ghost tunai baru.
const koreksi = {
  tipe: 'investasi_koreksi',
  data: {
    aksi: 'edit', asetId: 'a-1', asetTujuanId: 'a-2', investasiId: 'inv-9',
    namaAset: 'Emas', jumlah: 10, tanggal: '2026-12-01',
    baseVersion: 2, baseVersionTujuan: 3, txBaruIds: { 'inv-9:fee': 'tx-baru' },
  },
  hasil: { status: 'tidak_valid', alasan: 'koreksi_merusak_riwayat' },
}
const ringkasKoreksi = ringkasKonflik(koreksi)
assert.equal(ringkasKoreksi.judul, 'KOREKSI INVESTASI')
assert.match(ringkasKoreksi.penjelasan, /tidak sah/)
assert.equal(ringkasKoreksi.bisaPakaiSaya, false) // tidak_valid: jangan kirim ulang
assert.ok(!ringkasKoreksi.rincian.some((x) => x.nilai === 'Rp10'))
assert.deepEqual(targetVersiKonflik(koreksi), {
  tabel: 'investasi_aset', id: 'a-1', tujuan: { tabel: 'investasi_aset', id: 'a-2' },
})
assert.deepEqual(barisCiptaanOpKonflik(koreksi), [{ tabel: 'transaksi', id: 'tx-baru' }])
const koreksiKonflik = { ...koreksi, hasil: { status: 'konflik', version_server: 5 } }
assert.equal(ringkasKonflik(koreksiKonflik).bisaPakaiSaya, true)
const koreksiBaru = opPakaiVersiSaya(koreksiKonflik, 5, 7)
assert.equal(koreksiBaru.data.baseVersion, 5)
assert.equal(koreksiBaru.data.baseVersionTujuan, 7)
const asetKoreksi = {
  tipe: 'investasi_aset_koreksi',
  data: { aksi: 'hapus', asetId: 'a-1', nama: 'Emas', baseVersion: 2 },
  hasil: { status: 'tidak_valid', alasan: 'aset_masih_punya_transaksi' },
}
assert.equal(ringkasKonflik(asetKoreksi).judul, 'ASET INVESTASI')
assert.match(ringkasKonflik(asetKoreksi).penjelasan, /masih punya transaksi/)
assert.deepEqual(targetVersiKonflik(asetKoreksi), { tabel: 'investasi_aset', id: 'a-1' })
console.log('konflikInfo koreksi investasi: lulus')
