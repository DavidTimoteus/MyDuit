// Uji prefill form utang/cicilan & modal bayar — tanpa login (renderToString).
//
// Yang dikunci di sini: saat modal DIBUKA (mount, karena `key` di UtangView
// berubah), form WAJIB terisi dari data edit/bayar yang dikirim. Regresi
// d946fc6 menambahkan `key` pada pemanggilan modal: instance React jadi
// baru setiap kali dibuka, padahal isi form di-reset lewat pembanding
// `kunci !== kunciLama` yang di-render-phase TIDAK PERNAH jalan saat mount
// (useState(kunci) == kunci pada render pertama). Hasilnya: form edit
// terbuka KOSONG.
//
// Jalankan: node src/features/utang/prefill.test.mjs
import { createElement as h } from 'react'
import { renderToString } from 'react-dom/server'
import { formatRibuanInput } from '../../lib/format.js'
import { BayarUtangModal, FormUtangModal } from './UtangModals.jsx'
import { filterDanUrutUtang, hitungRingkasanUtang, KartuUtang, perkayaUtangList, selisihHari } from './UtangView.jsx'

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

// ===== 1. Edit cicilan =====
const cicilan = {
  id: 'u1',
  namaPihak: 'Kredit Motor',
  deskripsi: 'ADPM Januari',
  total: 12000000,
  sisa: 9000000,
  tipe: 'Cicilan',
  cicilanPerBulan: 1000000,
  tglJatuhTempo: '2026-12-01',
  status: 'Belum Lunas',
}

const htmlEdit = renderToString(
  h(FormUtangModal, { open: true, edit: cicilan, mode: 'cicilan', uid: 'u1', onClose: () => {} }),
)

cek('edit cicilan: judul "Edit Utang"', htmlEdit, 'Edit Utang')
cek('edit cicilan: nama pihak terisi', htmlEdit, `value="${cicilan.namaPihak}"`)
cek('edit cicilan: total terisi', htmlEdit, `value="${formatRibuanInput(String(cicilan.total))}"`)
cek('edit cicilan: cicilan/bulan terisi', htmlEdit, `value="${formatRibuanInput(String(cicilan.cicilanPerBulan))}"`)
cek('edit cicilan: catatan terisi', htmlEdit, `value="${cicilan.deskripsi}"`)
cek('edit cicilan: tipe terpilih Cicilan', htmlEdit, 'font-medium text-slate-800">Cicilan</span>')

// ===== 2. Tambah cicilan lewat Aksi Cepat (mode="cicilan", tanpa edit) =====
const htmlTambah = renderToString(
  h(FormUtangModal, { open: true, edit: null, mode: 'cicilan', uid: 'u1', onClose: () => {} }),
)

cek('tambah cicilan: tipe default Cicilan (bukan Utang)', htmlTambah, 'Cicilan')

// ===== 3. Lunasin (modal bayar) =====
const akunList = [
  { id: 'a1', nama: 'Tunai', saldo: 500000 },
  { id: 'a2', nama: 'BCA', saldo: 1000000 },
]
const htmlBayar = renderToString(
  h(BayarUtangModal, {
    open: true,
    onClose: () => {},
    uid: 'u1',
    utang: cicilan,
    akunList,
    lunasin: true,
  }),
)

cek('lunasin: nominal default = sisa', htmlBayar, `value="${formatRibuanInput(String(cicilan.sisa))}"`)
cek('lunasin: tanpa label saldo kurang', htmlBayar, (x) => !x.includes('saldo kurang'))
cek('lunasin: pratinjau "LUNAS" muncul', htmlBayar, 'LUNAS')

// ===== 4. Bayar (tanpa lunasin): nominal default = cicilan/bulan =====
const htmlBayarCicilan = renderToString(
  h(BayarUtangModal, {
    open: true,
    onClose: () => {},
    uid: 'u1',
    utang: cicilan,
    akunList,
    lunasin: false,
  }),
)

cek('bayar cicilan: nominal default = cicilan/bulan', htmlBayarCicilan, `value="${formatRibuanInput(String(cicilan.cicilanPerBulan))}"`)

// ===== 5. Uji selisihHari Cicilan: sudah bayar bulan ini vs tunggakan bulan lalu =====
const nowNov = new Date('2026-11-10T00:00:00')
// Cicilan dibuat September (tgl 15), sudah dibayar bulan November -> tempo berikutnya 15 Desember (+35 hari)
const hariSudahBayar = selisihHari('2026-09-15', 'Cicilan', '2026-11-05', nowNov)
cek('cicilan sudah bayar bulan ini: jatuh tempo bergeser ke bulan depan (>0 hari)', '', () => hariSudahBayar === 35)

// Cicilan dibuat September (tgl 15), belum pernah dibayar -> tetap terdeteksi terlambat di bulan November (<0 hari)
const hariTunggak = selisihHari('2026-09-15', 'Cicilan', '', nowNov)
cek('cicilan belum pernah dibayar sejak bulan lalu: tetap terlambat (<0 hari)', '', () => hariTunggak < 0)

// ===== 6. Pre-komputasi O(N) Utang & Cicilan (anti-lag sort & render) =====
const rawUtang = [
  { id: 'u-lunas', namaPihak: 'Lunas', total: 1000000, sisa: 0, status: 'Lunas', tipe: 'Utang', tglJatuhTempo: '2026-10-01' },
  { id: 'u-telat', namaPihak: 'Telat', total: 1000000, sisa: 500000, status: 'Belum Lunas', tipe: 'Utang', tglJatuhTempo: '2026-11-05' },
  { id: 'u-dekat', namaPihak: 'Dekat', total: 2000000, sisa: 1000000, status: 'Belum Lunas', tipe: 'Utang', tglJatuhTempo: '2026-11-15' },
]
const enrichedUtang = perkayaUtangList(rawUtang, nowNov)
cek('perkayaUtangList membekali _lunas, _hari, dan _jatuh tanpa mutasi input', '', () => (
  enrichedUtang.length === 3 &&
  enrichedUtang[0]._lunas === true &&
  enrichedUtang[1]._hari === -5 &&
  enrichedUtang[2]._hari === 5 &&
  enrichedUtang[1]._jatuh?.teks?.includes('Telat') &&
  rawUtang[1]._hari === undefined
))
const urutAktif = filterDanUrutUtang(enrichedUtang, 'semua')
cek('filterDanUrutUtang menempatkan Telat lebih dulu, lalu Dekat, lalu Lunas paling akhir', '', () => (
  urutAktif.map((u) => u.id).join(',') === 'u-telat,u-dekat,u-lunas'
))
const enrichedPiutang = perkayaUtangList([
  { id: 'p1', namaPihak: 'Teman', total: 500000, sisa: 500000, status: 'Belum Lunas', tipe: 'Utang', arah: 'piutang', tglJatuhTempo: '2026-12-01' },
  { id: 'u1', namaPihak: 'Bank', total: 500000, sisa: 500000, status: 'Belum Lunas', tipe: 'Utang', tglJatuhTempo: '2026-12-01' },
], nowNov)
cek('filter piutang hanya piutang, filter utang hanya utang (data lama tanpa arah = utang)', '', () => (
  filterDanUrutUtang(enrichedPiutang, 'piutang').map((u) => u.id).join(',') === 'p1' &&
  filterDanUrutUtang(enrichedPiutang, 'utang').map((u) => u.id).join(',') === 'u1'
))
cek('sembunyikan lunas: Semua menyembunyikan, filter Lunas tetap menampilkan', '', () => (
  filterDanUrutUtang(enrichedUtang, 'semua', true).map((u) => u.id).join(',') === 'u-telat,u-dekat' &&
  filterDanUrutUtang(enrichedUtang, 'lunas', true).map((u) => u.id).join(',') === 'u-lunas' &&
  filterDanUrutUtang(enrichedUtang, 'semua', false).length === 3
))
const hanyaTelat = filterDanUrutUtang(enrichedUtang, 'terlambat')
cek('filterDanUrutUtang terlambat hanya menyertakan tagihan belum lunas dengan _hari < 0', '', () => (
  hanyaTelat.length === 1 && hanyaTelat[0].id === 'u-telat'
))

// ===== 7. Bayar cicilan 2x bulan ini: bulan ini + depan lunas =====
const nowDes = new Date('2026-12-08T00:00:00')
const [cicilanMuka] = perkayaUtangList([{
  id: 'u-muka', namaPihak: 'Kredit', total: 12000000, sisa: 10000000,
  status: 'Belum Lunas', tipe: 'Cicilan', cicilanPerBulan: 1000000,
  tglJatuhTempo: '2026-12-15', terakhirBayar: '2026-12-08',
  _pembayaran: [
    { utangId: 'u-muka', tanggal: '2026-12-01', jumlah: 1000000, deleted: false },
    { utangId: 'u-muka', tanggal: '2026-12-08', jumlah: 1000000, deleted: false },
  ],
}], nowDes)
cek('bayar 2x bulan ini: tempo berikutnya Februari (69 hari)', '', () => cicilanMuka._hari === 69)
cek('bayar 2x bulan ini: label lunas s.d. Januari', cicilanMuka._jatuh?.teks || '', 'Lunas s.d. 2027-01')

// ===== 8. Piutang tidak mencemari ringkasan utang + label kartu/modal benar =====
const campuran = perkayaUtangList([
  { id:'u9', namaPihak:'Bank', total:1000000, sisa:800000, status:'Belum Lunas', tipe:'Cicilan', cicilanPerBulan:200000, tglJatuhTempo:'2026-12-20' },
  { id:'p9', namaPihak:'Teman', total:500000, sisa:500000, status:'Belum Lunas', tipe:'Utang', arah:'piutang', tglJatuhTempo:'2026-12-10' },
  { id:'p10', namaPihak:'Selesai', total:300000, sisa:0, status:'Lunas', tipe:'Utang', arah:'piutang', tglJatuhTempo:'2026-11-10' },
], nowNov)
const ring = hitungRingkasanUtang(campuran)
cek('ringkasan total utang hanya arah utang', '', () => ring.totalSisa===800000 && ring.aktifCount===1 && ring.lunasCount===0 && ring.cicilanAktif===1)
cek('ringkasan piutang terpisah', '', () => ring.piutangSisa===500000 && ring.piutangAktifCount===1 && ring.piutangLunasCount===1)
cek('jatuh tempo panel hanya utang', '', () => ring.jatuhTempo.length===1 && ring.jatuhTempo[0].id==='u9')
const htmlKartuPiutang = renderToString(h(KartuUtang,{t:campuran[1]}))
cek('kartu piutang berlabel Piutang + Sisa piutang + Terima', htmlKartuPiutang, () => htmlKartuPiutang.includes('Piutang') && htmlKartuPiutang.includes('Sisa piutang') && htmlKartuPiutang.includes('Terima') && !htmlKartuPiutang.includes('Sisa utang'))
const htmlTerima = renderToString(h(BayarUtangModal,{open:true,onClose:()=>{},uid:'u1',utang:campuran[1],akunList,lunasin:false}))
cek('modal terima piutang bukan bayar utang', htmlTerima, () => htmlTerima.includes('Terima') && htmlTerima.includes('Nominal pembayaran diterima') && htmlTerima.includes('Rekening Tujuan') && !htmlTerima.includes('Nominal bayar'))
cek('kartu piutang Terima Pembayaran/Pelunasan, cicilan Bayar/Lunasi Cicilan', '', () => {
  const htmlKartuUtang = renderToString(h(KartuUtang,{t:campuran[0]}))
  return htmlKartuPiutang.includes('Terima Pembayaran') && htmlKartuPiutang.includes('Terima Pelunasan') && !htmlKartuPiutang.includes('Lunasin') && htmlKartuUtang.includes('Bayar Cicilan') && htmlKartuUtang.includes('Lunasi Cicilan')
})
cek('modal piutang memakai Terima Pelunasan di pintasan', htmlTerima, () => htmlTerima.includes('Terima Pembayaran') && htmlTerima.includes('Terima Pelunasan') && !htmlTerima.includes('Lunasin'))
const htmlTerimaLunas = renderToString(h(BayarUtangModal,{open:true,onClose:()=>{},uid:'u1',utang:campuran[1],akunList,lunasin:true}))
cek('modal terima pelunasan piutang memakai judul dan tombol jelas', htmlTerimaLunas, () => htmlTerimaLunas.includes('Terima Pelunasan — Teman') && htmlTerimaLunas.includes('Terima Pelunasan') && !htmlTerimaLunas.includes('Lunasin'))

// ===== 9. Piutang baru: sumber dana wajib + jatuh tempo opsional =====
const htmlTambahPiutang = renderToString(
  h(FormUtangModal, { open: true, edit: null, mode: 'piutang', uid: 'u1', akunList, onClose: () => {} }),
)
cek('tambah piutang: ada pilihan Sumber dana', htmlTambahPiutang, 'Sumber dana')
cek('tambah piutang: jatuh tempo berlabel opsional', htmlTambahPiutang, 'Jatuh tempo (opsional)')
cek('tambah piutang: jatuh tempo default kosong (placeholder Tanpa jatuh tempo)', htmlTambahPiutang, 'placeholder="Tanpa jatuh tempo"')
const htmlEditPiutang = renderToString(
  h(FormUtangModal, { open: true, edit: campuran[1], mode: 'piutang', uid: 'u1', akunList, onClose: () => {} }),
)
cek('edit piutang lama: tanpa Sumber dana (saldo tidak dipotong lagi)', htmlEditPiutang, (x) => !x.includes('Sumber dana'))
const [piutangTanpaTempo] = perkayaUtangList([
  { id: 'p-tanpa-tempo', namaPihak: 'Teman', total: 32000, sisa: 32000, status: 'Belum Lunas', tipe: 'Utang', arah: 'piutang', tglJatuhTempo: null },
], nowNov)
cek('piutang tanpa jatuh tempo: label Tanpa jatuh tempo, tidak terlambat', '', () => (
  piutangTanpaTempo._hari === null &&
  piutangTanpaTempo._jatuh?.teks === 'Tanpa jatuh tempo' &&
  filterDanUrutUtang([piutangTanpaTempo], 'terlambat').length === 0
))

console.log(`\n${galat.length ? 'GAGAL' : 'LULUS'}: ${total - galat.length}/${total} cek lolos`)
if (galat.length) throw new Error(`Prefill form utang/bayar gagal: ${galat.join(' | ')}`)
