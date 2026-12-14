import assert from 'node:assert/strict'
import {
  rencanaTransaksi, rencanaUmum, rencanaPindahSaldo, rencanaBayarUtang, jalankanRencana,
  rencanaInvestasiKoreksi, rencanaInvestasiAsetKoreksi,
} from './supabaseMutasi.js'
import { kunciOpTertunda } from './outbox.js'

const AKUN = '11111111-1111-4111-8111-111111111111'
const AKUN2 = '22222222-2222-4222-8222-222222222222'
const KAT = '33333333-3333-4333-8333-333333333333'
const TX = '44444444-4444-4444-8444-444444444444'
const UTANG = '55555555-5555-4555-8555-555555555555'
const BAYAR = '66666666-6666-4666-8666-666666666666'

// Tambah transaksi: op outbox + baris lokal + saldo akun lokal berkurang.
let r = rencanaTransaksi(null, {
  id: TX, jenis: 'pengeluaran', jumlah: 5000, akunId: AKUN, kategoriId: KAT,
  tanggal: '2026-12-09', jam: '10:00', catatan: 'Galon',
})
assert.equal(r.op.tipe, 'transaksi')
assert.equal(r.op.aksi, 'insert')
assert.equal(r.op.baseVersion, null)
assert.equal(r.baris[0].tabel, 'transaksi')
assert.equal(r.baris[0].data.saldo_cache, undefined)
assert.equal(r.baris[0].data.jumlah, 5000)
assert.equal(r.baris[0].data.version, 1)
assert.deepEqual(r.penyesuaianAkun, [{ akunId: AKUN, delta: -5000 }])

// Edit nominal + pindah akun: delta lama dibalik, delta baru diterapkan.
r = rencanaTransaksi(
  { id: TX, jenis: 'pengeluaran', jumlah: 5000, akunId: AKUN, tanggal: '2026-12-09', version: 3 },
  { id: TX, jenis: 'pemasukan', jumlah: 7000, akunId: AKUN2, tanggal: '2026-12-09', version: 3 },
)
assert.equal(r.op.aksi, 'update')
assert.equal(r.op.baseVersion, 3)
assert.equal(r.baris[0].data.version, 4)
assert.deepEqual(r.penyesuaianAkun, [
  { akunId: AKUN, delta: 5000 }, { akunId: AKUN2, delta: 7000 },
])

// Hapus: op delete, baris lokal soft-delete, saldo kembali.
r = rencanaTransaksi(
  { id: TX, jenis: 'pengeluaran', jumlah: 5000, akunId: AKUN, tanggal: '2026-12-09', version: 2 }, null,
)
assert.equal(r.op.aksi, 'delete')
assert.equal(r.op.data.deleted, true)
assert.ok(r.baris[0].data.deleted_at)
assert.deepEqual(r.penyesuaianAkun, [{ akunId: AKUN, delta: 5000 }])

// Akun baru: saldo awal ikut op insert; edit akun tidak menyentuh saldo_cache.
r = rencanaUmum('akun', null, { id: AKUN, nama: 'Dompet', tipe: 'Tunai', saldo: 100000 })
assert.equal(r.op.data.saldo_cache, 100000)
assert.equal(r.baris[0].data.saldo_cache, 100000)
r = rencanaUmum('akun',
  { id: AKUN, nama: 'Dompet', tipe: 'Tunai', saldo: 90000, version: 5 },
  { id: AKUN, nama: 'Dompet Baru', tipe: 'Tunai', saldo: 90000, version: 5 })
assert.equal(r.op.data.saldo_cache, undefined)
assert.equal(r.baris[0].data.saldo_cache, 90000)

// Utang baru: sisa lokal = total. Budget: bulan UI 0-11 -> YYYY-MM.
r = rencanaUmum('utang', null, {
  id: UTANG, namaPihak: 'Budi', arah: 'utang', tipe: 'Utang', total: 50000,
})
assert.equal(r.baris[0].data.sisa_cache, 50000)
// Status utang turunan sisa, bukan payload: utang lunas yang totalnya
// dinaikkan kembali Belum Lunas di baris lokal (server migrasi 0013 sama).
r = rencanaUmum('utang',
  { id: UTANG, namaPihak: 'Budi', arah: 'utang', tipe: 'Utang', total: 50000, sisa: 0, status: 'Lunas', version: 3 },
  { id: UTANG, namaPihak: 'Budi', arah: 'utang', tipe: 'Utang', total: 80000, status: 'Lunas', version: 3 })
assert.equal(r.baris[0].data.sisa_cache, 30000)
assert.equal(r.baris[0].data.status, 'Belum Lunas')
r = rencanaUmum('budget', null, {
  id: KAT, kategoriId: KAT, limitNominal: 300000, bulan: 11, tahun: 2026,
})
assert.equal(r.baris[0].data.bulan, '2026-12')
assert.equal(r.op.data.bulan, '2026-12')

// Pindah saldo: satu op RPC, dua penyesuaian akun, baris transaksi pindah.
r = rencanaPindahSaldo({
  id: TX, dariId: AKUN, keId: AKUN2, jumlah: 10000, tanggal: '2026-12-09', jam: '13:14', catatan: 'tes',
})
assert.equal(r.op.tipe, 'pindah_saldo')
// Regresi bug Boss 14 Des 2026: jam form 13:14 wajib ikut op ke server,
// bukan hilang jadi 00:00 sesudah sync.
assert.equal(r.op.data.jam, '13:14')
assert.equal(r.op.data.catatan, 'tes')
assert.equal(r.baris[0].data.jam, '13:14')
assert.equal(r.baris[0].data.jenis, 'pindah')
assert.deepEqual(r.penyesuaianAkun, [
  { akunId: AKUN, delta: -10000 }, { akunId: AKUN2, delta: 10000 },
])
assert.throws(() => rencanaPindahSaldo({
  id: TX, dariId: AKUN, keId: AKUN, jumlah: 1, tanggal: '2026-12-09',
}), /berbeda/)

// Bayar utang: op RPC atomik, sisa + saldo lokal ikut, potongan tercatat.
r = rencanaBayarUtang({
  pembayaranId: BAYAR, transaksiId: TX, tanggal: '2026-12-09', jumlah: 227189, kredit: 229689,
  akun: { id: AKUN }, utang: { id: UTANG, namaPihak: 'Spinjam', arah: 'utang', sisa: 229689, version: 2 },
})
assert.equal(r.op.tipe, 'bayar_utang')
assert.equal(r.op.data.baseVersion, 2)
assert.equal(r.baris.find((b) => b.tabel === 'pembayaran_utang').data.potongan, 2500)
assert.equal(r.baris.find((b) => b.tabel === 'utang').data.sisa_cache, 0)
assert.equal(r.baris.find((b) => b.tabel === 'utang').data.status, 'Lunas')
assert.deepEqual(r.penyesuaianAkun, [{ akunId: AKUN, delta: -227189 }])
// Cicilan: catatan + jam pilihan tersimpan di transaksi & pembayaran.
r = rencanaBayarUtang({
  pembayaranId: BAYAR, transaksiId: TX, tanggal: '2026-08-14', jam: '13:45', jumlah: 229689,
  akun: { id: AKUN }, utang: { id: UTANG, namaPihak: 'Spinjam', arah: 'utang', tipe: 'Cicilan', sisa: 2067201, version: 2 },
})
assert.equal(r.baris.find((b) => b.tabel === 'transaksi').data.catatan, 'Bayar cicilan Spinjam')
assert.equal(r.baris.find((b) => b.tabel === 'transaksi').data.jam, '13:45')
assert.equal(r.baris.find((b) => b.tabel === 'pembayaran_utang').data.jam, '13:45')
assert.equal(r.op.data.jam, '13:45')
assert.throws(() => rencanaBayarUtang({
  pembayaranId: BAYAR, transaksiId: TX, tanggal: '2026-12-09', jumlah: 10, kredit: 5,
  akun: { id: AKUN }, utang: { id: UTANG, arah: 'utang', sisa: 100, version: 1 },
}), /kredit/)

// Eksekusi: op diantre DULU (crash sesudahnya tetap terkirim), baru lokal.
const urutan = []
const lokal = new Map([['akun:' + AKUN, { id: AKUN, nama: 'Dompet', saldo_cache: 100000, version: 1 }]])
await jalankanRencana('uid-a', rencanaTransaksi(null, {
  id: TX, jenis: 'pengeluaran', jumlah: 5000, akunId: AKUN, tanggal: '2026-12-09',
}), {
  antre: async (uid, op) => { urutan.push('antre:' + uid); return { opId: 'op-1', ...op } },
  tulis: async (tabel, data) => { urutan.push('tulis:' + tabel); lokal.set(tabel + ':' + data.id, data) },
  daftarAkun: async () => [...lokal.values()].filter((b) => b.saldo_cache !== undefined),
})
assert.equal(urutan[0], 'antre:uid-a')
assert.equal(lokal.get('akun:' + AKUN).saldo_cache, 95000)
assert.equal(lokal.get('transaksi:' + TX).jumlah, 5000)

// refStruk anti-duplikat ikut op + baris lokal, dinormalisasi (trim, maks 40).
r = rencanaTransaksi(null, {
  id: TX, jenis: 'pengeluaran', jumlah: 5000, akunId: AKUN, tanggal: '2026-12-09',
  refStruk: '  INV-123  ',
})
assert.equal(r.op.data.ref_struk, 'INV-123')
assert.equal(r.baris[0].data.ref_struk, 'INV-123')
r = rencanaTransaksi(null, {
  id: TX, jenis: 'pengeluaran', jumlah: 5000, akunId: AKUN, tanggal: '2026-12-09',
})
assert.equal(r.op.data.ref_struk, null)
assert.equal(r.baris[0].data.ref_struk, null)

// Koreksi saldo: baris log lokal optimistis memakai id = op_id (sama dengan
// baris server migrasi 0007) supaya pull tidak mendobelkan riwayat.
{
  const ditulis = []
  await jalankanRencana('uid-a', {
    op: { tipe: 'koreksi_saldo', data: { akunId: AKUN, saldoBaru: 45000 } },
    baris: [],
    penyesuaianAkun: [],
    logKoreksi: { akun_id: AKUN, aksi: 'koreksi saldo', delta: -5000 },
  }, {
    antre: async (uid, op) => ({ opId: 'op-koreksi', ...op }),
    tulis: async (tabel, data) => ditulis.push([tabel, data]),
    daftarAkun: async () => [],
  })
  assert.equal(ditulis.length, 1)
  assert.equal(ditulis[0][0], 'mutasi_log')
  assert.equal(ditulis[0][1].id, 'op-koreksi')
  assert.equal(ditulis[0][1].delta, -5000)
}

// Mutasi mengabari Shell (myduit:op-tertunda) supaya op langsung dikirim;
// tanpa event ini op hanya naik saat mount/kembali online (11 Des 2026).
{
  const terkirim = []
  globalThis.window = { dispatchEvent: (e) => { terkirim.push(e.type); return true } }
  try {
    await jalankanRencana('uid-a', rencanaTransaksi(null, {
      id: TX, jenis: 'pengeluaran', jumlah: 5000, akunId: AKUN, tanggal: '2026-12-09',
    }), {
      antre: async (uid, op) => ({ opId: 'op-1', ...op }),
      tulis: async () => {},
      daftarAkun: async () => [],
    })
  } finally { delete globalThis.window }
  assert.deepEqual(terkirim, ['myduit:op-tertunda'])
}

// --- Koreksi investasi (0044): baris optimistis persis server ---
{
  const ASET = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const T1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const T2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  const C1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  const C2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  const C3 = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
  const BARU = '99999999-9999-4999-8999-999999999999'
  const asetList = [{
    id: ASET, nama: 'Emas', jenis: 'emas', satuan: 'gram',
    jumlah: 5, modalTotal: 500, hargaSekarang: 999, version: 2,
  }]
  const transaksiList = [
    {
      id: T1, asetId: ASET, tipe: 'beli', tanggal: '2026-12-01', jam: '10:00',
      createdAt: '2026-12-01T03:00:00.000Z', jumlahSatuan: 10, hargaPerSatuan: 100,
      nilaiTransaksi: 1000, fee: 0, akunId: AKUN, transaksiPokokId: C1, version: 1,
    },
    {
      id: T2, asetId: ASET, tipe: 'jual', tanggal: '2026-12-02', jam: '10:00',
      createdAt: '2026-12-02T03:00:00.000Z', jumlahSatuan: 5, hargaPerSatuan: 150,
      nilaiTransaksi: 750, fee: 0, modalTerlepas: 500, untungRugiTerealisasi: 250,
      akunId: AKUN, transaksiPokokId: C2, transaksiHasilId: C3, version: 1,
    },
  ]
  const tunaiList = [
    {
      id: C1, jenis: 'pengeluaran', jumlah: 1000, akunId: AKUN, kategoriId: KAT,
      tanggal: '2026-12-01', jam: '10:00', catatan: 'Emas · 10 gram',
      investasiTransaksiId: T1, investasiTipe: 'beli', investasiPeran: 'pokok', version: 1,
    },
    {
      id: C2, jenis: 'pemasukan', jumlah: 500, akunId: AKUN, kategoriId: KAT,
      tanggal: '2026-12-02', jam: '10:00', catatan: 'Emas · 5 gram (modal kembali)',
      investasiTransaksiId: T2, investasiTipe: 'jual', investasiPeran: 'pokok', version: 1,
    },
    {
      id: C3, jenis: 'pemasukan', jumlah: 250, akunId: AKUN, kategoriId: KAT,
      tanggal: '2026-12-02', jam: '10:00', catatan: 'Untung jual Emas',
      investasiTransaksiId: T2, investasiTipe: 'jual', investasiPeran: 'hasil', version: 1,
    },
  ]
  const kategori = {
    pokokMasuk: KAT, pokokKeluar: KAT, tujuan: KAT, fee: KAT,
    hasilMasuk: KAT, hasilKeluar: KAT,
  }
  const konteks = { asetList, transaksiList, tunaiList, kategori, buatId: () => BARU }

  // Edit harga beli: replay mengubah pokok jual + flip hasil.
  r = rencanaInvestasiKoreksi({
    ...konteks, targetId: T1, aksi: 'edit', perubahan: { hargaPerSatuan: 200 },
  })
  assert.equal(r.op.tipe, 'investasi_koreksi')
  assert.equal(r.op.data.baseVersion, 2)
  assert.deepEqual(r.penyesuaianAkun, [{ akunId: AKUN, delta: -1000 }])
  const barisTx = Object.fromEntries(
    r.baris.filter((b) => b.tabel === 'transaksi').map((b) => [b.data.id, b.data]))
  assert.equal(barisTx[C1].jumlah, 2000)
  assert.equal(barisTx[C1].version, 2)
  assert.equal(barisTx[C2].jumlah, 1000)
  assert.equal(barisTx[C3].jenis, 'pengeluaran')
  assert.equal(barisTx[C3].catatan, 'Rugi jual Emas')
  const barisAset = r.baris.find((b) => b.tabel === 'investasi_aset')
  assert.equal(barisAset.data.modal_total, 1000)
  assert.equal(barisAset.data.harga_sekarang, 999)
  assert.equal(barisAset.data.version, 3)
  const kunci = kunciOpTertunda([r.op])
  for (const k of [`investasi_aset:${ASET}`, `investasi_transaksi:${T1}`,
    `investasi_transaksi:${T2}`, `transaksi:${C1}`, `transaksi:${C3}`, `akun:${AKUN}`]) {
    assert.ok(kunci.has(k), `kunci tertunda ${k}`)
  }

  // Fee 0 -> 50: baris fee baru id dari klien + pointer transaksi.
  r = rencanaInvestasiKoreksi({
    ...konteks, targetId: T1, aksi: 'edit', perubahan: { fee: 50 },
  })
  assert.equal(r.op.data.txBaruIds[`${T1}:fee`], BARU)
  const feeBaru = r.baris.find((b) => b.tabel === 'transaksi' && b.data.id === BARU)
  assert.equal(feeBaru.data.jumlah, 50)
  assert.equal(feeBaru.data.version, 1)
  const txT1 = r.baris.find((b) => b.tabel === 'investasi_transaksi' && b.data.id === T1)
  assert.equal(txT1.data.transaksi_fee_id, BARU)
  assert.ok(kunciOpTertunda([r.op]).has(`transaksi:${BARU}`))

  // Hapus jual: soft-delete transaksi investasi + baris tunainya.
  r = rencanaInvestasiKoreksi({ ...konteks, targetId: T2, aksi: 'hapus' })
  const hapusInv = r.baris.find((b) => b.tabel === 'investasi_transaksi')
  assert.ok(hapusInv.data.deleted_at)
  assert.equal(hapusInv.data.version, 2)
  assert.ok(r.baris.filter((b) => b.tabel === 'transaksi')
    .every((b) => b.data.deleted_at))
  assert.deepEqual(r.penyesuaianAkun, [{ akunId: AKUN, delta: -750 }])

  // Rename aset: catatan baris tunai terkait ikut berubah.
  r = rencanaInvestasiAsetKoreksi({
    asetList, transaksiList, tunaiList, asetId: ASET, aksi: 'edit',
    perubahan: { nama: 'Emas Antam', jenis: 'emas', satuan: 'gram' },
  })
  assert.equal(r.op.tipe, 'investasi_aset_koreksi')
  const catatanBaru = r.baris.filter((b) => b.tabel === 'transaksi')
    .map((b) => b.data.catatan)
  assert.ok(catatanBaru.includes('Emas Antam · 10 gram'))
  assert.ok(catatanBaru.includes('Untung jual Emas Antam'))
  assert.ok(kunciOpTertunda([r.op]).has(`transaksi:${C1}`))

  // Hapus aset riwayat kosong: soft-delete aset saja.
  r = rencanaInvestasiAsetKoreksi({
    asetList: [{ ...asetList[0], jumlah: 0, modalTotal: 0 }],
    transaksiList: [], tunaiList: [], asetId: ASET, aksi: 'hapus',
  })
  assert.equal(r.baris.length, 1)
  assert.ok(r.baris[0].data.deleted_at)
}

console.log('supabaseMutasi.test: OK')
