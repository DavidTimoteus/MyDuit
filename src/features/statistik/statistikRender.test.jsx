// Uji render StatistikView (Fase 4 re-audit R-03/R-04): kartu ringkasan
// benar-benar membawa kelas hero-* ke DOM dan labelnya tampil, tanpa warna
// teks arbitrer yang gagal kontras.
//
// RED yang disaksikan re-audit: HTML hasil renderToString(StatistikView)
// mengandung 0 kemunculan `hero-` (prop `cls` tidak pernah dipakai definisi
// SummaryCard) — lihat reaudit-ui.md R-03.
//
// Jalankan: node src/features/statistik/statistikRender.test.mjs
import { createElement as h } from 'react'
import { renderToString } from 'react-dom/server'
import StatistikView from './StatistikView.jsx'
import AnalisisKeuanganPanel from './AnalisisKeuanganPanel.jsx'
import { readFileSync } from 'node:fs'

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

const user = { uid: 'u1', displayName: 'Penguji', email: 'uji@contoh.id', photoURL: null }
const html = renderToString(h(StatistikView, { user }))

cek('kartu pemasukan membawa kelas hero-primary', html, 'hero-primary')
cek('kartu pengeluaran membawa kelas hero-danger', html, 'hero-danger')
cek('kartu saldo bersih membawa kelas hero-blue', html, 'hero-blue')
cek('tepat 3 kartu hero ter-render', html, (s) => (s.match(/hero-(primary|danger|blue)/g) ?? []).length === 3)
cek('label "Pemasukan" tampil', html, 'Pemasukan')
cek('label "Pengeluaran" tampil', html, 'Pengeluaran')
cek('label "Saldo Bersih" tampil', html, 'Saldo Bersih')
cek(
  'tidak ada kelas teks arbitrer yang gagal kontras di output render',
  html,
  (s) =>
    !s.includes('text-[#36AE7C]') && !s.includes('text-[#EB5353]') && !s.includes('text-[#187498]'),
)
cek('kartu memakai token teks yang lolos kontras (bukan hex mentah)', html, (s) =>
  s.includes('text-primary') && s.includes('text-danger') && s.includes('text-info'),
)
// Fase 6 (G01): grafik canvas punya alternatif teks — tabel sr-only dengan
// data yang sama + canvas berlabel role=img.
cek('canvas grafik berlabel role=img', html, (s) => s.includes('role="img"'))
// Kartu "Cek pengeluaran kata kunci" (29 Nov 2026, opsi A): dirender
// sebagai komponen asli — judul, input, dan petunjuknya tampil.
cek('kartu cek kata kunci ter-render (judul)', html, 'Cek Pengeluaran Kata Kunci')
cek('input kata kunci ter-render', html, 'id="cek-kata-kunci"')
cek('petunjuk kata kunci tampil', html, 'Ketik kata kunci untuk melihat totalnya.')
// Rekening dipilih lewat dropdown ClaySelect (29 Nov 2026): trigger
// menampilkan label terpilih ("Semua rekening"), daftar opsi baru
// muncul saat dibuka — jadi teksnya tetap ada di HTML render.
cek('dropdown rekening ter-render', html, 'id="cek-kata-kunci-rekening"')
cek('dropdown rekening menampilkan "Semua rekening"', html, 'Semua rekening')
cek(
  'tabel alternatif grafik ter-render (sr-only, berisi kolom Pemasukan)',
  html,
  (s) => s.includes('<table class="sr-only"') && s.includes('Pemasukan') && s.includes('<th scope="row">'),
)

// F-12: banner belum-sync di statistik (mode Supabase). Effect tidak jalan
// di renderToString, jadi kontrak sumber + kunci i18n yang dijaga di sini;
// logika angkanya sudah diuji di laporan.test (ringkasBelumSync).
const sumberStatistik = readFileSync('src/features/statistik/StatistikView.jsx', 'utf8')
const sumberI18n = readFileSync('src/lib/i18n.js', 'utf8')
cek('statistik cek statusBelumSync per uid mode supabase', sumberStatistik,
  (s) => s.includes('statusBelumSync(uid)') && s.includes('konfigurasiSupabase().aktif'))
cek('banner belum-sync statistik role=alert', sumberStatistik,
  (s) => s.includes('role="alert"') && s.includes("tr('statistik_belum_sync'"))
cek('kunci i18n statistik_belum_sync ID+EN', sumberI18n,
  (s) => (s.match(/statistik_belum_sync:/g) ?? []).length === 2)
cek('kunci i18n statistik_sync_gagal_periksa ID+EN', sumberI18n,
  (s) => (s.match(/statistik_sync_gagal_periksa:/g) ?? []).length === 2)

// Paket analisis 12 Des 2026: empat kelompok kartu + label edukasi tampil,
// tanpa badge vonis.
cek('panel analisis ter-render', html, 'data-analisis-keuangan="1"')
cek('kartu Posisi tampil', html, 'data-analisis-kartu="posisi"')
cek('kartu Arus Kas tampil', html, 'data-analisis-kartu="arus"')
cek('kartu Ketahanan tampil', html, 'data-analisis-kartu="ketahanan"')
cek('kartu Beban Utang tampil', html, 'data-analisis-kartu="beban"')
cek('judul awam empat kartu tampil', html, (s) => ['Uangku sekarang berapa?','Nabungku berapa?','Kalau berhenti kerja, bertahan berapa lama?','Tagihan bulan depan berapa?'].every((j)=>s.includes(j)))
cek('tidak ada badge vonis Hebat/Boros', html, (s) => !s.includes('>Hebat<') && !s.includes('>Boros<'))

// Rapikan daftar temuan 12 Des 2026: hierarki tipografi per jenis temuan
// (ikon + label uppercase + angka kunci mono), bukan baris info seragam.
const sumberAturan = readFileSync('src/features/statistik/_aturan.js', 'utf8')
cek('temuan membawa jenis+angka+nada dari mesin aturan', sumberAturan,
  (s) => s.includes("jenis: 'saldo'") && s.includes("jenis: 'proyeksi'") && s.includes("nada: 'negatif'"))
cek('daftar temuan kartu ringan per jenis, bukan ikon info seragam', sumberStatistik,
  (s) => s.includes('TEMUAN_GAYA') && s.includes('analisis_label_') && s.includes('lg:grid-cols-2'))
cek('kunci label temuan ID+EN lengkap', sumberI18n,
  (s) => ['saldo', 'rasio', 'tren', 'kategori', 'rata', 'proyeksi', 'puncak', 'info']
    .every((j) => (s.match(new RegExp(`analisis_label_${j}:`, 'g')) ?? []).length === 2))

// Beban Utang jatuh tempo: contoh cicilan bulan depan 230rb (sudah bayar
// bulan ini) + utang 70rb jatuh tempo bulan depan -> beban bulan depan
// tampil di badan kartu ID+EN, persen bulan ini 0,0% (70rb tidak masuk).
{
  const kini = new Date()
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const transaksi = [1, 2, 3].map((n) => ({
    jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 1000000,
    tanggal: iso(new Date(kini.getFullYear(), kini.getMonth() - n, 1)),
  }))
  const utangList = [
    { id: 'u1', namaPihak: 'Cicilan Barang', sisa: 460000, tipe: 'Cicilan', cicilanPerBulan: 230000, tglJatuhTempo: iso(kini), terakhirBayar: iso(kini) },
    { id: 'u2', namaPihak: 'Utang Teman', sisa: 70000, tipe: 'Utang', tglJatuhTempo: iso(new Date(kini.getFullYear(), kini.getMonth() + 1, 10)) },
  ]
  const kategoriList = [{ id: 'kGaji', nama: 'Gaji', jenis: 'pemasukan' }]
  const renderPanel = (bahasa) => {
    globalThis.localStorage = {
      getItem: (k) => (k === 'myduit:bahasa' ? bahasa : null),
      setItem: () => {},
      removeItem: () => {},
    }
    return renderToString(h(AnalisisKeuanganPanel, {
      uid: 'u1', transaksi, akunList: [], utangList, kategoriList,
    }))
  }
  const htmlId = renderPanel('id')
  cek('tagihan ID: judul awam tampil', htmlId, 'Tagihan bulan depan berapa?')
  cek('tagihan ID: angka utama 300rb bulan depan', htmlId, (s) => /300[.,]000/.test(s))
  cek('tagihan ID: persen menyusul 30,0% pemasukan', htmlId, '30,0%')
  const htmlEn = renderPanel('en')
  cek('tagihan EN: judul awam tampil', htmlEn, 'How much is due next month?')
  cek('tagihan EN: persen menyusul tampil', htmlEn, 'of average monthly income')
  delete globalThis.localStorage
  cek('kunci i18n beban bulan ini/depan ID+EN lengkap', sumberI18n,
    (s) => ['cicilan_bulan_ini_label', 'utang_jatuh_tempo_bulan_ini_label', 'beban_bulan_ini_label',
      'cicilan_bulan_depan_label', 'utang_jatuh_tempo_bulan_depan_label', 'beban_bulan_depan_label',
      'utang_belum_terjadwal_detail']
      .every((k) => (s.match(new RegExp(`${k}:`, 'g')) ?? []).length === 2))
}

console.log(`\n${galat.length ? 'GAGAL' : 'LULUS'}: ${total - galat.length}/${total} cek lolos`)
if (galat.length) throw new Error(`Render StatistikView gagal: ${galat.join(' | ')}`)
console.log(`statistikRender: OK (${total} kasus lulus)`)
