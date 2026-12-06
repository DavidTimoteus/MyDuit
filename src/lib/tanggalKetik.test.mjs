// Uji mask ketik tanggal: ketik "01122026" harus tampil "01/12/2026".
import assert from 'node:assert/strict'
import { formatTanggalKetik } from './tanggalKetik.js'

let lulus = 0
function cek(nama, kondisi) {
  assert.ok(kondisi, nama)
  lulus++
  console.log(`  ok - ${nama}`)
}
function sama(nama, hasil, nilai, caret) {
  cek(nama, hasil.nilai === nilai && hasil.caret === caret)
}

// Ketik angka rapat berurutan (aliran utama yang diminta Boss).
sama('ketik 0', formatTanggalKetik('0', 1), '0', 1)
sama('ketik 01', formatTanggalKetik('01', 2), '01', 2)
sama('ketik 011 -> 01/1', formatTanggalKetik('011', 3), '01/1', 4)
sama('ketik 0112 -> 01/12', formatTanggalKetik('0112', 4), '01/12', 5)
sama('ketik 01122 -> 01/12/2', formatTanggalKetik('01122', 5), '01/12/2', 7)
sama('ketik 01122026 -> 01/12/2026', formatTanggalKetik('01122026', 8), '01/12/2026', 10)

// Ketik "/" sendiri: segmen 1 digit di-nol-kan.
sama('ketik 1/ -> 01/', formatTanggalKetik('1/', 2), '01/', 3)
sama('ketik 01/2/ -> 01/02/', formatTanggalKetik('01/2/', 5), '01/02/', 6)
sama('ketik 1/2/2026 -> 01/02/2026', formatTanggalKetik('1/2/2026', 8), '01/02/2026', 10)

// Tempel (paste).
sama('tempel 01122026', formatTanggalKetik('01122026', 8, 'insertFromPaste'), '01/12/2026', 10)
sama('tempel 01/12/2026 tetap', formatTanggalKetik('01/12/2026', 10, 'insertFromPaste'), '01/12/2026', 10)
sama('tempel 1/12/2026 -> 01/12/2026', formatTanggalKetik('1/12/2026', 9, 'insertFromPaste'), '01/12/2026', 10)

// Backspace pada "/" tidak memakan digit.
sama('backspace di belakang / tengah', formatTanggalKetik('05/122026', 5, 'deleteContentBackward'), '05/12/2026', 5)
sama('backspace di belakang / akhir', formatTanggalKetik('01', 2, 'deleteContentBackward'), '01', 2)
// Backspace digit biasa.
sama('backspace digit tahun', formatTanggalKetik('01/12/202', 9, 'deleteContentBackward'), '01/12/202', 9)
// Hapus digit di tengah menggeser digit sisanya ke kiri (perilaku mask
// standar): "01" kehilangan "1" -> digit bulan naik jadi hari.
sama('backspace digit hari menggeser', formatTanggalKetik('0/12/2026', 1, 'deleteContentBackward'), '01/22/026', 1)

// Huruf diabaikan, digit dibatasi 8.
sama('huruf diabaikan', formatTanggalKetik('01a12', 5), '01/12', 5)
sama('digit ke-9 diabaikan', formatTanggalKetik('01/12/20265', 11), '01/12/2026', 10)

// Sisip di tengah menggeser (perilaku mask standar).
sama('sisip digit di tengah', formatTanggalKetik('013/12/2026', 3), '01/31/2202', 4)

// Kosong dan parsial.
sama('kosong', formatTanggalKetik('', 0), '', 0)
sama('satu digit', formatTanggalKetik('1', 1), '1', 1)
sama('tahun parsial', formatTanggalKetik('01/12/20', 8), '01/12/20', 8)

console.log(`tanggalKetik: ${lulus} cek lulus`)
