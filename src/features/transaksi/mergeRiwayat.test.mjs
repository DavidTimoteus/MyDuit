// Uji regresi filter transaksi: "Semua Transaksi" -> kembali "Hari Ini"
// harus MENAMPILKAN DATA YANG BERUBAH, bukan daftar lama yang tidak bergerak.
//
// Jalankan: node src/features/transaksi/mergeRiwayat.test.mjs
import { RIWAYAT_AWAL, bukaHalamanLokal, createdAtMillis, gabungSnapshot, kurangRiwayat, urutkanTransaksi } from './mergeRiwayat.js'
import { hitungTanpaKategori } from './transaksiFilter.js'

let lulus = 0
const galat = []

function cek(nama, dapat, harap) {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else galat.push(`${nama}\n      dapat : ${JSON.stringify(dapat)}\n      harap : ${JSON.stringify(harap)}`)
  console.log(`  ${ok ? 'ok  ' : 'GAGAL'} ${nama}`)
}

const trx = (id, tanggal) => ({ id, tanggal, jumlah: 1000 })
const K_SEMUA = 'u1|semua||'
const K_HARI = 'u1|semua|2026-10-08|2026-10-08'

// ===== Skenario bug: semua -> hari ini =====
// 1. Filter "Semua" terisi 50 dokumen.
let state = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_SEMUA })
for (let i = 0; i < 50; i++) state = kurangRiwayat(state, { type: 'snapshot', kunci: K_SEMUA, list: Array.from({ length: 50 }, (_, k) => trx(`s${k}`, '2026-09-01')) })
cek('filter semua: 50 dokumen masuk', state.docs.length, 50)

// 2. User kembali ke "Hari Ini" -> langganan baru, snapshot hanya 3 dokumen.
state = kurangRiwayat(state, { type: 'mulai', kunci: K_HARI })
cek('ganti filter: dokumen lama dibuang', state.docs.length, 0)

const hariIni = [trx('h1', '2026-10-08'), trx('h2', '2026-10-08'), trx('h3', '2026-10-08')]
state = kurangRiwayat(state, { type: 'snapshot', kunci: K_HARI, list: hariIni })
cek('kembali ke hari ini: daftar = 3 dokumen hari ini saja', state.docs.map((t) => t.id), ['h1', 'h2', 'h3'])

// 3. Balik lagi ke "Semua" -> daftar hari ini tak ikut terselip.
state = kurangRiwayat(state, { type: 'mulai', kunci: K_SEMUA })
const semuaBaru = Array.from({ length: 50 }, (_, k) => trx(`s${k}`, '2026-09-01'))
state = kurangRiwayat(state, { type: 'snapshot', kunci: K_SEMUA, list: semuaBaru })
cek('semua lagi: 50 dokumen, tanpa sisa dokumen hari-ini', [state.docs.length, state.docs.some((t) => t.id === 'h1')], [50, false])

// 4. Snapshot dari langganan BASI (kunci lama) tidak boleh mengubah daftar.
const sebelum = state.docs
state = kurangRiwayat(state, { type: 'snapshot', kunci: K_HARI, list: hariIni })
cek('snapshot langganan basi diabaikan', state.docs === sebelum || state.docs.length === 50, true)

// ===== Transaksi terhapus harus hilang (tanpa halaman lanjutan) =====
let bersih = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_SEMUA })
const empat = [trx('a', '2026-10-01'), trx('b', '2026-10-01'), trx('c', '2026-10-01'), trx('d', '2026-10-01')]
bersih = kurangRiwayat(bersih, { type: 'snapshot', kunci: K_SEMUA, list: empat })
bersih = kurangRiwayat(bersih, { type: 'snapshot', kunci: K_SEMUA, list: empat.filter((t) => t.id !== 'c') })
cek('hapus transaksi: langsung keluar dari daftar', bersih.docs.map((t) => t.id), ['a', 'b', 'd'])

// ===== "Muat lagi": halaman lanjutan tetap ada walau snapshot baru datang =====
let lanjut = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_SEMUA })
const hal1 = Array.from({ length: 50 }, (_, k) => trx(`h${k}`, '2026-10-08'))
lanjut = kurangRiwayat(lanjut, { type: 'snapshot', kunci: K_SEMUA, list: hal1 })
lanjut = kurangRiwayat(lanjut, { type: 'lanjut', kunci: K_SEMUA, list: Array.from({ length: 50 }, (_, k) => trx(`l${k}`, '2026-10-07')) })
cek('muat lagi: 100 dokumen', lanjut.docs.length, 100)

// Satu transaksi baru masuk -> halaman pertama bergeser. h49 keluar dari
// halaman pertama (kini nomor #51, awal halaman lanjutan) dan WAJIB tetap
// tampil, kalau tidak ada lubang di tengah daftar.
const hal1Baru = [trx('BARU', '2026-10-08'), ...hal1.slice(0, 49)]
lanjut = kurangRiwayat(lanjut, { type: 'snapshot', kunci: K_SEMUA, list: hal1Baru })
cek(
  'snapshot baru: dokumen lanjutan dipertahankan + tanpa duplikat',
  [lanjut.docs.length, new Set(lanjut.docs.map((t) => t.id)).size, lanjut.docs.some((t) => t.id === 'h49')],
  [101, 101, true],
)

// Dokumen lanjutan yang sudah ada tidak boleh digandakan saat "Muat lagi"
// diulang; hanya dokumen BARU yang ditambahkan.
lanjut = kurangRiwayat(lanjut, { type: 'lanjut', kunci: K_SEMUA, list: [trx('l0', '2026-10-07'), trx('lBARU', '2026-10-06')] })
cek('lanjut duplikat tidak menggandakan dokumen', [lanjut.docs.length, new Set(lanjut.docs.map((t) => t.id)).size], [102, 102])

// ===== gabungSnapshot langsung =====
cek('tanpa lanjutan: snapshot menang mutlak', gabungSnapshot({ prev: [trx('x', 'd')], list: [trx('y', 'd')], adaLanjutan: false }).map((t) => t.id), ['y'])
cek('dengan lanjutan: prev > list dipertahankan', gabungSnapshot({ prev: [trx('1', 'd'), trx('2', 'd')], list: [trx('1', 'd')], adaLanjutan: true }).map((t) => t.id), ['1', '2'])

// ===== Hapus Optimis & Perlindungan Snapshot Basi =====
let opt = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_SEMUA })
opt = kurangRiwayat(opt, { type: 'snapshot', kunci: K_SEMUA, list: [trx('t1', 'd'), trx('t2', 'd'), trx('t3', 'd')] })
opt = kurangRiwayat(opt, { type: 'hapus', id: 't2' })
cek('hapus optimis tunggal: id terhapus langsung hilang seketika', opt.docs.map((t) => t.id), ['t1', 't3'])

// Snapshot lama dari server/cache yang masih membawa 't2' tidak boleh memunculkannya kembali
opt = kurangRiwayat(opt, { type: 'snapshot', kunci: K_SEMUA, list: [trx('t1', 'd'), trx('t2', 'd'), trx('t3', 'd')] })
cek('snapshot basi tidak membangkitkan transaksi terhapus', opt.docs.map((t) => t.id), ['t1', 't3'])

// Hapus massal
opt = kurangRiwayat(opt, { type: 'hapus', ids: ['t1', 't3'] })
cek('hapus optimis massal: seluruh id terpilih hilang seketika', opt.docs.length, 0)

// ===== Tambah & Update Optimis =====
let tambahOpt = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_HARI })
tambahOpt = kurangRiwayat(tambahOpt, { type: 'snapshot', kunci: K_HARI, list: [trx('today1', '2026-10-08')] })
tambahOpt = kurangRiwayat(tambahOpt, { type: 'tambah', item: trx('today2', '2026-10-08') })
cek('tambah optimis sesuai filter: langsung tersisip seketika', tambahOpt.docs.some((t) => t.id === 'today2'), true)

// Transaksi di luar rentang tanggal aktif disimpan di pendingAdds namun TIDAK membocori docs filter Hari Ini
tambahOpt = kurangRiwayat(tambahOpt, { type: 'tambah', item: trx('past1', '2026-09-09') })
cek('tambah optimis luar rentang: tidak membocori daftar Hari Ini', tambahOpt.docs.some((t) => t.id === 'past1'), false)

// Saat ganti filter ke Semua, transaksi pending tetap dibawa sehingga langsung tampil sebelum server ack
tambahOpt = kurangRiwayat(tambahOpt, { type: 'mulai', kunci: K_SEMUA })
cek('ganti filter: transaksi pending optimis tetap dipertahankan', tambahOpt.docs.some((t) => t.id === 'past1'), true)

// Saat snapshot baru datang membawa past1, past1 tidak diduplikat
tambahOpt = kurangRiwayat(tambahOpt, { type: 'snapshot', kunci: K_SEMUA, list: [trx('today1', '2026-10-08'), trx('past1', '2026-09-09')] })
cek('snapshot server datang: tidak ada duplikasi ID', tambahOpt.docs.filter((t) => t.id === 'past1').length, 1)

// Update optimis
tambahOpt = kurangRiwayat(tambahOpt, { type: 'update', item: { id: 'past1', tanggal: '2026-09-09', jumlah: 9999 } })
cek('update optimis: jumlah terupdate seketika', tambahOpt.docs.find((t) => t.id === 'past1')?.jumlah, 9999)

// Filter spesifik jenis (misal Pengeluaran Hari Ini di RightPanel) TIDAK boleh kemasukan Pemasukan
const K_OUT_HARI = 'u1|pengeluaran|2026-10-08|2026-10-08'
let outHari = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_OUT_HARI })
outHari = kurangRiwayat(outHari, {
  type: 'snapshot',
  kunci: K_OUT_HARI,
  list: [{ id: 'out1', tanggal: '2026-10-08', jenis: 'pengeluaran', jumlah: 50000 }],
})
outHari = kurangRiwayat(outHari, {
  type: 'tambah',
  item: { id: 'inc1', tanggal: '2026-10-08', jenis: 'pemasukan', jumlah: 10000000 },
})
cek('filter pengeluaran tidak bocor saat ada tambah pemasukan', outHari.docs.map((t) => t.id), ['out1'])
outHari = kurangRiwayat(outHari, {
  type: 'snapshot',
  kunci: K_OUT_HARI,
  list: [{ id: 'out1', tanggal: '2026-10-08', jenis: 'pengeluaran', jumlah: 50000 }],
})
cek('snapshot membersihkan pendingAdds yang tidak cocok dengan kunci filter', outHari.pendingAdds.has('inc1'), false)

// ===== Pengurutan Waktu Transaksi & Timestamp Firestore vs ISO String =====
const lamaServer = {
  id: 'tx-old-server',
  tanggal: '2026-11-09',
  createdAt: { seconds: 1762670000, nanoseconds: 0, toMillis: () => 1762670000000 },
}
const baruOptimis = {
  id: 'tx-new-optimis',
  tanggal: '2026-11-09',
  createdAt: new Date(1762675000000).toISOString(),
}
const hasilUrut = [lamaServer, baruOptimis].sort(urutkanTransaksi)
cek('pengurutan: transaksi baru optimis (ISO) selalu di atas dokumen lama server (Timestamp)', hasilUrut[0].id, 'tx-new-optimis')
cek('createdAtMillis: mengekstrak milidetik dari objek Timestamp', createdAtMillis(lamaServer.createdAt), 1762670000000)
cek('createdAtMillis: mengekstrak milidetik dari string ISO', createdAtMillis(baruOptimis.createdAt), 1762675000000)
cek('createdAtMillis: fallback aman untuk nilai null/undefined', createdAtMillis(null), 0)

// ===== Urutan list: jam inputan pengguna ikut menentukan, bukan cuma timestamp =====
// Bug (dilaporkan 25 Nov 2026): dua transaksi di tanggal yang sama diurutkan
// HANYA dari createdAt — jam yang dimasukkan user diabaikan. Akibatnya makan
// siang jam 12:00 yang dibuat jam 09:00 tampil DI ATAS makan malam jam 19:00
// yang dibuat jam 08:00, padahal makan malam terjadi belakangan.
// Urutan yang benar (terbaru dulu): tanggal desc, lalu jam desc, lalu createdAt desc.
const trxJ = (id, tanggal, jam, createdAt) => ({ id, tanggal, jam, createdAt, jumlah: 1000 })

const siang = trxJ('siang', '2026-11-09', '12:00', '2026-11-09T09:00:00.000Z')
const malam = trxJ('malam', '2026-11-09', '19:00', '2026-11-09T08:00:00.000Z')
cek(
  'jam inputan menang atas createdAt: makan malam 19:00 di atas makan siang 12:00 meski dibuat lebih dulu',
  [siang, malam].sort(urutkanTransaksi).map((t) => t.id),
  ['malam', 'siang'],
)
cek(
  'tanggal tetap dominan: 10 Nov jam 08:00 di atas 9 Nov jam 23:00',
  [trxJ('a', '2026-11-09', '23:00', '2026-11-09T23:00:00.000Z'), trxJ('b', '2026-11-10', '08:00', '2026-11-10T08:00:00.000Z')]
    .sort(urutkanTransaksi)
    .map((t) => t.id),
  ['b', 'a'],
)
cek(
  'jam sama: createdAt tetap jadi penentu (yang dibuat belakangan di atas)',
  [
    trxJ('lama', '2026-11-09', '19:00', '2026-11-09T08:00:00.000Z'),
    trxJ('baru', '2026-11-09', '19:00', '2026-11-09T09:00:00.000Z'),
  ]
    .sort(urutkanTransaksi)
    .map((t) => t.id),
  ['baru', 'lama'],
)
cek(
  'tanpa jam: dokumen tanpa jam jatuh di bawah yang berjam di tanggal yang sama',
  [
    { id: 'tanpajam', tanggal: '2026-11-09', createdAt: '2026-11-09T10:00:00.000Z', jumlah: 1000 },
    trxJ('berjam', '2026-11-09', '07:00', '2026-11-09T06:00:00.000Z'),
  ]
    .sort(urutkanTransaksi)
    .map((t) => t.id),
  ['berjam', 'tanpajam'],
)

// Daftar penuh lewat snapshot: urutan akhir harus tanggal desc, jam desc.
let urutState = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_SEMUA })
urutState = kurangRiwayat(urutState, {
  type: 'snapshot',
  kunci: K_SEMUA,
  list: [siang, malam, trxJ('pagi', '2026-11-09', '07:30', '2026-11-09T07:00:00.000Z')],
})
cek('snapshot: daftar tampil 19:00, 12:00, 07:30', urutState.docs.map((t) => t.id), ['malam', 'siang', 'pagi'])

// "Muat lagi" di dalam satu tanggal yang sama: jam 22:00 dari halaman 2 wajib
// naik ke atas jam 08:00 halaman 1 (sebelumnya 'lanjut' hanya menempel tanpa urut ulang).
let lanjutJam = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_SEMUA })
lanjutJam = kurangRiwayat(lanjutJam, {
  type: 'snapshot',
  kunci: K_SEMUA,
  list: [trxJ('p1-pagi', '2026-11-09', '08:00', '2026-11-09T08:00:00.000Z')],
})
lanjutJam = kurangRiwayat(lanjutJam, {
  type: 'lanjut',
  kunci: K_SEMUA,
  list: [trxJ('p2-malam', '2026-11-09', '22:00', '2026-11-09T07:00:00.000Z')],
})
cek('muat lagi: jam 22:00 halaman 2 naik ke atas jam 08:00 halaman 1', lanjutJam.docs.map((t) => t.id), ['p2-malam', 'p1-pagi'])

// ===== Bug Halaman 4: salinan item tua (di luar Top-50 snapshot) WAJIB tetap di posisi kronologis Hal. 4 =====
const K_PERIODE = 'u1|semua|2026-10-10|2026-11-11'
let hal4State = kurangRiwayat(RIWAYAT_AWAL, { type: 'mulai', kunci: K_PERIODE })
const top50Periode = Array.from({ length: 50 }, (_, k) =>
  trx(`p${k}`, k < 25 ? '2026-11-10' : '2026-10-25'),
)
const lanjutHal4 = Array.from({ length: 30 }, (_, k) =>
  trx(`l${k}`, k < 15 ? '2026-10-18' : '2026-10-12'),
)
hal4State = kurangRiwayat(hal4State, { type: 'snapshot', kunci: K_PERIODE, list: top50Periode })
hal4State = kurangRiwayat(hal4State, { type: 'lanjut', kunci: K_PERIODE, list: lanjutHal4 })
// User menyalin item di Halaman 4 (tanggal 2026-10-15 -> berada antara l14 18 Okt dan l15 12 Okt -> indeks >= 65!)
const salinanHal4 = {
  id: 'copy_hal4',
  tanggal: '2026-10-15',
  jumlah: 50000,
  createdAt: '2026-11-11T08:00:00.000Z',
}
hal4State = kurangRiwayat(hal4State, { type: 'tambah', item: salinanHal4 })
const idxSebelumSnapshot = hal4State.docs.findIndex((t) => t.id === 'copy_hal4')
// Beberapa milidetik kemudian onSnapshot Top-50 masuk (tidak memuat copy_hal4 karena 15 Okt < 25 Okt)
hal4State = kurangRiwayat(hal4State, { type: 'snapshot', kunci: K_PERIODE, list: top50Periode })
const idxSesudahSnapshot = hal4State.docs.findIndex((t) => t.id === 'copy_hal4')
cek('salinan Halaman 4 tetap di posisi Halaman 4 (>=65, tidak meloncat ke indeks #50) pasca snapshot Top-50', [idxSebelumSnapshot, idxSesudahSnapshot], [65, 65])

// Bug Boss 10 Des: filter semua mentok 3/3 (50 baris lokal, muatLagi mati di Supabase)
const semua458 = Array.from({ length: 458 }, (_, i) => trx(`s${i}`, '2026-01-01'))
let tampilLokal = 50
for (let i = 0; i < 20; i++) { const h = bukaHalamanLokal(semua458, tampilLokal, 50); tampilLokal = h.tampil; if (!h.hasMore) break }
cek('halaman lokal terbuka sampai 458 (bukan mentok 50/3 halaman)', [tampilLokal, Math.ceil(tampilLokal / 20)], [458, 23])
cek('halaman lokal awal 50 hasMore', bukaHalamanLokal(semua458, 50, 50).hasMore, true)
// Bug Boss 10 Des: pindah saldo dinyatakan tanpa kategori
cek('pindah saldo bukan tanpa kategori', hitungTanpaKategori([
  { jenis: 'pindah saldo', kategoriId: null },
  { jenis: 'pengeluaran', kategoriId: null },
  { jenis: 'pemasukan', kategoriId: 'k1' },
]), 1)

console.log(`\n${galat.length ? 'GAGAL' : 'LULUS'}: ${lulus}/${lulus + galat.length} cek lolos`)
if (galat.length) {
  console.log(galat.map((g) => `  - ${g}`).join('\n'))
  throw new Error(`Regresi filter transaksi: ${galat.length} cek gagal`)
}
