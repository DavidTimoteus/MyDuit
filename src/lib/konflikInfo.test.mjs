import assert from 'node:assert/strict'
import { opPakaiVersiSaya, ringkasKonflik, targetVersiKonflik } from './konflikInfo.js'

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
