// Uji unit sistem bilingual ID/EN (`i18n.js`): kelengkapan kunci & interpolasi parameter.
// Jalankan: node src/lib/i18n.test.mjs
import assert from 'node:assert/strict'

const _store = {}
globalThis.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(_store, k) ? _store[k] : null),
  setItem: (k, v) => { _store[k] = String(v) },
  removeItem: (k) => { delete _store[k] },
}
globalThis.CustomEvent = function CustomEvent(type, init) {
  return { type, detail: init?.detail }
}
globalThis.window = { dispatchEvent: () => true, CustomEvent: globalThis.CustomEvent }

const { KAMUS, bacaBahasaAktif, simpanBahasa, t } = await import('./i18n.js')

const keysId = Object.keys(KAMUS.id).sort()
const keysEn = Object.keys(KAMUS.en).sort()
assert.deepEqual(keysEn, keysId, 'Kamus EN dan ID harus memiliki pasangan kunci yang 100% identik')

for (const k of keysId) {
  assert.ok(String(KAMUS.id[k]).trim().length > 0, `Kunci id.${k} tidak boleh kosong`)
  assert.ok(String(KAMUS.en[k]).trim().length > 0, `Kunci en.${k} tidak boleh kosong`)
}

simpanBahasa('en')
assert.equal(bacaBahasaAktif(), 'en')
assert.equal(t('nav_transaksi'), 'Transactions')
assert.equal(t('nav_rekening'), 'Accounts')
assert.equal(t('onboard_tetapkan', { currency: 'USD' }), 'Use USD as Recording Currency')

simpanBahasa('id')
assert.equal(bacaBahasaAktif(), 'id')
assert.equal(t('nav_transaksi'), 'Transaksi')
assert.equal(t('onboard_tetapkan', { currency: 'IDR' }), 'Gunakan IDR sebagai Mata Uang Pencatatan')
assert.equal(t('nav_budget'), 'Anggaran')
assert.equal(t('nav_rekening'), 'Rekening')
assert.equal(t('backup_restore'), 'Cadangan & Pulihkan')
assert.equal(t('terima_pelunasan'), 'Terima Pelunasan')

// Kunci baru untuk layar utama — pastikan terjemahan & interpolasinya nyata.
assert.equal(t('ringkasan'), 'Ringkasan')
assert.equal(t('belum_ada_transaksi'), 'Belum Ada Transaksi')
assert.equal(t('filter_hari'), 'Hari Ini')
assert.equal(t('bulan_08'), 'Agustus')
assert.equal(t('tempat_tidak_ada'), 'tempat_tidak_ada') // fallback kunci tak dikenal

simpanBahasa('en')
assert.equal(t('ringkasan'), 'Summary')
assert.equal(t('belum_ada_transaksi'), 'No Transactions Yet')
assert.equal(t('filter_hari'), 'Today')
assert.equal(t('bulan_08'), 'August')
assert.equal(t('streak_label'), 'Recording Streak')
assert.equal(t('rekening'), 'Accounts')
assert.equal(t('dipilih', { n: 3 }), '3 selected')
assert.equal(t('halaman', { page: 2, total: 7 }), 'Page 2/7')
assert.equal(t('filter_rentang_range', { start: '2026-01-01', end: '2026-01-31' }), '2026-01-01 to 2026-01-31')
assert.equal(t('budget_hampir_limit', { nama: 'Makan', persen: 85 }), 'Makan is nearing its limit (85%)')
assert.equal(t('mutasi_ringkas', { n: 4, masuk: 'Rp1', keluar: 'Rp2' }), '4 entries · in Rp1 · out Rp2')
assert.equal(t('periode_tahun', { tahun: 2026 }), 'Year 2026')
assert.equal(t('bulan_singkat_08'), 'Aug')
assert.equal(t('jatuh_tempo_tanggal', { tanggal: '12 Nov 2026' }), 'Due 12 Nov 2026')
assert.equal(t('lunas_badge'), '— PAID OFF ✓')

simpanBahasa('id')
assert.equal(t('jatuh_tempo_tanggal', { tanggal: '12 Nov 2026' }), 'Jatuh tempo 12 Nov 2026')
assert.equal(t('lunas_badge'), '— LUNAS ✓')
assert.equal(t('tips_1').length > 0, true)

// Regresi 11 Des 2026: mode Inggris tidak boleh bocor Bahasa Indonesia.
// Nilai identik hanya istilah yang memang sama di kedua bahasa.
const IDENTIK_SAH = new Set(['pola_pilih_pin','surplus','tipe_ewallet','bulan_04','bulan_09','bulan_11','bulan_singkat_01','bulan_singkat_02','bulan_singkat_03','bulan_singkat_04','bulan_singkat_06','bulan_singkat_07','bulan_singkat_09','bulan_singkat_11','edit_utang_nama_aria','total_tipe','total','konflik_data','ocr_total','toast_judul_info','rincian_status','rincian_tenor','rincian_tenor_contoh'])
const identik = keysId.filter((k) => KAMUS.id[k] === KAMUS.en[k] && !IDENTIK_SAH.has(k))
assert.deepEqual(identik, [], `Nilai EN masih identik dengan ID: ${identik.join(', ')}`)
// Kata khas Indonesia tidak boleh ada di nilai EN (placeholder dan nama
// lembar kontrak berkas dikecualikan). Frasa konfirmasi hapus tidak lagi
// dikecualikan: sejak migrasi 0040 frasanya 'DELETE ALL DATA' dan
// masuk kamus hanya lewat interpolasi {kata}, bukan teks kamus.
const KATA_ID = /\b(belum|sudah|tidak|silakan|rekening|utang|piutang|cicilan|pengeluaran|pemasukan|anggaran|berkas|cadangan|pulihkan|hapus|tambah|simpan|tutup|batal|pilih|wajib|harus|gagal|berhasil|memuat|luring|daring|riwayat|perubahan|terakhir|keterangan|jatuh tempo|sumber dana|mata uang|kata sandi|selamat datang|perangkat|koneksi|jaringan|unduh|pindai|struk|saldo|kategori|transaksi|nominal|tanggal|bulan|tahun|semua|kembali|sekarang|kemarin|catatan|pembayaran|lunas)\b/i
const bocor = []
for (const [k, v] of Object.entries(KAMUS.en)) {
  const bersih = String(v).replace(/\{[^}]+\}/g, ' ')
    .replace(/Akun, Kategori, Transaksi, Utang, PembayaranUtang, Budget, MutasiLog/g, '')
  if (KATA_ID.test(bersih)) bocor.push(`${k}: ${v}`)
}
assert.deepEqual(bocor, [], `Bahasa Indonesia bocor ke kamus EN:\n${bocor.join('\n')}`)

console.log(`i18n.test: OK (${keysId.length} kunci terverifikasi untuk id & en)`)

