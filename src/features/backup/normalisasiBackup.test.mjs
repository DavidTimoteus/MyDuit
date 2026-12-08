// Normalisasi backup dua skema: dedupe ID kanonis + tautan pembayaran.
import assert from 'node:assert/strict'
import { normalisasiDataBackup } from './normalisasiBackup.js'

const data = {
  akun: [
    { id: 'ACC-1', nama: 'Dana', saldo: 100, deleted: false },
    { id: 'akun-123', ID: 'ACC-1', Nama: 'Dana', Saldo: 100 },
  ],
  kategori: [{ id: 'kat-1', nama: 'Pembayaran', jenis: 'pengeluaran', deleted: false }],
  transaksi: [
    { id: 'tx-1', jumlah: 50000, jenis: 'pengeluaran', tanggal: '2026-09-05', catatan: 'Bayar utang Spaylater', deleted: false },
    { id: 'tx-legacy', ID: 'tx-1', Nominal: 50000, Jenis: 'Pengeluaran', Tanggal: '2026-09-05', Keterangan: 'Bayar utang Spaylater', UtangID: '' },
  ],
  utang: [
    { id: 'UTG-1', namaPihak: 'Spaylater', tipe: 'Utang', total: 50000, sisa: 0, deleted: false },
    { id: 'utang-123', ID: 'UTG-1', NamaPihak: 'Spaylater', Total: 50000, Tipe: 'Utang' },
  ],
  pembayaranUtang: [
    { id: 'bayar-1', utangId: 'UTG-1', transaksiId: null, akunId: 'ACC-1', jumlah: 50000, tanggal: '2026-09-05', deleted: false },
    { id: 'bayar-2', utangId: 'UTG-1', transaksiId: '', akunId: 'ACC-1', jumlah: 25000, tanggal: '2026-10-05', deleted: false },
  ],
}

const bersih = normalisasiDataBackup(data)
assert.equal(bersih.akun.length, 1)
assert.equal(bersih.transaksi.length, 2) // tx-1 + transaksi buatan untuk bayar-2
assert.equal(bersih.utang.length, 1)
const tx1 = bersih.transaksi.find((t) => t.id === 'tx-1')
assert.equal(tx1.utangId, 'UTG-1')
assert.equal(tx1.pembayaranUtangId, 'bayar-1')
assert.equal(bersih.pembayaranUtang[0].transaksiId, 'tx-1')
assert.equal(bersih.pembayaranUtang[1].transaksiId, 'bayar-bayar-2')
assert.ok(!JSON.stringify(bersih).includes('"Nominal"'))
console.log('normalisasiBackup.test: OK')
