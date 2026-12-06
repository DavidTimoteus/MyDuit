// Tes mask ketik jam (formatJamKetik) — murni, tanpa DOM.
import { formatJamKetik } from './jamKetik.js'

let lulus = 0
let gagal = 0
const cek = (nama, dapat, harap) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else {
    gagal++
    console.error(`GAGAL: ${nama}\n  dapat: ${JSON.stringify(dapat)}\n  harap: ${JSON.stringify(harap)}`)
  }
}

// Ketik berurutan "1430" (caret di ujung setiap langkah).
cek('ketik 1', formatJamKetik('1', 1), { nilai: '1', caret: 1 })
cek('ketik 14', formatJamKetik('14', 2), { nilai: '14', caret: 2 })
cek('ketik 143', formatJamKetik('143', 3), { nilai: '14:3', caret: 4 })
cek('ketik 1430', formatJamKetik('1430', 4), { nilai: '14:30', caret: 5 })
cek('ketik 2359', formatJamKetik('2359', 4), { nilai: '23:59', caret: 5 })

// Tempel.
cek('tempel 1430', formatJamKetik('1430', 4, 'insertFromPaste'), { nilai: '14:30', caret: 5 })
cek('tempel 1:30 -> di-nol-kan', formatJamKetik('1:30', 4, 'insertFromPaste'), { nilai: '01:30', caret: 5 })
cek('tempel 9:05 -> di-nol-kan', formatJamKetik('9:05', 4, 'insertFromPaste'), { nilai: '09:05', caret: 5 })
cek('tempel 14:30 utuh', formatJamKetik('14:30', 5, 'insertFromPaste'), { nilai: '14:30', caret: 5 })

// Ketik ":" sendiri setelah jam 1 digit -> di-nol-kan.
cek('ketik 1: -> 01:', formatJamKetik('1:', 2, 'insertText'), { nilai: '01:', caret: 3 })
cek('ketik 14: -> 14:', formatJamKetik('14:', 3, 'insertText'), { nilai: '14:', caret: 3 })

// Backspace tepat di belakang ":" TIDAK memakan digit.
cek('backspace di belakang ":"', formatJamKetik('1430', 2, 'deleteContentBackward'), { nilai: '14:30', caret: 2 })
// Backspace digit di ujung.
cek('backspace digit akhir', formatJamKetik('14:3', 4, 'deleteContentBackward'), { nilai: '14:3', caret: 4 })
// Backspace yang membuat jam jadi 1 digit TIDAK di-nol-kan.
cek('backspace 01:30 -> 1:30 tanpa nol', formatJamKetik('1:30', 1, 'deleteContentBackward'), { nilai: '13:0', caret: 1 })

// Hapus digit menit di tengah menggeser digit sisanya (perilaku mask standar).
cek('hapus digit menit 14:30 -> 14:0', formatJamKetik('14:0', 3, 'deleteContentBackward'), { nilai: '14:0', caret: 2 })

// Huruf diabaikan, digit ke-5 diabaikan.
cek('huruf diabaikan', formatJamKetik('14a30', 5), { nilai: '14:30', caret: 5 })
cek('digit ke-5 diabaikan', formatJamKetik('14305', 5), { nilai: '14:30', caret: 5 })

// Sisip digit di tengah (ketik "5" sesudah ":" di "14:30" -> "14:53").
cek('sisip digit di tengah', formatJamKetik('14:530', 4, 'insertText'), { nilai: '14:53', caret: 4 })

// Kosong / sebagian.
cek('kosong', formatJamKetik('', 0), { nilai: '', caret: 0 })
cek('satu digit', formatJamKetik('9', 1), { nilai: '9', caret: 1 })

console.log(`jamKetik: ${lulus} lulus, ${gagal} gagal`)
if (gagal > 0) process.exit(1)
