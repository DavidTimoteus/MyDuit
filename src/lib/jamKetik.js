// Mask ketik jam HH:MM untuk kolom teks pemilih jam (ClayTimeInput).
// Murni (tanpa DOM) supaya mudah diuji: diberi nilai kolom apa adanya,
// posisi caret, dan jenis edit (e.inputType), mengembalikan nilai
// terformat + posisi caret baru. Cerminan formatTanggalKetik.
//
// Perilaku:
//  - ketik angka rapat "1430" -> "14:30" (titik dua muncul sendiri
//    setelah digit ke-2);
//  - tempel/ketik ":" setelah jam 1 digit -> jam di-nol-kan:
//    "1:30" -> "01:30", "9:05" -> "09:05" (hanya saat ":" baru
//    disisip — bukan saat jam jadi 1 digit karena backspace);
//  - backspace tepat di belakang ":" TIDAK memakan digit: titik duanya
//    muncul lagi dari format ulang, caret berhenti sebelum titik dua itu
//    (backspace berikutnya baru menghapus digit);
//  - huruf diabaikan, digit dibatasi 4 (HHMM). Validasi rentang
//    (00-23:00-59) BUKAN tugas mask — dilakukan saat commit via jamValid.
export function formatJamKetik(nilaiBaru, posCaret, jenisInput = 'insertText') {
  const mentah = String(nilaiBaru || '')
  const pos = Math.max(0, Math.min(Number.isFinite(posCaret) ? posCaret : mentah.length, mentah.length))
  const segmen = mentah.split(':')
  let digit = (mentah.match(/\d/g) || []).join('').slice(0, 4)
  let digitSebelum = (mentah.slice(0, pos).match(/\d/g) || []).length

  // Jam 1 digit yang ditutup ":" oleh user -> beri nol di depan.
  // ("1:30" -> "01:30"; jam 2 digit tidak disentuh.)
  // Hanya untuk edit SISIP (ketik/tempel): bila jam jadi 1 digit karena
  // backspace ("01:30" -> "1:30"), JANGAN di-nol-kan — user memang menghapus.
  const sisip = String(jenisInput || '').startsWith('insert')
  if (sisip && segmen.length > 1 && segmen[0].replace(/\D/g, '').length === 1) {
    digit = `0${digit}`
    digitSebelum += 1
  }
  digit = digit.slice(0, 4)
  digitSebelum = Math.min(digitSebelum, digit.length)

  const adaTitikDua = segmen.length > 1
  let hasil = digit.slice(0, 2)
  if (digit.length > 2) {
    hasil += `:${digit.slice(2, 4)}`
  } else if (adaTitikDua) {
    hasil += ':'
  }

  // Caret: sesudah digit ke-digitSebelum, plus ":" yang dilewati.
  // Bila caret di ujung dan hasil diakhiri ":" yang baru diketik,
  // ikutkan ":" itu supaya caret tidak tertinggal di belakangnya.
  let caret = 0
  let hitung = 0
  for (const ch of hasil) {
    if (hitung >= digitSebelum) break
    caret++
    if (/\d/.test(ch)) hitung++
  }
  if (digitSebelum === digit.length && caret < hasil.length && hasil[caret] === ':') caret++
  return { nilai: hasil, caret }
}
