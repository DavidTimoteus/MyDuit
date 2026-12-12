// Parser catat cepat satu baris: "kopi 15rb gopay" -> transaksi.
// Lokal murni, tanpa AI/jaringan, jalan offline. Prinsip sama dengan OCR
// anti-garble: yang ragu dikosongkan + ditandai (ragu[]), bukan ditebak
// diam-diam. Pratinjau di UI yang memutuskan simpan, bukan parser ini.

const MAKS_TEKS = 200

const ALIAS_AKUN = {
  gopay: ['gopay', 'gojek', 'go-pay'],
  ovo: ['ovo'],
  dana: ['dana'],
  seabank: ['seabank', 'sea bank'],
  krom: ['krom'],
  dompet: ['dompet', 'tunai', 'cash', 'wallet'],
  shopeepay: ['shopeepay', 'shopee pay', 'spay'],
}

const KATA_MASUK = ['gaji', 'salary', 'terima', 'received', 'masuk', 'income', 'pemasukan', 'penjualan', 'freelance', 'bonus', 'hadiah', 'gift']
const KATA_KELUAR = ['bayar', 'beli', 'keluar', 'pengeluaran', 'paid', 'pay', 'buy', 'bought', 'expense', 'spent']

// Kata kunci -> potongan nama kategori yang dicari di daftar pengguna.
// Kategori hanya dipakai bila benar-benar ada (dan jenisnya cocok).
const KATA_KATEGORI = [
  { kata: ['kopi', 'coffee', 'makan', 'makanan', 'minum', 'nasi', 'ayam', 'resto', 'warteg', 'food', 'lunch', 'dinner', 'breakfast', 'snack', 'jajan'], nama: ['makanan', 'food', 'minuman'] },
  { kata: ['bensin', 'ojek', 'grab', 'gojek', 'transport', 'parkir', 'tol', 'kereta', 'bus', 'fuel', 'parking'], nama: ['transportasi', 'transport'] },
  { kata: ['listrik', 'internet', 'pulsa', 'tagihan', 'air', 'wifi', 'bill', 'bills', 'electricity'], nama: ['tagihan', 'utilitas', 'bills'] },
  { kata: ['belanja', 'shopping', 'groceries', 'sembako', 'indomaret', 'alfamart'], nama: ['belanja', 'shopping'] },
  { kata: ['nonton', 'film', 'game', 'hiburan', 'movie', 'entertainment'], nama: ['hiburan', 'entertainment'] },
  { kata: ['obat', 'dokter', 'kesehatan', 'apotek', 'health', 'medicine'], nama: ['kesehatan', 'health'] },
  { kata: ['sekolah', 'kursus', 'buku', 'pendidikan', 'education', 'course'], nama: ['pendidikan', 'education'] },
  { kata: ['gaji', 'salary'], nama: ['gaji', 'salary'] },
  { kata: ['bonus', 'freelance'], nama: ['bonus', 'freelance'] },
  { kata: ['hadiah', 'gift'], nama: ['hadiah', 'gift'] },
  { kata: ['penjualan', 'sales', 'sold'], nama: ['penjualan', 'sales'] },
]

function normal(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function isoDariTanggal(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// Jarak edit <=1 untuk fuzzy ringan nama rekening ("seaban" -> seabank).
function mirip(a, b) {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1 || a.length < 5) return false
  let i = 0; let j = 0; let beda = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++ } else {
      beda++; if (beda > 1) return false
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++ }
    }
  }
  return beda + (a.length - i) + (b.length - j) <= 1
}

// Nominal: 15rb / 15 ribu / 15k / 1,5jt / 1.5 juta / 15000 / 15.000 / Rp15.000
// Mengembalikan semua kandidat {nilai, teks} — pemanggil yang menilai ambigu.
function kandidatNominal(teks) {
  const hasil = []
  const pola = /(?:rp\.?\s*)?(-?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta|mio)?\b/gi
  let m
  while ((m = pola.exec(teks)) !== null) {
    const [utuh, angka, satuan] = m
    // Angka kecil tanpa satuan & tanpa pemisah ribuan bukan nominal
    // (mis. "kopi 2 gelas"): kecuali >= 1000 atau diawali Rp.
    const adaRp = /^rp/i.test(utuh.trim())
    let nilai
    if (satuan) {
      nilai = parseFloat(angka.replace(/\./g, (c, i, s) => (s.indexOf(',') > i ? '' : '.')).replace(',', '.'))
      // "15.000rb" tidak wajar; pemisah ribuan + satuan ditolak di bawah.
      if (/^\d{1,3}([.,]\d{3})+$/.test(angka)) continue
      nilai *= /^(jt|juta|mio)$/i.test(satuan) ? 1_000_000 : 1_000
    } else if (/^\d{1,3}([.,]\d{3})+$/.test(angka)) {
      nilai = parseInt(angka.replace(/[.,]/g, ''), 10)
    } else if (/^\d+$/.test(angka)) {
      nilai = parseInt(angka, 10)
      if (nilai < 1000 && !adaRp) continue
    } else {
      continue // desimal telanjang "1,5" tanpa satuan = ragu, bukan nominal
    }
    hasil.push({ nilai: Math.round(nilai), teks: utuh.trim(), index: m.index })
  }
  return hasil
}

function cariAkun(teksNormal, akunList) {
  const kata = teksNormal.split(' ').filter(Boolean)
  const cocok = []
  for (const akun of akunList || []) {
    const namaNormal = normal(akun.nama)
    const frasa = [namaNormal]
    for (const [kunci, alias] of Object.entries(ALIAS_AKUN)) {
      if (namaNormal.includes(kunci)) frasa.push(...alias.map(normal))
    }
    // Token nama yang berarti (bukan "utama/e/wallet" generik sendirian).
    const tokenNama = namaNormal.split(' ').filter((t) => t.length >= 3 && !['utama', 'wallet', 'rekening', 'bank'].includes(t))
    frasa.push(...tokenNama)
    const kena = frasa.some((f) => f && (teksNormal.includes(f) || kata.some((k) => mirip(k, f))))
    if (kena) cocok.push(akun)
  }
  return cocok
}

function cariKategori(teksNormal, kategoriList, jenis) {
  const kata = new Set(teksNormal.split(' '))
  const ketemu = []
  for (const grup of KATA_KATEGORI) {
    if (!grup.kata.some((k) => kata.has(k))) continue
    const kat = (kategoriList || []).find(
      (k) => k.jenis === jenis && grup.nama.some((n) => normal(k.nama).includes(n)),
    )
    if (kat && !ketemu.includes(kat)) ketemu.push(kat)
  }
  return ketemu
}

export function parseCatatCepat(teksMentah, { akunList = [], kategoriList = [], hariIni = null } = {}) {
  const teks = String(teksMentah ?? '').slice(0, MAKS_TEKS).trim()
  const ragu = []
  const kini = hariIni ? new Date(`${hariIni}T12:00:00`) : new Date()
  let tanggal = isoDariTanggal(kini)
  let sisa = ` ${teks} `

  // Tanggal eksplisit dd/mm/yyyy atau dd-mm-yy dikeluarkan dulu supaya
  // angkanya tidak ikut terbaca nominal.
  const tglEksplisit = sisa.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/)
  if (tglEksplisit) {
    const [, d, mo, y] = tglEksplisit
    const tahun = y.length === 2 ? 2000 + Number(y) : Number(y)
    const dt = new Date(tahun, Number(mo) - 1, Number(d))
    if (dt.getDate() === Number(d) && dt.getMonth() === Number(mo) - 1 && tahun >= 2015 && tahun <= 2035) {
      tanggal = isoDariTanggal(dt)
    } else ragu.push('tanggal')
    sisa = sisa.replace(tglEksplisit[0], ' ')
  } else if (/\b(kemarin|yesterday)\b/i.test(sisa)) {
    const dt = new Date(kini); dt.setDate(dt.getDate() - 1)
    tanggal = isoDariTanggal(dt)
    sisa = sisa.replace(/\b(kemarin|yesterday)\b/gi, ' ')
  } else if (/\b(hari ini|today)\b/i.test(sisa)) {
    sisa = sisa.replace(/\b(hari ini|today)\b/gi, ' ')
  }

  const teksNormal = normal(sisa)
  const kata = new Set(teksNormal.split(' '))
  const adaMasuk = KATA_MASUK.some((k) => kata.has(k))
  const adaKeluar = KATA_KELUAR.some((k) => kata.has(k))
  const jenis = adaMasuk && !adaKeluar ? 'pemasukan' : 'pengeluaran'
  if (adaMasuk && adaKeluar) ragu.push('jenis')

  const kandidat = kandidatNominal(sisa)
  let jumlah = null
  if (kandidat.length === 1 && kandidat[0].nilai > 0) jumlah = kandidat[0].nilai
  else if (kandidat.length > 1) ragu.push('nominal_ambigu')
  else ragu.push('nominal')

  const akunCocok = cariAkun(teksNormal, akunList)
  let akunId = ''
  if (akunCocok.length === 1) akunId = akunCocok[0].id
  else ragu.push(akunCocok.length > 1 ? 'rekening_ambigu' : 'rekening')

  const katCocok = cariKategori(teksNormal, kategoriList, jenis)
  let kategoriId = ''
  if (katCocok.length === 1) kategoriId = katCocok[0].id
  else ragu.push(katCocok.length > 1 ? 'kategori_ambigu' : 'kategori')

  // Keterangan = sisa teks tanpa nominal, nama rekening, kata jenis.
  let catatan = sisa
  for (const k of kandidat) catatan = catatan.replace(k.teks, ' ')
  const buang = new Set([...KATA_MASUK, ...KATA_KELUAR])
  for (const akun of akunCocok) for (const t of normal(akun.nama).split(' ')) buang.add(t)
  for (const alias of Object.values(ALIAS_AKUN).flat()) for (const t of normal(alias).split(' ')) buang.add(t)
  catatan = catatan.split(/\s+/).filter((w) => w && !buang.has(normal(w))).join(' ')
    .replace(/^[\s,.\-–—:;]+|[\s,.\-–—:;]+$/g, '').trim()
  if (catatan) catatan = catatan.charAt(0).toUpperCase() + catatan.slice(1)

  return { jenis, jumlah, akunId, kategoriId, catatan, tanggal, ragu }
}

// Teks dari share-target (?text= / ?title=): dibatasi + dibersihkan,
// tidak pernah langsung disimpan — mendarat di kolom untuk ditinjau.
export function teksBerbagiDariUrl(search) {
  try {
    const p = new URLSearchParams(search || '')
    const teks = (p.get('text') || p.get('title') || '').replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, MAKS_TEKS)
    return teks
  } catch {
    return ''
  }
}

// Sisa anggaran kategori sesudah transaksi baru, HANYA bila anggaran
// kategori itu memang ada bulan tersebut — selain itu null (jangan
// mengarang angka). Transaksi baru dihitung sekali walau sudah ikut
// terbaca di daftar bulan.
export function sisaAnggaranSetelah({ budgets = [], transaksiBulan = [], kategoriId, jumlah, idBaru, rollover = 0 }) {
  const budget = budgets.find((b) => b.kategoriId === kategoriId && !b.deleted)
  if (!budget || (!(Number(budget.limitNominal) > 0) && !(Number(rollover) > 0))) return null
  const terpakaiLain = (transaksiBulan || [])
    .filter((t) => t && !t.deleted && t.jenis === 'pengeluaran' && t.kategoriId === kategoriId && t.id !== idBaru)
    .reduce((s, t) => s + (Number(t.jumlah) || 0), 0)
  // Tersedia yang sama dengan kartu Anggaran: batas + rollover - terpakai.
  return Number(budget.limitNominal) + (Number(rollover) || 0) - terpakaiLain - (Number(jumlah) || 0)
}
