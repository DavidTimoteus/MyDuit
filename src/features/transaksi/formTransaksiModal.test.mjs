// Kontrak sumber: wiring R-04 re-audit di FormTransaksiModal.jsx.
// Edit tanpa ubah angka harus menyimpan jumlah basis asli (bukan hasil
// round-trip tampil -> basis). Logika keputusannya diuji angka-demi-angka di
// kurs.test.mjs (jumlahSimpanDariTampil); file ini mengunci pemakaiannya
// di modal, karena renderToString tidak bisa menekan tombol simpan.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./FormTransaksiModal.jsx', import.meta.url), 'utf8')

let lulus = 0
function cek(nama, kondisi) {
  assert.ok(kondisi, nama)
  lulus++
  console.log(`  ok - ${nama}`)
}

cek('modal mengimpor jumlahSimpanDariTampil', src.includes('jumlahSimpanDariTampil'))
cek('submit memakai jumlahSimpanDariTampil (bukan konversiKeBasis langsung untuk teks)', src.includes('n = jumlahSimpanDariTampil(jumlah,'))
cek('submit mengirim jumlahBasisAsli dari sumber', src.includes('jumlahBasisAsli: mode === \'edit\' ? sumber?.jumlah : null'))
cek('submit mengirim teksAwalTampil dari ref', src.includes('teksAwalTampil: jumlahAwalTampilRef.current'))
cek('ref teks awal diisi saat modal dibuka (edit/salin)', src.includes('jumlahAwalTampilRef.current = formatInputTampil(sumber.jumlah'))
cek('ref teks awal dikosongkan untuk transaksi baru', src.includes("jumlahAwalTampilRef.current = ''"))
cek('jalur kalkulator tetap konversi langsung (bukan lewat helper)', src.includes('n = konversiKeBasis(hasilTampil,'))

// Kontrak P7 (audit struk digital 7 Des 2026): chip kandidat nominal +
// anti-duplikat refStruk. Pola berkas ini: kunci lewat string sumber,
// karena renderToString tidak bisa menekan tombol simpan.
cek('modal mengimpor cariTransaksiByRefStruk', src.includes('cariTransaksiByRefStruk'))
cek('scan mengisi kandidatTotal + refStruk', src.includes('setKandidatTotal(Array.isArray(hasil.kandidat)') && src.includes("setRefStruk(hasil.nomorReferensi || '')"))
cek('chip kandidat dirender bila lebih dari satu', src.includes('kandidatTotal.length > 1'))
cek('chip memakai formatInputTampil saat diketuk', src.includes('setJumlah(formatInputTampil(k.nilai))'))
cek('chip menandai harga coret', src.includes("k.coret ? tr('harga_coret') : k.label"))
cek('submit mengecek duplikat sebelum simpan optimis', src.includes('await cariTransaksiByRefStruk(uid, refStruk,'))
cek('duplikat membatalkan submit + kembalikan guard', src.includes('submittedRef.current = false') && src.includes('setDuplikatInfo(duplikat)'))
cek('peringatan duplikat punya tombol tetap simpan', src.includes("tr('tetap_simpan')"))
cek('optTx menyimpan refStruk', src.includes('...(refStruk ? { refStruk } : {})'))
cek('data latar menyimpan refStruk', src.includes("refStruk: refStruk || ''"))

console.log(`formTransaksiModal: ${lulus} cek lulus`)
