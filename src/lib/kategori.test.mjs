// Uji kelola kategori (audit 7 Des 2026): helper murni + wiring penjaga
// hapus di db.js (cek sumber — emulator Firestore tidak jalan di VM ini).
//
// Yang dikunci:
// - normalisasiNamaKategori: trim + cap 100 karakter.
// - cariDuplikatKategori: duplikat per jenis diblokir (case-insensitive),
//   nama sama di jenis beda BOLEH, kategori sendiri dikecualikan, yang
//   soft-delete tidak dihitung.
// - apakahNamaKamusOcr: nama kamus OCR per jenis (Makanan/Gaji/dll) —
//   dipakai modal sebagai peringatan rename, bukan pemblokir.
// - db.js: hapusKategori memanggil cekPemakaianKategori SEBELUM updateDoc
//   (fail-closed: hapus hanya bila jumlah TERBUKTI 0) dan updateKategori
//   memanggil cariDuplikatKategori sebelum tulis.
// - FormKategoriModal: memakai ketiga fungsi db.js + kedua helper murni;
//   tombol konfirmasi hapus nonaktif kecuali pemakaian pasti nol.
//
// Jalankan: node src/lib/kategori.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cariDuplikatKategori, normalisasiNamaKategori } from './kategori.js'
import { apakahNamaKamusOcr } from './strukMeta.js'

let lulus = 0
function cek(nama, kondisi) {
  assert.ok(kondisi, nama)
  lulus++
  console.log(`  ok - ${nama}`)
}

const DAFTAR = [
  { id: 'k1', nama: 'Makanan', jenis: 'pengeluaran', deleted: false },
  { id: 'k2', nama: 'Transportasi', jenis: 'pengeluaran', deleted: false },
  { id: 'k3', nama: 'Lainnya', jenis: 'pengeluaran', deleted: false },
  { id: 'k4', nama: 'Lainnya', jenis: 'pemasukan', deleted: false },
  { id: 'k5', nama: 'Kopi', jenis: 'pengeluaran', deleted: true },
]

// ===== normalisasiNamaKategori =====
cek('nama: trim spasi luar', normalisasiNamaKategori('  Kopi  ') === 'Kopi')
cek('nama: kosong setelah trim', normalisasiNamaKategori('   ') === '')
cek('nama: null jadi kosong', normalisasiNamaKategori(null) === '')
cek('nama: dipotong 100 karakter', normalisasiNamaKategori('x'.repeat(150)).length === 100)
cek('nama: 100 karakter pas tidak dipotong', normalisasiNamaKategori('x'.repeat(100)).length === 100)

// ===== cariDuplikatKategori =====
cek(
  'duplikat: nama sama jenis sama ketemu',
  cariDuplikatKategori(DAFTAR, 'Makanan', 'pengeluaran')?.id === 'k1',
)
cek(
  'duplikat: beda kapitalisasi tetap ketemu',
  cariDuplikatKategori(DAFTAR, 'makanan', 'pengeluaran')?.id === 'k1',
)
cek(
  'duplikat: spasi luar diabaikan',
  cariDuplikatKategori(DAFTAR, '  Transportasi ', 'pengeluaran')?.id === 'k2',
)
cek(
  'duplikat: nama sama jenis beda BOLEH (Lainnya ada di keduanya)',
  cariDuplikatKategori(DAFTAR, 'Lainnya', 'pengeluaran')?.id === 'k3' &&
    cariDuplikatKategori(DAFTAR, 'Lainnya', 'pemasukan')?.id === 'k4',
)
cek(
  'duplikat: kategori sendiri dikecualikan saat edit',
  cariDuplikatKategori(DAFTAR, 'Makanan', 'pengeluaran', 'k1') === null,
)
cek(
  'duplikat: nama baru tidak ketemu',
  cariDuplikatKategori(DAFTAR, 'Jajan', 'pengeluaran') === null,
)
cek(
  'duplikat: yang soft-delete tidak dihitung (Kopi bisa dipakai lagi)',
  cariDuplikatKategori(DAFTAR, 'Kopi', 'pengeluaran') === null,
)
cek(
  'duplikat: nama kosong bukan duplikat',
  cariDuplikatKategori(DAFTAR, '   ', 'pengeluaran') === null,
)

// ===== apakahNamaKamusOcr =====
cek('kamus OCR: Makanan (pengeluaran) ya', apakahNamaKamusOcr('Makanan', 'pengeluaran') === true)
cek('kamus OCR: Bahan Makan ya', apakahNamaKamusOcr('Bahan Makan', 'pengeluaran') === true)
cek('kamus OCR: Jajan bukan', apakahNamaKamusOcr('Jajan', 'pengeluaran') === false)
cek('kamus OCR: Gaji hanya pemasukan', apakahNamaKamusOcr('Gaji', 'pemasukan') === true)
cek(
  'kamus OCR: Gaji BUKAN kamus pengeluaran',
  apakahNamaKamusOcr('Gaji', 'pengeluaran') === false,
)
cek('kamus OCR: Makanan BUKAN kamus pemasukan', apakahNamaKamusOcr('Makanan', 'pemasukan') === false)
cek('kamus OCR: Lainnya di kedua jenis', apakahNamaKamusOcr('Lainnya', 'pengeluaran') === true && apakahNamaKamusOcr('Lainnya', 'pemasukan') === true)
cek(
  'kamus OCR: case-insensitive',
  apakahNamaKamusOcr('makanan', 'pengeluaran') === true,
)

// ===== Wiring db.js (cek sumber) =====
const db = readFileSync(new URL('./db.js', import.meta.url), 'utf8')
function hitung(pola) {
  return db.split(pola).length - 1
}
cek(
  'db: hapusKategori memanggil cekPemakaianKategori',
  db.includes('export async function hapusKategori') &&
    hitung('cekPemakaianKategori(uid, id)') >= 1,
)
cek(
  'db: hapusKategori fail-closed (tolak bila jumlah bukan 0)',
  db.includes("pakai.transaksi.jumlah !== 0 || pakai.budget.jumlah !== 0"),
)
cek(
  'db: updateKategori memanggil cariDuplikatKategori sebelum tulis',
  db.includes('export async function updateKategori') &&
    hitung('cariDuplikatKategori(daftar, namaBersih, target.jenis, id)') === 1,
)
cek(
  'db: cekPemakaianKategori memakai agregasi server + fallback limit(1)',
  db.includes('export async function cekPemakaianKategori') &&
    db.includes('getCountFromServer(q)') &&
    db.includes('fbLimit(1)'),
)
cek(
  'db: updateKategori no-op bila nama tidak berubah',
  db.includes('if (target.nama === namaBersih) return'),
)

// ===== Wiring FormKategoriModal (cek sumber) =====
const modal = readFileSync(new URL('../features/budget/FormKategoriModal.jsx', import.meta.url), 'utf8')
cek(
  'modal: memakai updateKategori + hapusKategori + cekPemakaianKategori',
  modal.includes('updateKategori') && modal.includes('hapusKategori') && modal.includes('cekPemakaianKategori'),
)
cek(
  'modal: tombol konfirmasi hapus nonaktif kecuali pemakaian pasti nol',
  modal.includes('disabled={menghapus || !pemakaianPastiNol}'),
)
cek(
  'modal: peringatan kamus OCR dari nama LAMA',
  modal.includes('apakahNamaKamusOcr(edit.nama, edit.jenis)'),
)

console.log(`\ntest:kategori: ${lulus} lulus`)
