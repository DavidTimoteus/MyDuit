// Uji render fitur "Detail Perubahan Rekening" + panel Budget tanpa login
// (renderToString, pola sama dengan prefill.test.jsx).
//
// Yang dikunci: modal riwayat benar-benar merender (judul, rekening, saldo,
// KETIGA filter wajib Hari Ini / 7 Hari / 30 Hari + Kustom + Semua, hanya satu
// filter aktif), modal tanpa akun tidak merender apa pun, dan panel
// Rekening/Budget tetap render utuh setelah komponen diedit.
//
// Jalankan: node src/features/budget/render.test.mjs
import { createElement as h } from 'react'
import { renderToString } from 'react-dom/server'
import RiwayatMutasiModal from './RiwayatMutasiModal.jsx'
import RekeningPanel from './RekeningPanel.jsx'
import KategoriPanel from './KategoriPanel.jsx'
import BudgetView from './BudgetView.jsx'
import SisaAmanPanel from './SisaAmanPanel.jsx'
import ZeroBasedPanel from './ZeroBasedPanel.jsx'
import BudgetPanel from './BudgetPanel.jsx'
import { hitungZeroBased } from './anggaranZero.js'

const galat = []
let total = 0

function cek(nama, html, patokan) {
  total++
  const ok = typeof patokan === 'function' ? patokan(html) : html.includes(patokan)
  if (ok) console.log(`  ok    ${nama}`)
  else {
    galat.push(nama)
    console.log(`  GAGAL ${nama}`)
  }
}

const akun = { id: 'a1', nama: 'Rekening Utama', tipe: 'Rekening Utama', saldo: 1500000 }

// ===== 1. Modal riwayat mutasi =====
const html = renderToString(
  h(RiwayatMutasiModal, { uid: 'u1', akun, kategoriById: { k1: 'Makanan' }, onClose: () => {} }),
)

cek('modal: judul "Perubahan Rekening"', html, 'Perubahan Rekening')
cek('modal: nama rekening tampil', html, 'Rekening Utama')
cek('modal: saldo saat ini tampil', html, 'saldo saat ini')
cek('modal: filter "Hari Ini"', html, 'Hari Ini')
cek('modal: filter "7 Hari Terakhir"', html, '7 Hari Terakhir')
cek('modal: filter "30 Hari Terakhir"', html, '30 Hari Terakhir')
cek('modal: filter "Kustom"', html, 'Kustom')
cek('modal: filter "Semua"', html, '>Semua</button>')
cek(
  'modal: tepat SATU filter aktif (default 7 hari)',
  html,
  (s) => (s.match(/aria-pressed="true"/g) ?? []).length === 1,
)
cek('modal: state loading terlihat', html, 'Memuat riwayat...')

// Redesign clay: struktur baru harus ikut ter-render, dan pill filter
// aktif tidak lagi membawa `text-white` di atas latar putih — kontrasnya
// dikunci lewat class .mutasi-tab.is-aktif (dicek classContract.test.mjs).
cek('modal: header punya ikon identitas rekening', html, 'mutasi-identitas')
cek('modal: hero saldo + badge tipe rekening', html, 'mutasi-hero')
cek('modal: label saldo pakai class hero', html, 'mutasi-hero__label')
cek('modal: eyebrow filter + ringkasan ter-render', html, 'mutasi-eyebrow')
cek(
  'modal: tepat SATU pill .mutasi-tab.is-aktif (filter aktif tidak putih-hilang)',
  html,
  (s) => (s.match(/mutasi-tab is-aktif/g) || []).length === 1,
)
cek('modal: pill filter tidak lagi memakai text-white', html, (s) => !/mutasi-tab[^>]*text-white/.test(s))
cek(
  'modal: tanpa akun -> tidak merender apa pun',
  renderToString(h(RiwayatMutasiModal, { uid: 'u1', akun: null, onClose: () => {} })),
  (s) => s === '',
)

// ===== 2. Panel Rekening (tempat tombol detail dipasang) =====
const htmlPanel = renderToString(h(RekeningPanel, { uid: 'u1' }))
cek('panel rekening: hero "Total Semua Saldo"', htmlPanel, 'Total Semua Saldo')
cek('panel rekening: empty state saat akun kosong', htmlPanel, 'Belum ada rekening')
// Modal riwayat hanya mount bila ada akun terpilih -> tertutup saat awal.
cek('panel rekening: modal riwayat tertutup di awal', htmlPanel, (s) => !s.includes('Perubahan Rekening'))

// ===== 3. BudgetView (induk sub-tab Rekening | Budget) =====
const htmlView = renderToString(h(BudgetView, { user: { uid: 'u1' } }))
cek('menu Rekening: mendarat di sub-tab Rekening', htmlView, 'Total Semua Saldo')
cek('budget view: sub-tab Rekening tersedia', htmlView, 'Rekening')
cek('budget view: sub-tab Anggaran tersedia', htmlView, 'Anggaran')
cek('budget view: sub-tab Kategori tersedia', htmlView, 'Kategori')

// ===== 3b. Panel Sisa Aman Belanja (roadmap #4) =====
// renderToString tidak menjalankan effect, jadi data hook kosong: panel
// harus tetap jujur Rp0 + definisi + strip kosong, bukan NaN/blank.
const htmlSisaAman = renderToString(h(SisaAmanPanel, { uid: 'u1', akunList: [] }))
cek('sisa aman: judul tampil', htmlSisaAman, 'Sisa Aman Belanja')
cek('sisa aman: jatah aman harian tampil', htmlSisaAman, 'Jatah harian tambahan di luar anggaran')
cek('sisa aman: definisi di dalam rincian yang bisa dibuka', htmlSisaAman, 'Lihat rincian hitungan')
cek('sisa aman: strip tagihan terdekat tampil', htmlSisaAman, 'Tagihan terdekat')
cek('sisa aman: keadaan kosong jujur', htmlSisaAman, 'Tidak ada tagihan terjadwal.')
cek('sisa aman: tombol rincian aria-expanded', htmlSisaAman, 'aria-expanded="false"')
cek('sisa aman: tidak ada NaN', htmlSisaAman, (s) => !s.includes('NaN'))
cek('panel rekening: sisa aman ikut terpasang', htmlPanel, 'Sisa Aman Belanja')

// ===== 3c. Panel Zero-Based + kartu tersedia/rollover (roadmap #5) =====
const zeroDemo = hitungZeroBased({
  pemasukan: 12500000,
  list: [
    { limitNominal: 2000000, rollover: 1925000, terpakai: 450000 },
    { limitNominal: 4500000, rollover: 2465000, terpakai: 1750000 },
  ],
})
const htmlZero = renderToString(h(ZeroBasedPanel, { zero: zeroDemo }))
cek('zero-based: judul tampil', htmlZero, 'Anggaran Zero-Based')
cek('zero-based: belum dialokasikan 6.000.000', htmlZero, (s) => /6[.,]000[.,]000/.test(s))
cek('zero-based: rumus pemasukan - batas tampil', htmlZero, 'Rollover tidak dihitung di sini')
cek('zero-based: rollover total bertanda +', htmlZero, (s) => /\+ \S*4[.,]390[.,]000/.test(s))
cek('zero-based: jatah efektif tampil', htmlZero, (s) => /10[.,]890[.,]000/.test(s))
cek('zero-based: aturan overspend/jeda tampil', htmlZero, 'jeda sebulan tanpa anggaran berarti mulai bersih')
cek('zero-based: data atribut untuk e2e', htmlZero, 'data-belum-dialokasikan="6000000"')
const htmlZeroMinus = renderToString(h(ZeroBasedPanel, {
  zero: hitungZeroBased({ pemasukan: 0, list: [{ limitNominal: 2000000, rollover: 0, terpakai: 0 }] }),
}))
cek('zero-based minus: angka minus jelas', htmlZeroMinus, (s) => /\u2212 \S*2[.,]000[.,]000/.test(s))
cek('zero-based minus: peringatan kelebihan alokasi', htmlZeroMinus, 'melebihi pemasukan tercatat')
cek('zero-based minus: pemasukan belum tercatat jujur', htmlZeroMinus, 'tidak dihitung dari saldo rekening')

const htmlKartu = renderToString(h(BudgetPanel, {
  uid: 'u1',
  kategoriList: [{ id: 'k4', nama: 'Tagihan & Utilitas' }, { id: 'k1', nama: 'Makanan & Minuman' }],
  budgets: [
    { id: 'b7', kategoriId: 'k4', kategoriNama: 'Tagihan & Utilitas', limitNominal: 500000, rollover: 0, terpakai: 1750000, tersedia: -1250000, persen: 350, lewat: true },
    { id: 'b4', kategoriId: 'k1', kategoriNama: 'Makanan & Minuman', limitNominal: 2000000, rollover: 1925000, terpakai: 450000, tersedia: 3475000, persen: 11, lewat: false },
  ],
  setModal: () => {}, hapusTarget: null, setHapusTarget: () => {},
}))
cek('kartu: tersedia minus tampil bertanda', htmlKartu, (s) => /\u2212 \S*1[.,]250[.,]000/.test(s))
cek('kartu: label melebihi jatah efektif', htmlKartu, 'melebihi jatah efektif')
cek('kartu: chip rollover kategori', htmlKartu, (s) => /Rollover \+ \S*1[.,]925[.,]000/.test(s))
cek('kartu: tersedia positif dari jatah efektif', htmlKartu, (s) => /3[.,]475[.,]000/.test(s))

// ===== 4. Panel Kategori (kelola kategori, audit 7 Des 2026) =====
const kategoriList = [
  { id: 'k1', nama: 'Makanan', jenis: 'pengeluaran', deleted: false },
  { id: 'k2', nama: 'Transportasi', jenis: 'pengeluaran', deleted: false },
  { id: 'k5', nama: 'Gaji', jenis: 'pemasukan', deleted: false },
]
const htmlKategori = renderToString(h(KategoriPanel, { uid: 'u1', kategoriList }))
cek('panel kategori: judul Kategori', htmlKategori, 'Kategori')
cek('panel kategori: tombol Tambah Kategori', htmlKategori, 'Tambah Kategori')
cek('panel kategori: nama kategori tampil', htmlKategori, 'Makanan')
cek('panel kategori: kelompok Pengeluaran tampil', htmlKategori, 'Pengeluaran')
cek('panel kategori: kelompok Pemasukan tampil', htmlKategori, 'Pemasukan')
cek(
  'panel kategori: tiap baris punya tombol ubah + hapus ber-aria-label',
  htmlKategori,
  (s) => s.includes('Ubah kategori Makanan') && s.includes('Hapus kategori Makanan'),
)
cek(
  'panel kategori: modal tertutup di awal (tidak ada field nama)',
  htmlKategori,
  (s) => !s.includes('Nama kategori'),
)
const htmlKategoriKosong = renderToString(h(KategoriPanel, { uid: 'u1', kategoriList: [] }))
cek('panel kategori: empty state saat daftar kosong', htmlKategoriKosong, 'Belum ada kategori.')

console.log(`\n${galat.length ? 'GAGAL' : 'LULUS'}: ${total - galat.length}/${total} cek lolos`)
if (galat.length) throw new Error(`Render fitur riwayat rekening gagal: ${galat.join(' | ')}`)
