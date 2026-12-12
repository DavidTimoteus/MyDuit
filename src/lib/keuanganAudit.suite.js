import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { cekSaldoCukup, deltaSaldo, hitungDeltaKoreksi, hitungSisaUtangBaru, kunciKategori, pindahSaldo, simpanBudget, simpanTransaksi, simpanUtang, bayarUtang } from './db.js'
import { bersihkanDokumenRestore, hidupkanTimestamp, validDocId } from '../features/backup/backup.js'
import { konversiBackupGas } from '../features/backup/importGas.js'
import { aturanAnalitik, hitungPersenPerubahan } from '../features/statistik/_aturan.js'
import { RIWAYAT_AWAL, kurangRiwayat } from '../features/transaksi/mergeRiwayat.js'
import { parseTanggalInput } from '../components/clay-ui.jsx'
import { isLocalMockAllowed } from '../features/auth/useAuth.js'
import { MOCK_AKUN, MOCK_KATEGORI, MOCK_TRANSAKSI, MOCK_UTANG } from './mockData.js'

let total = 0
let lulus = 0
const galat = []

async function cek(nama, fn) {
  total++
  try {
    await fn()
    lulus++
    console.log(`  ok    ${nama}`)
  } catch (e) {
    galat.push(`${nama}: ${e?.message ?? e}`)
    console.log(`  GAGAL ${nama}: ${e?.message ?? e}`)
  }
}

// 1. Integritas deltaSaldo & kunciKategori
await cek('deltaSaldo menahan NaN, string, Infinity, dan pindah saldo (kembali 0)', () => {
  assert.equal(deltaSaldo({ jenis: 'pemasukan', jumlah: 100000 }), 100000)
  assert.equal(deltaSaldo({ jenis: 'pengeluaran', jumlah: 50000 }), -50000)
  assert.equal(deltaSaldo({ jenis: 'pindah saldo', jumlah: 50000 }), 0)
  assert.equal(deltaSaldo({ jenis: 'pengeluaran', jumlah: 'bukan-angka' }), 0)
  assert.equal(deltaSaldo({ jenis: 'pemasukan', jumlah: Number.POSITIVE_INFINITY }), 0)
})

await cek('kunciKategori memisahkan nama "Lainnya" lintas pemasukan & pengeluaran', () => {
  const kIn = kunciKategori('Lainnya', 'pemasukan')
  const kOut = kunciKategori('Lainnya', 'pengeluaran')
  assert.notEqual(kIn, kOut)
  assert.equal(kunciKategori(' makanan ', 'Pengeluaran'), kunciKategori('Makanan', 'pengeluaran'))
})

// 2. Guard layer db.js menolak input tidak valid
await cek('db.js menolak nominal <= 0 / NaN dan pindah saldo ke rekening sama', async () => {
  await assert.rejects(() => simpanTransaksi('demo_user_001', { jumlah: 0, jenis: 'pengeluaran', akunId: 'a1' }))
  await assert.rejects(() => simpanTransaksi('demo_user_001', { jumlah: Number.NaN, jenis: 'pemasukan', akunId: 'a1' }))
  await assert.rejects(() => pindahSaldo('demo_user_001', { dariId: 'a1', keId: 'a1', jumlah: 50000 }))
  await assert.rejects(() => simpanBudget('demo_user_001', { kategoriId: 'k1', limitNominal: 0, bulan: 5, tahun: 2026 }))
  await assert.rejects(() => simpanBudget('demo_user_001', { kategoriId: 'k1', limitNominal: 10000, bulan: 12, tahun: 2026 }))
  await assert.rejects(() => simpanUtang('demo_user_001', { namaPihak: 'Bank', total: -5000 }))
  await assert.rejects(() => bayarUtang('demo_user_001', { utang: { id: 'u1', sisa: 1000 }, jumlah: 0, akun: { id: 'a1' } }))
  // F02 (audit 25 Nov 2026): overpay harus ditolak — kelebihan tidak boleh menguap.
  await assert.rejects(() => bayarUtang('demo_user_001', { utang: { id: 'u1', sisa: 1000 }, jumlah: 1500, akun: { id: 'a1' } }))
  await assert.rejects(() => bayarUtang('demo_user_001', { utang: { id: 'u1', sisa: 1000 }, jumlah: 1001, akun: { id: 'a1' } }))
})

// 2b. Logika murni R-05/R-06/R-07 (re-audit 25 Nov 2026). Jalur Firestore
// (runTransaction) tidak bisa diuji di VM ini (emulator rusak), jadi
// keputusan angkanya diuji di sini; pemakaian di jalur transaksi dikunci
// kontrak sumber dbKontrak.test.mjs.
await cek('R-05: edit total utang pakai sisa server, bukan snapshot UI basi', () => {
  assert.deepEqual(
    hitungSisaUtangBaru({ totalServer: 10000000, sisaServer: 9000000, totalBaru: 11000000 }),
    { sisaBaru: 10000000, dibayar: 1000000 },
  )
  assert.throws(
    () => hitungSisaUtangBaru({ totalServer: 10000000, sisaServer: 9000000, totalBaru: 500000 }),
    /sudah dibayar/,
  )
})

await cek('R-06: delta koreksi dihitung dari saldo server', () => {
  assert.equal(hitungDeltaKoreksi({ saldoServer: 5000000, saldoBaru: 4500000 }), -500000)
  assert.equal(hitungDeltaKoreksi({ saldoServer: 4000000, saldoBaru: 4500000 }), 500000)
  assert.equal(hitungDeltaKoreksi({ saldoServer: 5000000, saldoBaru: 5000000 }), 0)
})

await cek('R-07: pengeluaran melebihi saldo ditolak', () => {
  assert.throws(() => cekSaldoCukup({ saldo: 100000, jumlah: 500000 }), /tidak mencukupi/)
  cekSaldoCukup({ saldo: 500000, jumlah: 500000 }) // sama persis lolos
  cekSaldoCukup({ saldo: 500000, jumlah: 100000 })
})

// Piutang baru (demo): saldo sumber dana terpotong tepat nominal lewat
// transaksi pengeluaran kategori Piutang; edit tidak memotong lagi.
await cek('piutang baru memotong saldo sumber dana tepat sekali', async () => {
  const akun = MOCK_AKUN.find((a) => a.id === 'a2')
  const saldoAwal = akun.saldo
  await assert.rejects(
    () => simpanUtang('demo_user_001', { namaPihak: 'Mas Dani Uji', total: 32000, arah: 'piutang' }),
    /sumber dana/i)
  await assert.rejects(
    () => simpanUtang('demo_user_001', { namaPihak: 'Mas Dani Uji', total: saldoAwal + 1, arah: 'piutang', sumberDanaId: 'a2' }),
    /tidak mencukupi/)
  assert.equal(akun.saldo, saldoAwal)
  await assert.rejects(
    () => simpanUtang('demo_user_001', { namaPihak: 'Mas Dani Uji', total: 1000, arah: 'piutang', sumberDanaId: 'a2', tglDiberikan: '2999-01-01' }),
    /masa depan/i)
  const id = await simpanUtang('demo_user_001', {
    namaPihak: 'Mas Dani Uji', total: 32000, arah: 'piutang', sumberDanaId: 'a2', tglJatuhTempo: '', tglDiberikan: '2026-12-05',
  })
  assert.equal(MOCK_AKUN.find((a) => a.id === 'a2').saldo, saldoAwal - 32000)
  const utang = MOCK_UTANG.find((u) => u.id === id)
  assert.ok(utang && !utang.tglJatuhTempo)
  assert.equal(utang.tglDiberikan, '2026-12-05')
  const beri = MOCK_TRANSAKSI.filter((t) => t.catatan === 'Beri piutang Mas Dani Uji')
  assert.equal(beri.length, 1)
  assert.equal(beri[0].jenis, 'pengeluaran')
  assert.equal(beri[0].jumlah, 32000)
  assert.equal(beri[0].akunId, 'a2')
  assert.equal(beri[0].tanggal, '2026-12-05')
  assert.equal(beri[0].jam, '00:00')
  assert.equal(MOCK_KATEGORI.find((k) => k.id === beri[0].kategoriId)?.nama, 'Piutang')
  await simpanUtang('demo_user_001', {
    id, namaPihak: 'Mas Dani Uji', total: 32000, arah: 'piutang', sumberDanaId: 'a2',
    sisaLama: 32000, totalLama: 32000, tglJatuhTempo: '', tglDiberikan: '2026-12-01',
  })
  assert.equal(MOCK_AKUN.find((a) => a.id === 'a2').saldo, saldoAwal - 32000)
  assert.equal(MOCK_TRANSAKSI.filter((t) => t.catatan === 'Beri piutang Mas Dani Uji').length, 1)
  assert.equal(MOCK_UTANG.find((u) => u.id === id).tglDiberikan, '2026-12-01')
  assert.equal(MOCK_TRANSAKSI.find((t) => t.catatan === 'Beri piutang Mas Dani Uji').tanggal, '2026-12-01')
})

// 3. Perhitungan Statistik (trend negatif & proyeksi bulan lampau)
await cek('hitungPersenPerubahan benar saat periode sebelumnya negatif (-1jt -> +500rb = +150%)', () => {
  assert.equal(hitungPersenPerubahan(500000, -1000000, true), 150)
  assert.equal(hitungPersenPerubahan(-1000000, -500000, true), -100)
  assert.equal(hitungPersenPerubahan(-500000, 0, true), null)
  assert.equal(hitungPersenPerubahan(0, 0, true), 0)
  assert.equal(hitungPersenPerubahan(100000, 50000, false), null)
})

await cek('aturanAnalitik tidak membuat proyeksi untuk bulan lampau & aman pada tanggal korup', () => {
  const now = new Date()
  const prevBulan = now.getMonth() === 0 ? 11 : now.getMonth() - 1
  const prevTahun = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear()
  const saran = aturanAnalitik({
    mode: 'bulanan',
    ringkas: {
      in_: 5000000,
      out: 2000000,
      saldo: 3000000,
      pengeluaran: [{ nama: 'Makanan', total: 2000000 }],
      harian: { '': { out: 100000 }, '2026-01-02': { out: 500000 }, '2026-01-03': { out: 700000 } },
      jmlTransaksi: 3,
    },
    tren: { ada: false, out: 0 },
    jumlahHariBulan: 30,
    bulan: prevBulan,
    tahun: prevTahun,
  })
  assert.equal(saran.some((s) => s.judul.startsWith('Proyeksi akhir bulan')), false)
})

// 4. Keamanan Backup/Restore & Konversi GAS
await cek('validDocId menolak path traversal dan kunci prototype berbahaya', () => {
  assert.equal(validDocId('tx_123'), 'tx_123')
  assert.equal(validDocId('a/b/c'), null)
  assert.equal(validDocId('..\\secret'), null)
  assert.equal(validDocId('..'), null)
  assert.equal(validDocId('__proto__'), null)
})

await cek('hidupkanTimestamp dan bersihkanDokumenRestore memblokir __proto__ & menormalkan tipe', () => {
  const payload = JSON.parse('{"jumlah":"50000.00","catatan":"Test","__proto__":{"polluted":true}}')
  const revived = hidupkanTimestamp(payload)
  assert.equal(Object.prototype.hasOwnProperty.call(revived, '__proto__'), false)
  const cleanTx = bersihkanDokumenRestore('transaksi', revived)
  assert.equal(cleanTx.deleted, false)
  assert.equal(cleanTx.jumlah, 50000)
  assert.equal(cleanTx.jenis, 'pengeluaran')

  const cleanBudget = bersihkanDokumenRestore('budget', { limitNominal: '250.000', bulan: 99, tahun: 1990 })
  assert.equal(cleanBudget.limitNominal, 250000)
  assert.equal(cleanBudget.bulan, 11)
  assert.equal(cleanBudget.tahun, 2000)

  const cleanAkun = bersihkanDokumenRestore('akun', { nama: 'Kas', saldo: '-75000' })
  assert.equal(cleanAkun.saldo, -75000)
})

await cek('konversiBackupGas tidak meloncati 100x pada desimal string & lewati pembayaran terhapus', () => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([{ ID: 'u1', Total: '100000.00', Status: 'Belum Lunas', NamaPihak: 'A' }]),
    'Utang',
  )
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      { ID: 'p1', UtangID: 'u1', Nominal: '40000.00', Tanggal: '2026-11-01', Deleted: 'false' },
      { ID: 'p2', UtangID: 'u1', Nominal: '60000.00', Tanggal: '2026-11-02', Deleted: 'true' },
    ]),
    'PembayaranUtang',
  )
  const { json } = konversiBackupGas(wb, XLSX, 'uid_test')
  assert.equal(json.data.utang[0].total, 100000)
  assert.equal(json.data.utang[0].sisa, 60000)
})

// 5. Isolasi Sesi mergeRiwayat
await cek('mergeRiwayat mereset pendingAdds & deletedIds saat UID berubah', () => {
  let st = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: 'uidA|semua||' })
  st = kurangRiwayat(st, { type: 'tambah', item: { id: 'txA', jenis: 'pengeluaran', tanggal: '2026-11-05' } })
  st = kurangRiwayat(st, { type: 'hapus', ids: ['txHapusA'] })
  assert.equal(st.pendingAdds.size, 1)
  assert.equal(st.deletedIds.size, 1)

  const stBaru = kurangRiwayat(st, { type: 'mulai', kunci: 'uidB|semua||' })
  assert.equal(stBaru.pendingAdds.size, 0)
  assert.equal(stBaru.deletedIds.size, 0)
  assert.equal(stBaru.docs.length, 0)
})

// 6. Validasi Kalender Ketat pada parseTanggalInput
await cek('parseTanggalInput menolak tanggal kalender mustahil (anti-rollover 31 Feb -> Mar)', () => {
  assert.equal(parseTanggalInput('31/02/2026'), null)
  assert.equal(parseTanggalInput('2026-02-31'), null)
  assert.equal(parseTanggalInput('31/04/2026'), null)
  assert.equal(parseTanggalInput('29/02/2025'), null)
  assert.equal(parseTanggalInput('29022025'), null)

  const kabisat = parseTanggalInput('29/02/2024')
  assert.equal(kabisat?.getFullYear(), 2024)
  assert.equal(kabisat?.getMonth(), 1)
  assert.equal(kabisat?.getDate(), 29)

  const valid = parseTanggalInput('15/08/2026')
  assert.equal(valid?.getFullYear(), 2026)
  assert.equal(valid?.getMonth(), 7)
  assert.equal(valid?.getDate(), 15)
})

// 7. Penutupan Celah Security & Fuzzing (Firestore Rules Allowlist, OCR SSRF, Prototype Pollution, Mock Auth Gate)
await cek('isLocalMockAllowed menolak origin produksi publik & hanya mengizinkan loopback saat prod', () => {
  const prevWin = globalThis.window
  try {
    globalThis.window = { location: { hostname: 'myduit001.web.app' } }
    assert.equal(isLocalMockAllowed(), false)
    globalThis.window = { location: { hostname: '127.0.0.1' } }
    assert.equal(isLocalMockAllowed(), true)
    globalThis.window = { location: { hostname: 'localhost' } }
    assert.equal(isLocalMockAllowed(), true)
  } finally {
    globalThis.window = prevWin
  }
})

await cek('backup restore memangkas unknown fields (>25), kontrol char docId, & importGas tahan toString/length', () => {
  assert.equal(validDocId('doc\x00id'), null)
  assert.equal(validDocId('doc\nid'), null)
  assert.equal(validDocId('doc%2f..%2fid'), null)

  const kotor = { deleted: false, jumlah: 50000, jenis: 'pengeluaran', tanggal: '2026-11-10', isAdmin: true }
  for (let i = 0; i < 30; i++) kotor['extra_' + i] = i
  const bersih = bersihkanDokumenRestore('transaksi', kotor)
  assert.equal(Object.keys(bersih).length <= 25, true)
  assert.equal('isAdmin' in bersih, false)

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['ID', 'toString'], ['k1', 'x']]), 'Kategori')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ ID: 'a1', Nama: 'A'.repeat(200), Saldo: 100 }]), 'Akun')
  const { json } = konversiBackupGas(wb, XLSX, 'uid_test')
  assert.equal(json.data.kategori[0].nama, 'Lainnya')
  assert.equal(json.data.akun[0].nama.length <= 120, true)
})

await cek('importGas: semua transaksi impor membawa jam (orderBy jam menyaring dokumen tanpa jam)', () => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { ID: 't1', Jenis: 'Pengeluaran', AkunID: 'a1', Tanggal: new Date(2026, 10, 10, 14, 30), Jumlah: 50000 },
    { ID: 't2', Jenis: 'Pemasukan', AkunID: 'a1', Tanggal: '2026-11-11', Jumlah: 100000 },
  ]), 'Transaksi')
  const { json } = konversiBackupGas(wb, XLSX, 'uid_test')
  const tx = json.data.transaksi
  assert.equal(tx.length, 2)
  for (const d of tx) assert.match(d.jam, /^([01]\d|2[0-3]):[0-5]\d$/, `dok ${d.id} tanpa jam valid`)
  assert.equal(tx.find((d) => d.id === 't1').jam, '14:30')
  assert.equal(tx.find((d) => d.id === 't2').jam, '00:00')
})


console.log(`\n${galat.length ? 'GAGAL' : 'LULUS'}: ${lulus}/${total} cek audit lolos`)
if (galat.length) throw new Error(`Uji keuanganAudit gagal: ${galat.join(' | ')}`)

