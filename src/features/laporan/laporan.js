import { collection, getDocs, getDocsFromCache, orderBy, query, where } from 'firebase/firestore'
import { getFirebase } from '../../lib/firebase.js'
import { IS_DEMO_UID, MOCK_AKUN, MOCK_BUDGET, MOCK_KATEGORI, MOCK_PEMBAYARAN_UTANG, MOCK_TRANSAKSI, MOCK_UTANG } from '../../lib/mockData.js'
import { formatNominal, isoHariIni, konversiUntukTampil, tanggalTampil, uangAktif } from '../../lib/format.js'
import { ambilRasioKurs, bacaBasisMataUang, desimalMataUang, statusKurs } from '../../lib/kurs.js'
import { opsiDariUtang, selisihHari } from '../utang/cicilan.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'
import { barisKeAkun, barisKeBudget, barisKeKategori, barisKePembayaran, barisKeTransaksi, barisKeUtang } from '../../lib/supabaseDb.js'
import { ringkasBelumSync, statusBelumSync } from '../../lib/outbox.js'
import { t as tr } from '../../lib/i18n.js'

// Nama bulan dari kamus (bahasa aktif saat laporan dibuat), bukan daftar tetap.
const namaBulan = (i) => tr(`bulan_${String(i + 1).padStart(2, '0')}`)
const namaBulanSingkat = (i) => tr(`bulan_singkat_${String(i + 1).padStart(2, '0')}`)


// Fallback kategori internal ('Lainnya'/'Tanpa kategori') tetap kunci
// agregasi & pencocokan anggaran; hanya yang dicetak yang diterjemahkan.
function namaKategoriTampil(nama) {
  if (nama === 'Lainnya') return tr('lainnya')
  if (nama === 'Tanpa kategori') return tr('pdf_tanpa_kategori')
  return nama
}

// Font standar jsPDF (helvetica) hanya mendukung WinAnsi, jadi simbol seperti
// ₫/₱/฿/₹ tidak terender. Untuk simbol di luar WinAnsi pakai kode mata uang.
const SIMBOL_WINANSI = /^[\x20-\x7E£¥€]+$/
function simbolPdf() {
  const { currency, symbol } = uangAktif()
  return SIMBOL_WINANSI.test(symbol) ? symbol : `${currency} `
}

const rp = (n, kursSnapshot = null) => `${simbolPdf()}${formatNominal(n, { kursSnapshot })}`
const rpTampil = (nilaiTampil) => {
  const { currency, locale } = uangAktif()
  const v = Number(nilaiTampil) || 0
  const maksDes = desimalMataUang(currency)
  const dec = maksDes > 0 && Math.abs(v) > 0 && Math.abs(v) < 0.01 ? 4 : maksDes
  return `${simbolPdf()}${v.toLocaleString(locale, { maximumFractionDigits: dec })}`
}
// Helper tanggal diekspor (Fase 6) supaya bisa diuji langsung — sebelumnya
// laporan.js 547 baris tanpa satu pun tes.
export const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`

// Palet laporan profesional (RGB untuk jsPDF).
// Sengaja netral: satu warna aksen + tinta gelap + abu redup. Laporan keuangan
// yang baik dibaca seperti dokumen, bukan poster — jadi hindari blok warna
// jenuh dan banyak aksen berbeda.
const C = {
  aksen: [54, 174, 124],      // hijau tua tenang untuk wordmark & judul section
  tinta: [24, 30, 38],      // teks utama
  redup: [112, 122, 134],   // label & teks sekunder
  garis: [219, 224, 230],   // garis pemisah tipis
  track: [232, 236, 240],   // rel batang data
  kepalaTabel: [243, 245, 247], // latar baris kepala tabel
  hijauTeks: [54, 174, 124],
  merah: [235, 83, 83],
  biru: [24, 116, 152],
  amber: [249, 217, 35],
  putih: [255, 255, 255],
}

export { selisihHari }

export function tglSingkat(tglIso) {
  const d = new Date(`${tglIso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return tglIso ?? '—'
  return `${String(d.getDate()).padStart(2, '0')} ${namaBulanSingkat(d.getMonth())}`
}

export async function ambilDataLaporan(uid, bulan, tahun, deps = {}) {
  const start = iso(tahun, bulan, 1)
  const end = iso(tahun, bulan, new Date(tahun, bulan + 1, 0).getDate())

  let txRaw, akunRaw, katRaw, utangRaw, budgetRaw, bayarRaw = []
  // F-12: mode Supabase wajib tahu op pending/konflik supaya PDF tidak
  // terlihat final padahal ada perubahan lokal belum terkirim. deps hanya
  // untuk tes; jalur nyata membaca outbox per-UID.
  let belumSync = ringkasBelumSync(0, 0)
  if (IS_DEMO_UID(uid)) {
    txRaw = MOCK_TRANSAKSI.filter((t) => !t.deleted && t.tanggal >= start && t.tanggal <= end)
    akunRaw = MOCK_AKUN.filter((a) => !a.deleted)
    katRaw = MOCK_KATEGORI.filter((k) => !k.deleted)
    utangRaw = MOCK_UTANG.filter((u) => !u.deleted)
    bayarRaw = MOCK_PEMBAYARAN_UTANG.filter((b) => !b.deleted)
    budgetRaw = MOCK_BUDGET.filter((b) => !b.deleted && b.bulan === bulan && b.tahun === tahun)
  } else if (deps.daftar || konfigurasiSupabase().aktif) {
    // Backend Supabase: baca baris lokal per-UID (hasil pull + optimistis),
    // bukan Firestore. deps.daftar hanya untuk tes.
    const daftar = deps.daftar || ((tabel) => daftarBarisLokal(tabel, uid))
    const [tx, akunB, kat, utangB, budgetB, bayarB] = await Promise.all([
      daftar('transaksi'), daftar('akun'), daftar('kategori'),
      daftar('utang'), daftar('budget'), daftar('pembayaran_utang'),
    ])
    txRaw = tx.map(barisKeTransaksi).filter((t) => t.tanggal >= start && t.tanggal <= end)
    akunRaw = akunB.map(barisKeAkun)
    katRaw = kat.map(barisKeKategori)
    utangRaw = utangB.map(barisKeUtang)
    budgetRaw = budgetB.map(barisKeBudget).filter((b) => b.bulan === bulan && b.tahun === tahun)
    bayarRaw = bayarB.map(barisKePembayaran)
    if (deps.statusSync) {
      try {
        const s = await deps.statusSync()
        belumSync = ringkasBelumSync(s?.pending, s?.konflik)
      } catch {
        belumSync = {
          pending: 0, konflik: 0, total: 0, gagalPeriksa: true,
          teks: tr('sync_gagal_periksa_laporan'),
        }
      }
    } else if (!deps.daftar) {
      belumSync = await statusBelumSync(uid)
    }
  } else {
    const { db } = getFirebase()
    const user = (nama) => collection(db, 'users', uid, nama)
    // Cache dulu: laporan tidak membakar kuota baca untuk data yang sudah
    // ada di perangkat; server hanya bila cache kosong/gagal.
    const ambil = async (q) => {
      try {
        const dariCache = await getDocsFromCache(q)
        if (!dariCache.empty) return dariCache
      } catch { /* lanjut ke server */ }
      return getDocs(q)
    }
    const [txSnap, akunSnap, katSnap, utangSnap, budgetSnap, bayarSnap] = await Promise.all([
      ambil(query(user('transaksi'), where('deleted', '==', false), where('tanggal', '>=', start), where('tanggal', '<=', end), orderBy('tanggal', 'desc'))),
      ambil(query(user('akun'), where('deleted', '==', false))),
      ambil(query(user('kategori'), where('deleted', '==', false))),
      ambil(query(user('utang'), where('deleted', '==', false))),
      ambil(query(user('budget'), where('deleted', '==', false), where('bulan', '==', bulan), where('tahun', '==', tahun))),
      ambil(query(user('pembayaranUtang'), where('deleted', '==', false))),
    ])
    txRaw = txSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    akunRaw = akunSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    katRaw = katSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    utangRaw = utangSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    budgetRaw = budgetSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    bayarRaw = bayarSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  }

  const akun = Object.fromEntries(akunRaw.map((d) => [d.id, d]))
  const kategori = Object.fromEntries(katRaw.map((d) => [d.id, d]))
  const transaksi = txRaw
    .map((t) => {
      const namaAkun = t.jenis === 'pindah saldo'
        ? `${akun[t.dariId]?.nama ?? akun[t.akunId]?.nama ?? '—'} > ${akun[t.keId]?.nama ?? '—'}`
        : akun[t.akunId]?.nama || t.akunNama || '—'
      return {
        ...t,
        jumlah: Number(t.jumlah) || 0,
        kategoriNama: t.jenis === 'pindah saldo' ? 'Pindah Saldo' : kategori[t.kategoriId]?.nama || t.kategoriNama || 'Lainnya',
        akunNama: namaAkun,
      }
    })
    .sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)))
  const budgets = budgetRaw
  const utangSemua = utangRaw
  let pemasukan = 0, pengeluaran = 0
  let pemasukanTampil = 0, pengeluaranTampil = 0
  const kategoriIn = {}, kategoriOut = {}, terpakaiPerKatId = {}
  const kategoriInTampil = {}, kategoriOutTampil = {}, terpakaiPerKatIdTampil = {}
  for (const t of transaksi) {
    const jml = Number(t.jumlah) || 0
    const jmlTampil = konversiUntukTampil(jml, t.kursSnapshot)
    if (t.jenis === 'pemasukan') {
      pemasukan += jml
      pemasukanTampil += jmlTampil
      kategoriIn[t.kategoriNama] = (kategoriIn[t.kategoriNama] || 0) + jml
      kategoriInTampil[t.kategoriNama] = (kategoriInTampil[t.kategoriNama] || 0) + jmlTampil
    } else if (t.jenis === 'pengeluaran') {
      pengeluaran += jml
      pengeluaranTampil += jmlTampil
      kategoriOut[t.kategoriNama] = (kategoriOut[t.kategoriNama] || 0) + jml
      kategoriOutTampil[t.kategoriNama] = (kategoriOutTampil[t.kategoriNama] || 0) + jmlTampil
      if (t.kategoriId) {
        terpakaiPerKatId[t.kategoriId] = (terpakaiPerKatId[t.kategoriId] || 0) + jml
        terpakaiPerKatIdTampil[t.kategoriId] = (terpakaiPerKatIdTampil[t.kategoriId] || 0) + jmlTampil
      }
    }
  }
  const topIn = Object.entries(kategoriIn).sort((a, b) => b[1] - a[1])
  const topOut = Object.entries(kategoriOut).sort((a, b) => b[1] - a[1])
  const topInTampil = Object.entries(kategoriInTampil).sort((a, b) => b[1] - a[1])
  const topOutTampil = Object.entries(kategoriOutTampil).sort((a, b) => b[1] - a[1])

  const utangAktif = utangSemua
    .filter((u) => u.arah !== 'piutang' && String(u.status || '').trim().toLowerCase() !== 'lunas' && (Number(u.sisa) || 0) > 0)
    .map((u) => {
      const denganBayar = { ...u, _pembayaran: bayarRaw.filter((b) => b.utangId === u.id) }
      return { ...denganBayar, hari: selisihHari(u.tglJatuhTempo, u.tipe, u.terakhirBayar, new Date(), opsiDariUtang(denganBayar)) }
    })
  const totalUtangAktif = utangAktif.reduce((s, u) => s + Math.max(0, Number(u.sisa) || 0), 0)
  const cicilanPerBulan = utangAktif.reduce((s, u) => s + Math.max(0, Number(u.cicilanPerBulan) || 0), 0)
  const perluPerhatian = utangAktif.filter((u) => u.hari !== null && u.hari <= 14).sort((a, b) => a.hari - b.hari)

  // Anggaran vs realisasi: cocokkan per `kategoriId` agar 100% sinkron dengan BudgetView.jsx
  // (mencegah transaksi kategori terhapus/kosong ikut menagih budget 'Lainnya').
  const seenKat = new Set()
  const anggaran = budgets
    .filter((b) => {
      const k = b.kategoriId || b.id
      if (seenKat.has(k)) return false
      seenKat.add(k)
      return true
    })
    .map((b) => {
      const nama = kategori[b.kategoriId]?.nama || b.kategoriNama || 'Tanpa kategori'
      const limit = Math.max(0, Number(b.limitNominal) || 0)
      const terpakai = b.kategoriId ? (terpakaiPerKatId[b.kategoriId] || 0) : (kategoriOut[nama] || 0)
      const terpakaiTampil = b.kategoriId ? (terpakaiPerKatIdTampil[b.kategoriId] || 0) : (kategoriOutTampil[nama] || 0)
      const persen = limit > 0 ? Math.round((terpakai / limit) * 100) : (terpakai > 0 ? 100 : 0)
      return { nama, limit, terpakai, terpakaiTampil, persen, sisa: limit - terpakai, lewat: terpakai > limit }
    })
    .sort((a, b) => b.persen - a.persen)

  return {
    bulan, tahun, label: `${namaBulan(bulan)} ${tahun}`,
    belumSync,
    transaksi, akun, kategori, budgets, anggaran,
    pemasukan, pengeluaran, saldo: pemasukan - pengeluaran,
    pemasukanTampil, pengeluaranTampil, saldoTampil: pemasukanTampil - pengeluaranTampil,
    totalSaldo: Object.values(akun).reduce((s, a) => s + (Number(a.saldo) || 0), 0),
    totalBudget: budgets.reduce((s, b) => s + (Number(b.limitNominal) || 0), 0),
    topIn, topOut, topInTampil, topOutTampil,
    utang: {
      aktif: utangAktif,
      totalAktif: totalUtangAktif,
      cicilanPerBulan,
      perluPerhatian,
      terlambat: perluPerhatian.filter((u) => u.hari < 0),
      mendekati: perluPerhatian.filter((u) => u.hari >= 0),
    },
  }
}

export function labelJatuhTempo(hari) {
  if (hari === null) return tr('tanpa_jatuh_tempo')
  if (hari < 0) return tr('pdf_terlambat_hari', { n: Math.abs(hari) })
  if (hari === 0) return tr('pdf_jatuh_tempo_hari_ini')
  return tr('h_min', { n: hari })
}

// ===== Helper gambar =====
function bulatIsi(doc, x, y, w, h, r, warna) {
  doc.setFillColor(...warna)
  doc.roundedRect(x, y, w, h, r, r, 'F')
}

function teks(doc, str, x, y, { size = 9, warna = C.tinta, bold = false, align = 'left', spasi = null } = {}) {
  doc.setFont('helvetica', bold ? 'bold' : 'normal')
  doc.setFontSize(size)
  doc.setTextColor(...warna)
  if (spasi != null && doc.setCharSpace) doc.setCharSpace(spasi)
  doc.text(String(str), x, y, { align })
  if (spasi != null && doc.setCharSpace) doc.setCharSpace(0)
}

/** Garis horizontal tipis pemisah section. */
function garis(doc, x1, y, x2, warna = C.garis, lebar = 0.25) {
  doc.setDrawColor(...warna)
  doc.setLineWidth(lebar)
  doc.line(x1, y, x2, y)
}

/** Judul section: huruf kapital berspasi + garis bawah tipis. */
function judulSection(doc, str, x, y, lebar, { kanan = '' } = {}) {
  teks(doc, str.toUpperCase(), x, y, { size: 8, bold: true, warna: C.aksen, spasi: 0.3 })
  if (kanan) teks(doc, kanan, x + lebar, y, { size: 8, warna: C.redup, align: 'right' })
  garis(doc, x, y + 2, x + lebar, C.garis)
  return y + 7
}

/**
 * Bangun PDF laporan memakai jsPDF + AutoTable.
 * Gaya: laporan keuangan profesional — header minimalis (wordmark + judul +
 * garis), palet netral dengan satu warna aksen, tabel garis tipis, angka rata
 * kanan. Menghindari blok warna jenuh & ornamen yang membuatnya terlihat
 * seperti template, bukan dokumen.
 */
export async function buatPdfLaporan(data, pakaiAI, nama = tr('pengguna')) {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const autoTable = autoTableMod.default ?? autoTableMod.autoTable

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 16
  const lebar = W - M * 2
  const tanggalCetak = tanggalTampil(isoHariIni())
  let y = M

  // ================= KOP (minimalis) =================
  // Wordmark kecil + garis aksen tipis di atas. Tanpa blok warna penuh.
  teks(doc, 'MyDuit', M, y + 4, { size: 12, bold: true, warna: C.aksen })
  teks(doc, tr('pdf_kop_subjudul'), M + 19, y + 4, { size: 8, warna: C.redup })
  teks(doc, nama, W - M, y + 3, { size: 9, bold: true, warna: C.tinta, align: 'right' })
  teks(doc, tr('pdf_dicetak', { tanggal: tanggalCetak }), W - M, y + 7, { size: 7.5, warna: C.redup, align: 'right' })
  y += 9
  garis(doc, M, y, W - M, C.aksen, 0.8)
  y += 11

  // Judul dokumen
  teks(doc, tr('pdf_judul_laporan'), M, y, { size: 16, bold: true, warna: C.tinta })
  y += 6.5
  const { currency } = uangAktif()
  const basis = bacaBasisMataUang()
  if (basis && basis !== currency) {
    const kursInfo = statusKurs()
    const perUnit = ambilRasioKurs(currency, basis)
    const perUnitBalik = ambilRasioKurs(basis, currency)
    // Rasio NaN = kurs tidak diketahui (data lama/corrupt): jangan cetak "NaN".
    const labelKurs = !Number.isFinite(perUnit) || !Number.isFinite(perUnitBalik)
      ? tr('pdf_kurs_tidak_tersedia')
      : perUnit >= 1
        ? `1 ${currency} = ${perUnit.toLocaleString('id-ID', { maximumFractionDigits: 2 })} ${basis}`
        : `1 ${basis} = ${perUnitBalik.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${currency}`
    teks(
      doc,
      tr('pdf_periode_mata_uang', { periode: data.label, mataUang: currency, kurs: labelKurs, sumber: kursInfo.isFallback ? tr('pdf_kurs_cadangan') : kursInfo.source }),
      M,
      y,
      { size: 9, warna: C.redup },
    )
  } else {
    teks(doc, tr('pdf_periode', { periode: data.label }), M, y, { size: 10.5, warna: C.redup })
  }
  y += 11

  // F-12: peringatan belum sync dicetak di PDF itu sendiri, bukan hanya di
  // modal — berkas yang diteruskan ke orang lain tetap jujur soal statusnya.
  if (data.belumSync?.teks) {
    const baris = doc.splitTextToSize(tr('pdf_peringatan', { pesan: data.belumSync.teks }), lebar - 6)
    const tinggi = baris.length * 4.2 + 5
    bulatIsi(doc, M, y - 4, lebar, tinggi, 2, [255, 248, 225])
    doc.setDrawColor(217, 164, 65)
    doc.setLineWidth(0.3)
    doc.roundedRect(M, y - 4, lebar, tinggi, 2, 2, 'S')
    baris.forEach((b, i) => teks(doc, b, M + 3, y + 1 + i * 4.2, { size: 8.5, bold: true, warna: [122, 85, 0] }))
    y += tinggi + 4
  }

  // ================= RINGKASAN (3 metrik, tanpa kotak warna) =================
  const gap = 6
  const wMetrik = (lebar - gap * 2) / 3
  const metrik = [
    [tr('pemasukan'), rpTampil(data.pemasukanTampil ?? data.pemasukan), C.hijauTeks],
    [tr('pengeluaran'), rpTampil(data.pengeluaranTampil ?? data.pengeluaran), C.merah],
    [tr('saldo_bersih'), rpTampil(data.saldoTampil ?? data.saldo), (data.saldoTampil ?? data.saldo) >= 0 ? C.hijauTeks : C.merah],
  ]
  metrik.forEach(([label, nilai, warna], i) => {
    const x = M + i * (wMetrik + gap)
    if (i > 0) {
      doc.setDrawColor(...C.garis)
      doc.setLineWidth(0.25)
      doc.line(x - gap / 2, y - 2, x - gap / 2, y + 12)
    }
    teks(doc, label.toUpperCase(), x, y, { size: 7.5, bold: true, warna: C.redup, spasi: 0.2 })
    teks(doc, nilai, x, y + 8, { size: 13, bold: true, warna })
  })
  y += 16
  garis(doc, M, y, W - M, C.garis)
  y += 6
  // Total kekayaan (data yang sebelumnya dihitung tapi tak pernah ditampilkan)
  teks(doc, tr('pdf_total_saldo_rekening'), M, y, { size: 8.5, warna: C.redup })
  teks(doc, rp(data.totalSaldo), W - M, y, { size: 9, bold: true, warna: C.tinta, align: 'right' })
  y += 12

  // ================= RINGKASAN UTANG =================
  const u = data.utang
  y = judulSection(doc, tr('pdf_kewajiban'), M, y, lebar, { kanan: tr('pdf_utang_aktif_count', { n: u.aktif.length }) })

  const hUtang = 14
  // Total utang aktif (satu angka besar, bukan blok merah penuh)
  teks(doc, tr('pdf_total_utang_aktif').toUpperCase(), M, y, { size: 7.5, bold: true, warna: C.redup, spasi: 0.2 })
  teks(doc, rp(u.totalAktif), M, y + 7, { size: 13, bold: true, warna: C.merah })
  teks(doc, tr('pdf_cicilan_rutin', { nominal: rp(u.cicilanPerBulan) }), M, y + 11.5, { size: 8, warna: C.redup })

  // Dua metrik kanan
  const xKan = M + lebar * 0.52
  teks(doc, tr('terlambat').toUpperCase(), xKan, y, { size: 7.5, bold: true, warna: C.redup, spasi: 0.2 })
  teks(doc, String(u.terlambat.length), xKan, y + 7, { size: 13, bold: true, warna: u.terlambat.length ? C.merah : C.tinta })
  teks(doc, tr('pdf_mendekati_h14').toUpperCase(), xKan + lebar * 0.24, y, { size: 7.5, bold: true, warna: C.redup, spasi: 0.2 })
  teks(doc, String(u.mendekati.length), xKan + lebar * 0.24, y + 7, { size: 13, bold: true, warna: u.mendekati.length ? C.amber : C.tinta })
  y += hUtang + 3
  garis(doc, M, y, W - M, C.garis)
  y += 6

  // Tabel utang perlu perhatian
  const daftarUtang = u.perluPerhatian.slice(0, 6)
  if (daftarUtang.length) {
    autoTable(doc, {
      startY: y,
      head: [[tr('pdf_pihak'), tr('jatuh_tempo'), tr('sisa')]],
      body: daftarUtang.map((x) => [String(x.namaPihak ?? '—'), labelJatuhTempo(x.hari), rp(x.sisa)]),
      margin: { left: M, right: M, bottom: 20 },
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 1.8, right: 2, bottom: 1.8, left: 0 }, textColor: C.tinta, lineColor: C.garis, lineWidth: { top: 0, bottom: 0.1, left: 0, right: 0 } },
      headStyles: { fontStyle: 'bold', fontSize: 8, textColor: C.redup, fillColor: false },
      columnStyles: { 0: { cellWidth: 'auto' }, 1: { cellWidth: 45 }, 2: { cellWidth: 32, halign: 'right', fontStyle: 'bold' } },
      didParseCell: (hook) => {
        if (hook.section === 'body' && hook.column.index === 1) {
          const hari = daftarUtang[hook.row.index]?.hari
          if (hari !== null && hari !== undefined && hari <= 0) hook.cell.styles.textColor = C.merah
        }
      },
    })
    y = doc.lastAutoTable.finalY + 4
  } else {
    teks(doc, tr('pdf_tidak_ada_kewajiban_14'), M, y, { size: 8.5, warna: C.redup })
    y += 8
  }
  y += 6

  // ================= ARUS PER KATEGORI =================
  const topInShow = data.topInTampil || data.topIn
  const topOutShow = data.topOutTampil || data.topOut
  const Hhal = doc.internal.pageSize.getHeight()
  const tinggiKat = 12 + Math.max(1, Math.max(topInShow.length, topOutShow.length)) * 7.2
  if (y + tinggiKat + 12 > Hhal - 20) {
    doc.addPage()
    y = M
  }
  y = judulSection(doc, tr('pdf_arus_kategori'), M, y, lebar, { kanan: tr('pdf_kategori_count', { n: topInShow.length + topOutShow.length }) })

  const kolomKat = (lebar - 8) / 2
  const dataKat = [
    { judul: tr('pemasukan'), items: topInShow.slice(0, 7), warna: C.hijauTeks, kosong: tr('pdf_belum_ada_pemasukan') },
    { judul: tr('pengeluaran'), items: topOutShow.slice(0, 7), warna: C.merah, kosong: tr('pdf_belum_ada_pengeluaran') },
  ]
  dataKat.forEach((kol, i) => {
    const x = M + i * (kolomKat + 8)
    teks(doc, kol.judul, x, y, { size: 8, bold: true, warna: C.tinta })
    let ky = y + 4.5
    if (!kol.items.length) {
      teks(doc, kol.kosong, x, ky + 3, { size: 8, warna: C.redup })
      return
    }
    const maks = Math.max(1, ...kol.items.map(([, n]) => Number(n) || 0))
    kol.items.forEach(([namaKat, total]) => {
      teks(doc, String(namaKategoriTampil(namaKat)).slice(0, 24), x, ky + 2.6, { size: 8.2 })
      teks(doc, rpTampil(total), x + kolomKat, ky + 2.6, { size: 8.2, warna: C.tinta, align: 'right' })
      const wTrack = kolomKat
      bulatIsi(doc, x, ky + 4, wTrack, 1.1, 0.55, C.track)
      bulatIsi(doc, x, ky + 4, Math.max(1.1, (total / maks) * wTrack), 1.1, 0.55, kol.warna)
      ky += 6.5
    })
  })
  y += tinggiKat + 6

  // ================= ANGGARAN VS REALISASI =================
  if (data.anggaran?.length) {
    if (y + 12 + data.anggaran.length * 8 > H - 22) {
      doc.addPage()
      y = M
    }
    const lewat = data.anggaran.filter((a) => a.lewat).length
    y = judulSection(doc, tr('pdf_anggaran_realisasi'), M, y, lebar, {
      kanan: lewat ? tr('pdf_kategori_melebihi', { n: lewat }) : tr('pdf_anggaran_terkendali', { n: data.anggaran.length }),
    })
    autoTable(doc, {
      startY: y,
      head: [[tr('kategori'), tr('terpakai'), 'Limit', tr('pdf_capaian')]],
      body: data.anggaran.map((a) => [String(namaKategoriTampil(a.nama)).slice(0, 26), rpTampil(a.terpakaiTampil ?? konversiUntukTampil(a.terpakai)), rp(a.limit), a.lewat ? `+${a.persen - 100}%` : `${a.persen}%`]),
      margin: { left: M, right: M, bottom: 20 },
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 1.8, right: 2, bottom: 1.8, left: 0 }, textColor: C.tinta, lineColor: C.garis, lineWidth: { top: 0, bottom: 0.1, left: 0, right: 0 } },
      headStyles: { fontStyle: 'bold', fontSize: 8, textColor: C.redup, fillColor: false },
      columnStyles: {
        0: { cellWidth: 'auto' },
        1: { cellWidth: 34, halign: 'right' },
        2: { cellWidth: 34, halign: 'right' },
        3: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      },
      didParseCell: (hook) => {
        if (hook.section === 'body' && hook.column.index === 3) {
          hook.cell.styles.textColor = String(hook.cell.raw).startsWith('+') ? C.merah : C.hijauTeks
        }
      },
    })
    y = doc.lastAutoTable.finalY + 8
  }

  // ================= RINCIAN TRANSAKSI =================
  if (y + 20 > H - 22) {
    doc.addPage()
    y = M
  }
  y = judulSection(doc, tr('pdf_rincian_transaksi'), M, y, lebar, { kanan: tr('pdf_transaksi_periode', { n: data.transaksi.length, periode: data.label }) })

  const body = data.transaksi.map((t) => {
    const pindah = t.jenis === 'pindah saldo'
    const tanda = t.jenis === 'pemasukan' ? '+' : t.jenis === 'pengeluaran' ? '-' : ''
    const label = pindah ? tr('pindah_saldo') : t.jenis === 'pemasukan' ? tr('pemasukan') : tr('pengeluaran')
    return [tglSingkat(t.tanggal), label, pindah ? tr('pindah_saldo') : namaKategoriTampil(t.kategoriNama), t.catatan || '—', t.akunNama, `${tanda}${rp(t.jumlah, t.kursSnapshot)}`]
  })

  autoTable(doc, {
    startY: y,
    head: [[tr('tanggal'), tr('kategori_jenis'), tr('kategori'), tr('keterangan'), tr('cek_kata_kunci_rekening'), tr('nominal')]],
    body: body.length ? body : [['—', '—', '—', tr('belum_ada_data_transaksi'), '—', '—']],
    margin: { left: M, right: M, top: M, bottom: 20 },
    theme: 'plain',
    styles: {
      font: 'helvetica',
      // 7.8pt terlalu kecil untuk laporan cetak: batas baca yang nyaman
      // untuk teks Continuity 9pt. 8.6pt masih muat 6 kolom pada A4 dengan
      // margin 16mm (lebar kolom paling rapat "Tanggal" tetap muat "20 Okt").
      fontSize: 8.6,
      cellPadding: { top: 2.3, right: 2, bottom: 2.3, left: 0 },
      textColor: C.tinta,
      lineColor: C.garis,
      lineWidth: { top: 0, bottom: 0.1, left: 0, right: 0 },
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: { fillColor: C.kepalaTabel, textColor: C.tinta, fontStyle: 'bold', fontSize: 7.8, cellPadding: { top: 2.5, bottom: 2.5, left: 0, right: 2 } },
    columnStyles: {
      0: { cellWidth: 17 },
      1: { cellWidth: 21 },
      2: { cellWidth: 28 },
      3: { cellWidth: 'auto' },
      4: { cellWidth: 28 },
      5: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (hook) => {
      if (hook.section !== 'body') return
      const jenis = data.transaksi[hook.row.index]?.jenis
      if (hook.column.index === 5) {
        if (jenis === 'pemasukan') hook.cell.styles.textColor = C.hijauTeks
        else if (jenis === 'pengeluaran') hook.cell.styles.textColor = C.merah
        else if (jenis === 'pindah saldo') hook.cell.styles.textColor = C.biru
      }
    },
  })
  y = doc.lastAutoTable.finalY + 10

  // ================= CATATAN =================
  if (pakaiAI) {
    const rasio = data.pemasukan > 0 ? Math.round((data.saldo / data.pemasukan) * 100) : 0
    const topOutCat = (data.topOutTampil || data.topOut)[0]
    const catatan = [
      tr('pdf_rasio_tabungan', { rasio }),
      topOutCat ? tr('pdf_pengeluaran_terbesar', { kategori: namaKategoriTampil(topOutCat[0]), nominal: rpTampil(topOutCat[1]) }) : tr('pdf_belum_cukup_pengeluaran'),
      u.totalAktif > 0 ? tr('pdf_sisa_utang_prioritas', { nominal: rp(u.totalAktif) }) : tr('pdf_tidak_ada_kewajiban_utang'),
    ]
    const pecahan = catatan.map((c) => doc.splitTextToSize(`• ${c}`, lebar - 2))
    const tinggi = 12 + pecahan.reduce((s, p) => s + p.length * 4.2, 0)
    if (y + tinggi > H - 22) {
      doc.addPage()
      y = M
    }
    y = judulSection(doc, tr('pdf_catatan_analisis'), M, y, lebar)
    let cy = y
    pecahan.forEach((p) => {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      doc.setTextColor(...C.tinta)
      doc.text(p, M, cy)
      cy += p.length * 4.2 + 1.5
    })
    teks(doc, tr('pdf_catatan_disclaimer'), M, cy + 1, { size: 7.5, warna: C.redup })
  }

  // ================= FOOTER TIAP HALAMAN =================
  const total = doc.getNumberOfPages()
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    garis(doc, M, H - 14, W - M, C.garis)
    teks(doc, tr('pdf_footer_rahasia'), M, H - 9.5, { size: 7.5, warna: C.redup })
    teks(doc, tr('pdf_halaman', { i, total }), W - M, H - 9.5, { size: 7.5, warna: C.redup, align: 'right' })
  }

  return doc
}

export async function unduhLaporanPdf(data, pakaiAI, nama) {
  const doc = await buatPdfLaporan(data, pakaiAI, nama)
  doc.save(tr('pdf_nama_berkas', { label: data.label.replace(/\s+/g, '-') }))
}
