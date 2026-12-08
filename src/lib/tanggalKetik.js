// Mask ketik tanggal dd/mm/yyyy untuk kolom teks flatpickr (altInput).
// Murni (tanpa DOM) supaya mudah diuji: diberi nilai kolom apa adanya,
// posisi caret, dan jenis edit (e.inputType), mengembalikan nilai
// terformat + posisi caret baru.
//
// Perilaku:
//  - ketik angka rapat "01122026" -> "01/12/2026" (garis miring muncul
//    sendiri setelah digit ke-2 dan ke-4);
//  - ketik "/" sendiri setelah segmen 1 digit -> segmen di-nol-kan:
//    "1/" -> "01/", "01/2/" -> "01/02/" (hanya saat "/" baru diketik /
//    ditempel — bukan saat segmen jadi 1 digit karena backspace);
//  - backspace tepat di belakang "/" TIDAK memakan digit: garisnya
//    muncul lagi dari format ulang, caret berhenti sebelum garis itu
//    (backspace berikutnya baru menghapus digit);
//  - huruf diabaikan, digit dibatasi 8 (ddmmyyyy).
export function formatTanggalKetik(nilaiBaru, posCaret, jenisInput = 'insertText') {
  const mentah = String(nilaiBaru || '')
  const pos = Math.max(0, Math.min(Number.isFinite(posCaret) ? posCaret : mentah.length, mentah.length))
  const segmen = mentah.split('/')
  let digit = (mentah.match(/\d/g) || []).join('').slice(0, 8)
  let digitSebelum = (mentah.slice(0, pos).match(/\d/g) || []).length

  // Segmen 1 digit yang ditutup "/" oleh user -> beri nol di depan.
  // ("1/" -> "01/", "01/2/" -> "01/02/"; segmen 2 digit tidak disentuh.)
  // Hanya untuk edit SISIP (ketik/tempel): bila segmen jadi 1 digit karena
  // backspace ("01" -> "0"), JANGAN di-nol-kan — user memang menghapus.
  const sisip = String(jenisInput || '').startsWith('insert')
  if (sisip && segmen.length > 1 && segmen[0].replace(/\D/g, '').length === 1) {
    digit = `0${digit}`
    digitSebelum += 1
  }
  if (sisip && segmen.length > 2 && segmen[1].replace(/\D/g, '').length === 1) {
    digit = `${digit.slice(0, 2)}0${digit.slice(2)}`
    digitSebelum += 1
  }
  digit = digit.slice(0, 8)
  digitSebelum = Math.min(digitSebelum, digit.length)

  const adaGarisHari = segmen.length > 1
  const adaGarisBulan = segmen.length > 2
  let hasil = digit.slice(0, 2)
  if (digit.length > 2) {
    hasil += `/${digit.slice(2, 4)}`
    if (digit.length > 4) hasil += `/${digit.slice(4, 8)}`
    else if (digit.length === 4 && adaGarisBulan) hasil += '/'
  } else if (adaGarisHari) {
    hasil += '/'
  }

  // Caret: sesudah digit ke-digitSebelum, plus garis yang dilewati.
  // Bila caret di ujung dan hasil diakhiri "/" yang baru diketik,
  // ikutkan "/" itu supaya caret tidak tertinggal di belakangnya.
  let caret = 0
  let hitung = 0
  for (const ch of hasil) {
    if (hitung >= digitSebelum) break
    caret++
    if (/\d/.test(ch)) hitung++
  }
  if (digitSebelum === digit.length && caret < hasil.length && hasil[caret] === '/') caret++
  return { nilai: hasil, caret }
}
