// Impor mutasi bank CSV generik (Reddit B, 12 Des 2026).
// Modul murni: tokenisasi, tebak pemetaan kolom, parse baris, deteksi
// duplikat, tebakan kategori dari aturan lokal, dan rencana urutan impor.
// File dibaca lokal di perangkat; yang keluar hanya transaksi hasil impor
// lewat simpanTransaksi (jalur outbox/sync yang sama seperti catat manual).
// PDF mutasi sengaja TIDAK didukung: parse PDF tidak bisa diverifikasi
// seketat CSV dan berisiko mengotori data diam-diam.
import { parseAngkaEksternal } from '../../lib/format.js'

export const BATAS_UKURAN_CSV = 2 * 1024 * 1024
export const BATAS_BARIS_CSV = 500

// Tokenizer CSV RFC4180-lite: field berkutip, kutip ganda di dalam field,
// CRLF/LF, BOM. Pemisah di dalam kutip tidak memecah field.
export function tokenisasiCsv(teks, pemisah) {
  const s = String(teks ?? '').replace(/^\uFEFF/, '')
  const baris = []
  let field = ''
  let row = []
  let dalamKutip = false
  const dorongField = () => { row.push(field); field = '' }
  const dorongBaris = () => { dorongField(); baris.push(row); row = [] }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (dalamKutip) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++ } else dalamKutip = false
      } else field += c
    } else if (c === '"' && field === '') {
      dalamKutip = true
    } else if (c === pemisah) {
      dorongField()
    } else if (c === '\n') {
      dorongBaris()
    } else if (c !== '\r') {
      field += c
    }
  }
  if (field !== '' || row.length) dorongBaris()
  return baris
}

// Pemisah terdeteksi dari baris-baris awal: yang paling konsisten membagi
// baris menjadi >1 kolom. Bank Indonesia sering memakai ';' karena nominal
// memakai koma desimal.
export function deteksiPemisah(teks) {
  const contoh = String(teks ?? '').split(/\r?\n/).slice(0, 30).filter((l) => l.trim())
  let terbaik = ','
  let skorTerbaik = -1
  for (const p of [';', ',', '\t']) {
    const hitung = contoh.map((l) => tokenisasiCsv(l, p)[0]?.length || 1)
    const multi = hitung.filter((n) => n > 1)
    const skor = multi.length * 10 + (multi.length ? Math.min(...multi) : 0)
    if (skor > skorTerbaik) { skorTerbaik = skor; terbaik = p }
  }
  return terbaik
}

const BULAN = {
  jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7,
  agu: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12,
}

function tanggalValid(y, bln, tgl) {
  if (!(y >= 2000 && y <= 2100 && bln >= 1 && bln <= 12 && tgl >= 1 && tgl <= 31)) return null
  const dt = new Date(y, bln - 1, tgl)
  if (dt.getFullYear() !== y || dt.getMonth() !== bln - 1 || dt.getDate() !== tgl) return null
  return `${y}-${String(bln).padStart(2, '0')}-${String(tgl).padStart(2, '0')}`
}

// Tanggal ketat (TIDAK jatuh ke hari ini seperti kanonikTanggal): ISO,
// dd/mm/yyyy ala Indonesia (juga - dan .), dd/mm/yy, dan dd MMM yyyy
// (nama bulan Indonesia/Inggris). Jam HH:mm[:ss] sesudah tanggal diambil.
export function parseTanggalCsv(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const jamM = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?/)
  const jam = jamM && Number(jamM[1]) <= 23 && Number(jamM[2]) <= 59
    ? `${String(Number(jamM[1])).padStart(2, '0')}:${jamM[2]}`
    : ''
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) { const t = tanggalValid(+m[1], +m[2], +m[3]); return t ? { tanggal: t, jam } : null }
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/)
  if (m) {
    let y = +m[3]; if (y < 100) y += 2000
    const t = tanggalValid(y, +m[2], +m[1])
    return t ? { tanggal: t, jam } : null
  }
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,})[\s-](\d{4})/)
  if (m) {
    const bln = BULAN[m[2].slice(0, 3).toLowerCase()]
    if (!bln) return null
    const t = tanggalValid(+m[3], bln, +m[1])
    return t ? { tanggal: t, jam } : null
  }
  return null
}

// Nominal satu sel: format Indonesia 1.234.567,89 dan internasional
// 1,234,567.89 (parseAngkaEksternal), kurung = negatif, akhiran DB/CR
// ala mutasi BCA, awalan Rp. Hasil integer rupiah bertanda + tanda DB/CR.
export function parseNominalCsv(raw) {
  let s = String(raw ?? '').trim()
  if (!s || s === '-' || s === '—') return null
  let tanda = null
  const mTanda = s.match(/\b(DB|CR|D|K)\s*$/i)
  if (mTanda && /[\d]/.test(s.slice(0, mTanda.index))) {
    tanda = /^(DB|D)$/i.test(mTanda[1]) ? 'DB' : 'CR'
    s = s.slice(0, mTanda.index).trim()
  }
  let negatif = false
  if (/^\(.*\)$/.test(s)) { negatif = true; s = s.slice(1, -1) }
  if (/-\s*$/.test(s)) { negatif = true; s = s.replace(/-\s*$/, '') }
  s = s.replace(/^(rp|idr)\s*/i, '')
  if (!/\d/.test(s)) return null
  const nilai = Math.round(Math.abs(parseAngkaEksternal(s)))
  if (!nilai) return null
  return { nilai: negatif || s.trim().startsWith('-') ? -nilai : nilai, tanda }
}

const KATA_KOLOM = [
  ['tanggal', /tanggal|date|tgl|waktu|posting/i],
  ['keterangan', /keterangan|uraian|deskripsi|description|remark|berita|narasi|detail/i],
  ['debit', /debit|debet|keluar|pengeluaran/i],
  ['kredit', /kredit|credit|masuk|pemasukan/i],
  ['nominal', /jumlah|nominal|mutasi|amount|nilai/i],
  ['saldo', /saldo|balance/i],
]

// Tebak baris header + pemetaan dari kata kunci kolom. Baris sebelum header
// (kop bank, nomor rekening, periode) dilewati; pemetaan tetap ditinjau
// pengguna di pratinjau sebelum impor. Tanpa header yang dikenali, data
// mulai baris pertama dan pemetaan ditebak dari bentuk sel.
export function tebakPemetaan(baris) {
  let barisHeader = -1
  let pemetaan = null
  let skorTerbaik = 1
  for (let i = 0; i < Math.min(baris.length, 25); i++) {
    const p = { tanggal: -1, keterangan: -1, debit: -1, kredit: -1, nominal: -1 }
    let skor = 0
    baris[i].forEach((sel, idx) => {
      for (const [kunci, pola] of KATA_KOLOM) {
        if (kunci !== 'saldo' && p[kunci] === -1 && pola.test(String(sel))) {
          p[kunci] = idx; skor++; break
        }
      }
    })
    if (p.tanggal !== -1 && (p.nominal !== -1 || p.debit !== -1 || p.kredit !== -1) && skor > skorTerbaik) {
      skorTerbaik = skor; barisHeader = i; pemetaan = p
    }
  }
  const lebar = Math.max(0, ...baris.slice(0, 30).map((r) => r.length))
  const kolom = Array.from({ length: lebar }, (_, i) =>
    barisHeader >= 0 && String(baris[barisHeader][i] ?? '').trim()
      ? String(baris[barisHeader][i]).trim()
      : `Kolom ${i + 1}`)
  if (!pemetaan) {
    // Tanpa header: kolom pertama yang berbentuk tanggal = tanggal, kolom
    // angka terakhir sebelum kolom saldo-tebakan = nominal, teks terpanjang
    // = keterangan. Pengguna tetap meninjau/mengubah di pratinjau.
    const contoh = baris.find((r) => r.some((c) => String(c).trim())) || []
    const p = { tanggal: -1, keterangan: -1, debit: -1, kredit: -1, nominal: -1 }
    contoh.forEach((sel, idx) => {
      if (p.tanggal === -1 && parseTanggalCsv(sel)) p.tanggal = idx
      else if (parseNominalCsv(sel)) p.nominal = idx
      else if (String(sel).trim().length > String(contoh[p.keterangan] ?? '').trim().length) p.keterangan = idx
    })
    if (p.tanggal === -1) p.tanggal = 0
    if (p.keterangan === -1) p.keterangan = Math.min(1, Math.max(0, lebar - 1))
    if (p.nominal === -1) p.nominal = Math.max(0, lebar - 1)
    pemetaan = p
  }
  pemetaan.mode = pemetaan.debit !== -1 && pemetaan.kredit !== -1 ? 'debitkredit' : 'bertanda'
  if (pemetaan.mode === 'bertanda' && pemetaan.nominal === -1) {
    pemetaan.nominal = pemetaan.debit !== -1 ? pemetaan.debit : pemetaan.kredit
  }
  return { barisHeader, kolom, pemetaan }
}

// Parse seluruh file. Baris sesudah header yang gagal parse (footer bank,
// baris kosong bermakna, nominal nol, debit+kredit sekaligus) masuk daftar
// gagal dan tidak pernah ikut impor — ditampilkan di pratinjau apa adanya.
export function parseMutasiCsv(teks, { pemisah, pemetaan } = {}) {
  const p = pemisah || deteksiPemisah(teks)
  const baris = tokenisasiCsv(teks, p)
  const tebakan = tebakPemetaan(baris)
  const map = pemetaan || tebakan.pemetaan
  const mulai = tebakan.barisHeader + 1
  const hasil = []
  const gagal = []
  for (let i = mulai; i < baris.length; i++) {
    const sel = baris[i]
    if (!sel.some((c) => String(c).trim())) continue
    const no = i + 1
    const tgl = parseTanggalCsv(sel[map.tanggal])
    if (!tgl) { gagal.push({ no, mentah: sel.join(p === '\t' ? ' ' : p), alasan: 'tanggal' }); continue }
    const keterangan = String(sel[map.keterangan] ?? '').trim().replace(/\s+/g, ' ').slice(0, 500)
    let jenis = null
    let jumlah = 0
    if (map.mode === 'debitkredit') {
      const d = parseNominalCsv(sel[map.debit])
      const k = parseNominalCsv(sel[map.kredit])
      if (d && k) { gagal.push({ no, mentah: sel.join(p === '\t' ? ' ' : p), alasan: 'debit_kredit' }); continue }
      if (!d && !k) { gagal.push({ no, mentah: sel.join(p === '\t' ? ' ' : p), alasan: 'nominal' }); continue }
      // Perspektif mutasi bank Indonesia: debit = uang keluar, kredit = masuk.
      jenis = d ? 'pengeluaran' : 'pemasukan'
      jumlah = Math.abs((d || k).nilai)
    } else {
      const n = parseNominalCsv(sel[map.nominal])
      if (!n) { gagal.push({ no, mentah: sel.join(p === '\t' ? ' ' : p), alasan: 'nominal' }); continue }
      jenis = n.tanda === 'DB' || (!n.tanda && n.nilai < 0) ? 'pengeluaran' : 'pemasukan'
      jumlah = Math.abs(n.nilai)
    }
    hasil.push({ no, tanggal: tgl.tanggal, jam: tgl.jam, keterangan, jenis, jumlah })
  }
  return {
    pemisah: p,
    kolom: tebakan.kolom,
    barisHeader: tebakan.barisHeader,
    dilewatiAwal: mulai,
    pemetaan: map,
    hasil,
    gagal,
  }
}

export function normalisasiKeterangan(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
}

export function kunciDuplikat({ tanggal, jumlah, keterangan, akunId }) {
  return `${akunId}|${tanggal}|${Math.round(Math.abs(jumlah || 0))}|${normalisasiKeterangan(keterangan)}`
}

// Tandai duplikat terhadap transaksi yang sudah ada (multiset: dua baris
// identik di file vs satu yang sudah ada = satu duplikat 'ada', sisanya
// dinilai terhadap file) dan duplikat di dalam file sendiri. Yang ditandai
// default tidak diimpor; pengguna bisa mencentang ulang di pratinjau.
export function tandaiDuplikat(hasil, transaksiAda, akunId) {
  const sisaAda = new Map()
  for (const t of transaksiAda || []) {
    if (t.deleted || t.deleted_at) continue
    const akunTx = t.akunId ?? t.akun_id
    if (akunTx !== akunId) continue
    const k = kunciDuplikat({ tanggal: t.tanggal, jumlah: t.jumlah, keterangan: t.catatan, akunId })
    sisaAda.set(k, (sisaAda.get(k) || 0) + 1)
  }
  const terlihatFile = new Set()
  return (hasil || []).map((h) => {
    const k = kunciDuplikat({ ...h, akunId })
    let duplikat = null
    if ((sisaAda.get(k) || 0) > 0) { sisaAda.set(k, sisaAda.get(k) - 1); duplikat = 'ada' }
    else if (terlihatFile.has(k)) duplikat = 'file'
    terlihatFile.add(k)
    return { ...h, duplikat }
  })
}

// Aturan kata kunci kategori tersimpan lokal (tanpa migrasi): [{kata,
// kategoriId}]. Hanya kategori berjenis sama yang boleh tertebak; yang ragu
// (tidak ada aturan cocok) tetap kosong untuk dipilih manual di pratinjau.
export function tebakKategoriId(keterangan, jenis, aturan, kategoriList) {
  const ket = normalisasiKeterangan(keterangan)
  if (!ket) return ''
  for (const a of aturan || []) {
    const kata = normalisasiKeterangan(a?.kata)
    if (!kata || !ket.includes(kata)) continue
    const kat = (kategoriList || []).find((k) => k.id === a.kategoriId && k.jenis === jenis && !k.deleted)
    if (kat) return kat.id
  }
  return ''
}

// Rencana impor aman terhadap aturan saldo-cukup (lokal + guard server
// 0036 menolak pengeluaran yang membuat saldo minus):
// - Pemasukan diterapkan lebih dulu, baru pengeluaran. Tanggal transaksi
//   tidak berubah; hanya urutan penerapan yang diatur, jadi saldo tidak
//   pernah minus di tengah impor selama saldo akhir >= 0.
// - Saldo akhir minus = impor diblokir seluruhnya di pratinjau (bukan
//   ditolak/dipotong diam-diam di tengah jalan). Pengguna mengoreksi
//   saldo awal rekening dulu, persis pola impor backup yang menurunkan
//   saldo_awal sebelum transaksi historis masuk.
export function rencanaImpor(barisTerpilih, saldoSekarang) {
  const urutan = [...(barisTerpilih || [])].sort((a, b) => {
    if (a.jenis !== b.jenis) return a.jenis === 'pemasukan' ? -1 : 1
    return `${a.tanggal}${a.jam || ''}`.localeCompare(`${b.tanggal}${b.jam || ''}`)
  })
  const net = urutan.reduce((s, b) => s + (b.jenis === 'pemasukan' ? b.jumlah : -b.jumlah), 0)
  const saldoAkhir = Math.round(saldoSekarang || 0) + net
  return { urutan, net, saldoAkhir, aman: saldoAkhir >= 0 }
}
