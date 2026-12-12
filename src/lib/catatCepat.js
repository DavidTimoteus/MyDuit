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

// Keluarga kategori: label = kata yang ditulis pengguna sebagai nama
// kategori (sinonim ID+EN, dikeluarkan dari keterangan bila terpakai),
// isi = kata isi transaksi yang cuma jadi petunjuk tebakan (tetap di
// keterangan). target = tingkat kedekatan nama kategori pengguna,
// dari paling dekat; tingkat yang sama berisi nama yang sama dekatnya.
const KELUARGA_KATEGORI = [
  { jenis: 'pengeluaran', label: ['jajan', 'cemilan', 'camilan', 'snack', 'snacks', 'kudapan'],
    isi: ['gorengan', 'keripik', 'cokelat', 'permen', 'eskrim', 'boba', 'donat'],
    target: [['jajan'], ['cemilan', 'camilan', 'kudapan'], ['snack'], ['makanan minuman', 'makanan dan minuman', 'food beverage'], ['makanan', 'food'], ['minuman', 'beverage']] },
  { jenis: 'pengeluaran', label: ['kuliner', 'makanan', 'minuman', 'food', 'beverage'],
    isi: ['kopi', 'coffee', 'ngopi', 'makan', 'minum', 'nasi', 'ayam', 'resto', 'warteg', 'lunch', 'dinner', 'breakfast', 'sarapan', 'bakpao', 'mie', 'bakso', 'sate', 'rendang', 'pizza', 'burger', 'sushi', 'teh', 'susu', 'jus', 'roti', 'kue', 'warung', 'kantin'],
    target: [['makanan minuman', 'makanan dan minuman', 'food beverage'], ['makanan', 'food'], ['minuman', 'beverage'], ['kuliner'], ['jajan', 'cemilan']] },
  { jenis: 'pengeluaran', label: ['transportasi', 'transport', 'angkutan'],
    isi: ['bensin', 'pertalite', 'pertamax', 'solar', 'ojek', 'grab', 'parkir', 'tol', 'kereta', 'bus', 'angkot', 'taksi', 'taxi', 'fuel', 'petrol', 'parking', 'toll', 'train', 'tiket', 'pesawat', 'kapal'],
    target: [['transportasi', 'transport'], ['bahan bakar'], ['angkutan'], ['perjalanan', 'travel']] },
  { jenis: 'pengeluaran', label: ['tagihan', 'utilitas', 'utilities', 'bills'],
    isi: ['listrik', 'internet', 'pulsa', 'air', 'wifi', 'pln', 'pdam', 'bpjs', 'asuransi', 'insurance', 'langganan', 'subscription', 'netflix', 'spotify', 'telepon', 'phone', 'electricity', 'water', 'token'],
    target: [['tagihan'], ['utilitas', 'utilities'], ['bills'], ['langganan', 'subscription']] },
  { jenis: 'pengeluaran', label: ['belanja', 'shopping', 'groceries', 'sembako'],
    isi: ['indomaret', 'alfamart', 'supermarket', 'pasar', 'mall', 'shopee', 'tokopedia', 'lazada', 'pakaian', 'baju', 'sepatu', 'beras', 'sabun', 'deterjen'],
    target: [['belanja', 'shopping'], ['sembako', 'groceries'], ['kebutuhan rumah tangga', 'kebutuhan']] },
  { jenis: 'pengeluaran', label: ['hiburan', 'entertainment'],
    isi: ['nonton', 'film', 'game', 'bioskop', 'movie', 'konser', 'concert', 'wisata', 'liburan', 'holiday', 'vacation', 'hobi', 'hobby'],
    target: [['hiburan', 'entertainment'], ['wisata', 'liburan', 'travel'], ['hobi', 'hobby']] },
  { jenis: 'pengeluaran', label: ['kesehatan', 'health', 'medis', 'medical'],
    isi: ['obat', 'dokter', 'apotek', 'klinik', 'vitamin', 'dentist', 'gigi', 'terapi', 'therapy'],
    target: [['kesehatan', 'health'], ['medis', 'medical'], ['obat']] },
  { jenis: 'pengeluaran', label: ['pendidikan', 'education'],
    isi: ['sekolah', 'kursus', 'buku', 'kuliah', 'spp', 'les', 'training', 'seminar', 'course', 'school', 'tuition'],
    target: [['pendidikan', 'education'], ['sekolah', 'school'], ['kursus', 'course']] },
  { jenis: 'pengeluaran', label: ['perumahan', 'housing', 'tempat tinggal'],
    isi: ['kos', 'kontrakan', 'sewa', 'rent', 'kpr', 'renovasi', 'furniture', 'perabot'],
    target: [['perumahan', 'housing'], ['tempat tinggal'], ['sewa', 'rent'], ['rumah']] },
  { jenis: 'pengeluaran', label: ['keluarga', 'family', 'anak', 'children'],
    isi: ['popok', 'diaper'],
    target: [['keluarga', 'family'], ['anak', 'children']] },
  { jenis: 'pengeluaran', label: ['kecantikan', 'beauty', 'perawatan', 'personal care'],
    isi: ['salon', 'barber', 'skincare', 'makeup', 'parfum', 'laundry', 'cukur'],
    target: [['kecantikan', 'beauty'], ['perawatan', 'personal care']] },
  { jenis: 'pengeluaran', label: ['olahraga', 'sport', 'sports', 'fitness'],
    isi: ['gym', 'renang', 'sepeda', 'lari', 'badminton', 'futsal', 'yoga'],
    target: [['olahraga', 'sport', 'sports'], ['fitness', 'kebugaran']] },
  { jenis: 'pengeluaran', label: ['donasi', 'charity', 'sedekah', 'zakat', 'infak'],
    isi: ['sumbangan', 'donation'],
    target: [['donasi', 'charity'], ['sedekah', 'zakat', 'infak']] },
  { jenis: 'pengeluaran', label: ['hewan', 'peliharaan', 'pet', 'pets'],
    isi: ['kucing', 'anjing', 'cat', 'dog'],
    target: [['hewan peliharaan', 'peliharaan', 'pet'], ['hewan']] },
  { jenis: 'pengeluaran', label: ['otomotif', 'kendaraan', 'vehicle'],
    isi: ['servis', 'bengkel', 'oli', 'ban', 'sparepart'],
    target: [['otomotif'], ['servis kendaraan', 'kendaraan', 'vehicle'], ['transportasi', 'transport']] },
  { jenis: 'pengeluaran', label: ['utang', 'hutang', 'cicilan', 'debt', 'installment', 'angsuran'],
    isi: ['pinjaman', 'loan'],
    target: [['utang', 'hutang', 'cicilan', 'debt', 'installment'], ['angsuran'], ['pinjaman', 'loan']] },
  { jenis: 'pengeluaran', label: ['investasi', 'investment'],
    isi: ['saham', 'crypto', 'reksadana', 'emas', 'stocks', 'gold'],
    target: [['investasi', 'investment']] },
  { jenis: 'pemasukan', label: ['gaji', 'salary', 'upah', 'wage'],
    isi: ['thr', 'payroll'],
    target: [['gaji', 'salary'], ['upah', 'wage'], ['pemasukan', 'income']] },
  { jenis: 'pemasukan', label: ['bonus', 'freelance', 'komisi', 'commission'],
    isi: ['proyek', 'project'],
    target: [['bonus'], ['freelance'], ['komisi', 'commission'], ['pemasukan', 'income']] },
  { jenis: 'pemasukan', label: ['hadiah', 'gift'],
    isi: ['angpao', 'prize'],
    target: [['hadiah', 'gift'], ['pemasukan', 'income']] },
  { jenis: 'pemasukan', label: ['penjualan', 'sales', 'jualan'],
    isi: ['sold', 'dagang'],
    target: [['penjualan', 'sales'], ['jualan'], ['pemasukan', 'income']] },
  { jenis: 'pemasukan', label: ['dividen', 'dividend', 'bunga', 'interest'],
    isi: ['deposito'],
    target: [['dividen', 'dividend'], ['bunga', 'interest'], ['investasi', 'investment'], ['pemasukan', 'income']] },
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

// Kategori pengguna paling dekat untuk satu keluarga, menurut tingkat
// target. Nama persis mengalahkan nama yang cuma mengandung target pada
// tingkat yang sama; dua nama sama dekatnya = ambigu, bukan ditebak.
function pilihDariKeluarga(keluarga, kategoriList) {
  const daftar = (kategoriList || []).filter((k) => k.jenis === keluarga.jenis)
  for (const tingkat of keluarga.target) {
    const persis = daftar.filter((k) => tingkat.includes(normal(k.nama)))
    if (persis.length === 1) return { kategori: persis[0] }
    if (persis.length > 1) return { ambigu: true }
    const mengandung = daftar.filter((k) => tingkat.some((t) => normal(k.nama).includes(t)))
    if (mengandung.length === 1) return { kategori: mengandung[0] }
    if (mengandung.length > 1) return { ambigu: true }
  }
  return {}
}

// Frasa (satu/lebih kata) ada di token? Mengembalikan indeks tokennya.
function indeksFrasa(token, frasa) {
  const bagian = normal(frasa).split(' ').filter((t) => t && !['dan', 'and'].includes(t))
  if (!bagian.length) return null
  const terpakai = new Set()
  const indeks = []
  for (const b of bagian) {
    const i = token.findIndex((t, j) => t === b && !terpakai.has(j))
    if (i < 0) return null
    terpakai.add(i); indeks.push(i)
  }
  return indeks
}

// Urutan kedekatan: (1) nama kategori persis yang ditulis pengguna,
// (2) sinonim kategori eksplisit -> kategori terdekat, (3) kata isi
// sebagai petunjuk tebakan. Mengembalikan kategori + token yang harus
// dikeluarkan dari keterangan (hanya tingkat 1-2; kata isi tetap).
function cariKategori(token, kategoriList, jenisAwal, adaMasuk, adaKeluar, tokenAkun) {
  // 1) Nama persis, frasa terpanjang dulu. Token rekening yang sudah
  // terpakai tidak ikut jadi kategori (tabrakan nama).
  const persis = []
  const diklaim = new Set(tokenAkun)
  const urut = [...(kategoriList || [])].sort(
    (a, b) => normal(b.nama).split(' ').length - normal(a.nama).split(' ').length,
  )
  for (const kat of urut) {
    const indeks = indeksFrasa(token.map((t, i) => (diklaim.has(i) ? '' : t)), kat.nama)
    if (!indeks) continue
    persis.push({ kat, indeks })
    indeks.forEach((i) => diklaim.add(i))
  }
  if (persis.length === 1) {
    const { kat, indeks } = persis[0]
    const bentrokJenis = (adaKeluar && kat.jenis === 'pemasukan') || (adaMasuk && kat.jenis === 'pengeluaran')
    if (bentrokJenis) return { ambigu: false, tidakCocok: true, buangIndeks: [] }
    return { kategori: kat, jenis: kat.jenis, buangIndeks: indeks }
  }
  if (persis.length > 1) {
    return { ambigu: true, buangIndeks: persis.flatMap((x) => x.indeks) }
  }

  // 2) Sinonim kategori eksplisit.
  const sinonim = []
  for (const keluarga of KELUARGA_KATEGORI) {
    for (const label of keluarga.label) {
      const indeks = indeksFrasa(token.map((t, i) => (tokenAkun.has(i) ? '' : t)), label)
      if (indeks) { sinonim.push({ keluarga, indeks }); break }
    }
  }
  if (sinonim.length) {
    const hasil = []
    for (const { keluarga, indeks } of sinonim) {
      const bentrokJenis = (adaKeluar && keluarga.jenis === 'pemasukan') || (adaMasuk && keluarga.jenis === 'pengeluaran')
      if (bentrokJenis) continue
      const pilih = pilihDariKeluarga(keluarga, kategoriList)
      if (pilih.kategori) hasil.push({ kategori: pilih.kategori, jenis: keluarga.jenis, indeks })
      else if (pilih.ambigu) hasil.push({ ambigu: true, indeks })
    }
    const unik = [...new Map(hasil.filter((h) => h.kategori).map((h) => [h.kategori.id, h])).values()]
    if (unik.length === 1 && !hasil.some((h) => h.ambigu)) {
      return { kategori: unik[0].kategori, jenis: unik[0].jenis, buangIndeks: hasil.flatMap((h) => h.indeks) }
    }
    if (hasil.length) return { ambigu: true, buangIndeks: hasil.flatMap((h) => h.indeks) }
    // Sinonim disebut tapi tidak ada kategori yang cukup dekat:
    // kosongkan, kata itu tetap di keterangan supaya tidak hilang.
    return { tidakAda: true, buangIndeks: [] }
  }

  // 3) Kata isi sebagai petunjuk tebakan; tokennya tetap di keterangan.
  const ketemu = []
  for (const keluarga of KELUARGA_KATEGORI) {
    if (keluarga.jenis !== jenisAwal) continue
    if (!keluarga.isi.some((k) => indeksFrasa(token, k))) continue
    const pilih = pilihDariKeluarga(keluarga, kategoriList)
    if (pilih.kategori && !ketemu.includes(pilih.kategori)) ketemu.push(pilih.kategori)
    else if (pilih.ambigu) return { ambigu: true, buangIndeks: [] }
  }
  if (ketemu.length === 1) return { kategori: ketemu[0], jenis: jenisAwal, buangIndeks: [] }
  if (ketemu.length > 1) return { ambigu: true, buangIndeks: [] }
  return { tidakAda: true, buangIndeks: [] }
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

  const token = teksNormal.split(' ').filter(Boolean)
  const tokenAkun = new Set()
  for (const akun of akunCocok) {
    for (const t of normal(akun.nama).split(' ')) token.forEach((x, i) => { if (x === t) tokenAkun.add(i) })
    for (const alias of Object.values(ALIAS_AKUN).flat()) {
      const indeks = indeksFrasa(token, alias)
      if (indeks && akunCocok.length === 1) indeks.forEach((i) => tokenAkun.add(i))
    }
  }
  const hasilKategori = cariKategori(token, kategoriList, jenis, adaMasuk, adaKeluar, tokenAkun)
  let kategoriId = ''
  let jenisFinal = jenis
  if (hasilKategori.kategori) {
    kategoriId = hasilKategori.kategori.id
    jenisFinal = hasilKategori.jenis || jenis
  } else ragu.push(hasilKategori.ambigu ? 'kategori_ambigu' : 'kategori')
  // Kata kategori eksplisit/sinonim yang terpakai dikeluarkan dari
  // keterangan (sekali per kemunculan); kata isi tetap tinggal.
  const buangKata = new Map()
  for (const i of hasilKategori.buangIndeks || []) {
    buangKata.set(token[i], (buangKata.get(token[i]) || 0) + 1)
  }

  // Keterangan = sisa teks tanpa nominal, nama rekening, kata jenis.
  let catatan = sisa
  for (const k of kandidat) catatan = catatan.replace(k.teks, ' ')
  const buang = new Set([...KATA_MASUK, ...KATA_KELUAR])
  for (const akun of akunCocok) for (const t of normal(akun.nama).split(' ')) buang.add(t)
  for (const alias of Object.values(ALIAS_AKUN).flat()) for (const t of normal(alias).split(' ')) buang.add(t)
  catatan = catatan.split(/\s+/).filter((w) => {
    if (!w || buang.has(normal(w))) return false
    const sisaBuang = buangKata.get(normal(w)) || 0
    if (sisaBuang > 0) { buangKata.set(normal(w), sisaBuang - 1); return false }
    return true
  }).join(' ')
    .replace(/^[\s,.\-–—:;]+|[\s,.\-–—:;]+$/g, '').trim()
  if (catatan) catatan = catatan.charAt(0).toUpperCase() + catatan.slice(1)

  return { jenis: jenisFinal, jumlah, akunId, kategoriId, catatan, tanggal, ragu }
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
// terbaca di daftar bulan. Bulan/tahun = bulan TANGGAL transaksi
// (audit 12 Des 2026): anggaran/transaksi bulan lain yang masih
// ter-load (mis. bulan aktif) tidak ikut, jadi transaksi bertanggal
// bulan lalu memakai amplop bulan lalu.
export function sisaAnggaranSetelah({ budgets = [], transaksiBulan = [], kategoriId, jumlah, idBaru, rollover = 0, bulan = null, tahun = null }) {
  const cocokBulanBudget = (b) => bulan === null || tahun === null
    || b.bulan === undefined || b.tahun === undefined
    || (Number(b.bulan) === bulan && Number(b.tahun) === tahun)
  const budget = budgets.find((b) => b.kategoriId === kategoriId && !b.deleted && cocokBulanBudget(b))
  if (!budget || (!(Number(budget.limitNominal) > 0) && !(Number(rollover) > 0))) return null
  const cocokBulanTx = (t) => {
    if (bulan === null || tahun === null || !t.tanggal) return true
    const [th, bl] = String(t.tanggal).slice(0, 7).split('-').map(Number)
    return th === tahun && bl === bulan + 1
  }
  const terpakaiLain = (transaksiBulan || [])
    .filter((t) => t && !t.deleted && t.jenis === 'pengeluaran' && t.kategoriId === kategoriId && t.id !== idBaru && cocokBulanTx(t))
    .reduce((s, t) => s + (Number(t.jumlah) || 0), 0)
  // Tersedia yang sama dengan kartu Anggaran: batas + rollover - terpakai.
  return Number(budget.limitNominal) + (Number(rollover) || 0) - terpakaiLain - (Number(jumlah) || 0)
}
