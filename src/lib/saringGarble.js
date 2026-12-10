/**
 * saringGarble.js — gerbang anti huruf liar untuk field form OCR.
 *
 * Prinsip Boss: field hanya diisi bila lolos validasi keyakinan; yang ragu
 * dikosongkan + peringatan, bukan diisi garble. Token merchant/keterangan
 * harus lolos tiga lapis: (1) struktur kata masuk akal (vokal, klaster
 * konsonan, simbol, campuran digit-huruf), (2) dikenal kamus kata umum
 * Indonesia/Inggris/brand/item ATAU berbentuk nama wajar, dan (3) bila ada
 * kandidat OCR pembanding, token yang tidak dikenal harus muncul di >=2
 * kandidat (voting) — garble sekali muncul dibuang.
 */

const KAMUS = new Set((
  // kata umum Indonesia
  'yang dan atau dari untuk dengan tanpa pada ini itu ada tidak bisa juga sudah akan telah ' +
  'baru lama besar kecil panjang pendek tinggi rendah murah mahal gratis promo diskon harga ' +
  'total bayar pembayaran tunai transfer bank dompet saldo belanja belanjaan pesanan produk ' +
  'barang toko resmi official store shop center centre mart market swalayan minimarket ' +
  'makanan minuman kopi teh susu gula beras minyak ayam daging ikan telur roti kue coklat ' +
  'keju mentega garam bumbu saus kecap mie nasi bubur soto bakso sate rendang goreng bakar ' +
  'rebus kukus panggang abon kerupuk snack biskuit permen cokelat jus sirup soda air mineral ' +
  'sabun sampo shampoo pasta gigi sikat deterjen pewangi pembersih tisu tissue kapas popok ' +
  'obat vitamin suplemen kesehatan kecantikan parfum aroma wangi natural alami herbal premium ' +
  'original asli kualitas bahan kain katun linen toyobo kemeja celana baju kaos dress rok ' +
  'jaket sepatu sandal tas dompet jam tangan kacamata topi saringan kerok blewah siwak basah ' +
  'jumbo varian warna hitam putih merah biru hijau kuning coklat abu pink ungu orange ' +
  'buku trading edition edisi novel komik majalah kertas pulpen pensil penggaris ' +
  'elektronik kabel charger baterai lampu kipas kulkas televisi handphone casing tempered ' +
  'glass pelindung layar earphone headset speaker mouse keyboard laptop komputer printer ' +
  'mainan anak bayi susu formula pampers botol dot empeng kereta stroller ' +
  'tagihan listrik air internet pulsa paket data token voucher e money emoney ' +
  'parkir bensin pertalite pertamax solar tol tiket kereta pesawat hotel penginapan ' +
  'jasa layanan servis service cuci laundry potong rambut salon bengkel tambal ban ' +
  'tahan lama segar wangi lembut halus kasar kuat awet tahan air anti lengket ' +
  'satu dua tiga empat lima enam tujuh delapan sembilan sepuluh pcs pack pak dus box botol ' +
  'kaleng sachet renteng lembar roll gulung ikat bungkus plastik kertas kardus ' +
  // kata umum Inggris / brand / item struk
  'the and for with premium original official store shop center market mart fresh natural ' +
  'eau parfum perfume fragrance long lasting edition new trading book alchemist coffee cappuccino ' +
  'chocolate milk cheese butter cream sugar salt rice chicken beef fish egg bread cake cookie ' +
  'snack drink water mineral juice soda tea green black white red blue ' +
  'indomaret alfamart alfamidi indomarco telkom indihome pln pdam bpjs ' +
  'shopee tokopedia tiktok lazada blibli bukalapak gojek grab ovo dana gopay seabank bca bri mandiri bni ' +
  'deocare zahira khair seventwo blanjabuku toyobo len kain premium kemeja ' +
  'idm top coff cappcno indfd abon ayam'
).split(/\s+/))

// Label struk/bulan bukan nama barang/merchant — sering lolos sebagai garble.
const TOLAK = new Set(('nomor referensi referens pelanggan tanggal tanggai waktu status nama alamat invoice invosce ' +
  'jan feb mar apr mei may jun jul agu aug sep okt oct nov des dec struk nota kasir total subtotal ' +
  'some stem changed change jumlah item voucher hemat').split(/\s+/))

const SINGKATAN = new Set(['idm', 'pt', 'cv', 'ud', 'tbk', 'sdn', 'bhd', 'al', 'de', 'sm', 'li', 'g', 'ml', 'kg', 'gr', 'l', 's', 'm', 'xl', 'xxl'])

const normToken = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Token jelas garble secara struktur, apa pun votingnya. */
export function tokenGarble(tokenMentah) {
  const t = String(tokenMentah || '').trim()
  if (!t) return true
  if (/[£€¥§©®™°•·_=+<>\\|~^]/.test(t)) return true
  if (/^rp[\d.,]+$/i.test(t) || /^[\d.,]+$/.test(t)) return true // nominal bukan nama
  const inti = t.replace(/^[('"]+|[)'".,:;!?-]+$/g, '')
  if (!inti) return true
  if (/^\d+(pcs|ml|g|gr|kg|l|cm|mm)$/i.test(inti)) return false // ukuran/qty sah
  if (/^\d+x\d+$/i.test(inti)) return false
  if (/^[a-z0-9-]+\.(id|com|co\.id)$/i.test(inti)) return false // domain toko
  if (/\d/.test(inti) && /[a-z]/i.test(inti)) return true // campuran digit-huruf liar (D4, Sm575011)
  const huruf = inti.replace(/[^a-z]/gi, '')
  if (!huruf) return true
  if (huruf.length === 1) return !SINGKATAN.has(huruf.toLowerCase())
  const rendah = huruf.toLowerCase()
  if (TOLAK.has(rendah)) return true
  if (KAMUS.has(rendah) || SINGKATAN.has(rendah)) return false
  if (/^[A-Z]{2,3}$/.test(inti)) return true // singkatan tak dikenal (POO, NYA, LAR, HAL)
  if (/^[A-Z]{7,}$/.test(inti)) return true // kapital panjang tak dikenal (AMGPANDAN)
  if (/^[A-Z][a-z]{2}$/.test(inti)) return true // kata pendek tak dikenal (Aum, Soe)
  const vokal = (rendah.match(/[aiueo]/g) || []).length
  if (vokal === 0) return true // CSRS, SRS, GD, CNL
  if (huruf.length >= 5 && vokal / huruf.length < 0.2) return true
  if (/[^aiueo]{4,}/i.test(rendah)) return true // klaster konsonan mustahil
  if (/(.)\1\1/.test(rendah)) return true // huruf berulang 3x
  if (/^[a-z]+[A-Z]/.test(inti) && !/^[a-z]+[A-Z][a-z]+$/.test(inti)) return true // camel kacau
  return false
}

function tokenDikenal(token) {
  const n = normToken(token)
  return KAMUS.has(n) || SINGKATAN.has(n) || /^\d+(pcs|ml|g|gr|kg|l|cm|mm)$/.test(n) ||
    /^\d+x\d+$/.test(n) || /^[a-z0-9-]+\.(id|com)$/.test(String(token).toLowerCase())
}

/** Bentuk nama wajar: Titlecase/UPPER/camel rapi dengan vokal cukup. */
function bentukNamaWajar(token) {
  const inti = String(token).replace(/^[('"]+|[)'".,:;!?-]+$/g, '')
  if (inti.length < 3) return false
  return /^[A-Z][a-z]+$/.test(inti) || /^[A-Z]{3,}$/.test(inti) || /^[A-Z]{2}[a-z]+$/.test(inti) ||
    /^[A-Z][a-z]+(?:[A-Z][a-z]+)+$/.test(inti) || /^[A-Z][a-z]*[,'][A-Z][a-z]+$/.test(inti)
}

/**
 * Saring satu nilai teks (merchant atau keterangan).
 * dukungan: Map token ternormalisasi -> jumlah kandidat yang memuatnya,
 * atau null bila tidak ada kandidat pembanding (tahap-1/Gemini).
 * Mengembalikan { nilai, dibuang } — nilai '' bila tidak ada yang lolos.
 */
function jarakEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2
  let beda = 0
  for (let i = 0, j = 0; i < a.length && j < b.length; i++, j++) {
    if (a[i] !== b[j]) { if (++beda > 1) return 2; if (a.length > b.length) j--; else if (b.length > a.length) i-- }
  }
  return beda + Math.abs(a.length - b.length)
}

/** Koreksi token nyaris kamus (JUMB->Jumbo, roma->Aroma) bila unik. */
function koreksiKamus(token) {
  const n = normToken(token)
  if (n.length < 4 || KAMUS.has(n)) return null
  if (!/^[A-Z]+$/.test(token) && !/^[a-z]+$/.test(token)) return null // Titlecase = nama, jangan dikoreksi jadi kata lain
  let calon = null
  for (const kata of KAMUS) {
    if (Math.abs(kata.length - n.length) <= 1 && jarakEdit(n, kata) <= 1) {
      if (calon) return null
      calon = kata
    }
  }
  if (!calon) return null
  if (/^[A-Z]+$/.test(token)) return calon.toUpperCase()
  return calon[0].toUpperCase() + calon.slice(1)
}

export function saringNilaiOcr(nilai, dukungan = null, { merchant = false } = {}) {
  const asal = String(nilai || '').trim()
  if (!asal) return { nilai: '', dibuang: 0 }
  let dibuang = 0
  const itemLolos = []
  for (const item of asal.split(';')) {
    const token = item.trim().split(/\s+/).flatMap((t) => t.split('/')).filter(Boolean)
    if (!token.length) continue
    const lolos = []
    for (const t of token) {
      if (tokenGarble(t)) { dibuang++; continue }
      if (tokenDikenal(t)) { lolos.push(t); continue }
      const koreksi = koreksiKamus(t)
      if (koreksi) { lolos.push(koreksi); continue }
      const bagian = String(t).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
      const dukung = dukungan ? Math.min(...bagian.map((b) => dukungan.get(b) || 0)) : 1
      if (dukungan && dukung < 2) { dibuang++; continue }
      if (!bentukNamaWajar(t)) { dibuang++; continue }
      lolos.push(t)
    }
    // Token bermakna yang berulang persis (JUMBO ... JUMBO) cukup sekali.
    const terlihat = new Set()
    for (let i = lolos.length - 1; i >= 0; i--) {
      const n = normToken(lolos[i])
      if (/[a-z]{3,}/.test(n) && terlihat.has(n)) { lolos.splice(i, 1); dibuang++ }
      else terlihat.add(n)
    }
    const bermakna = lolos.filter((t) => /[a-z]{3,}/i.test(t) && !/^\d+(pcs|ml|g|gr|kg|l|cm|mm)$/i.test(t))
    const dikenal = bermakna.filter((t) => tokenDikenal(t)).length
    const adaKamus = dikenal > 0
    // Keterangan: item tanpa satu pun kata kamus = garble kata-nyata, buang.
    // Merchant: nama proper tunggal/multi boleh tanpa kamus (BlanjaBuku).
    const dukungMin = dukungan && bermakna.length
      ? Math.min(...bermakna.map((t) => dukungan.get(normToken(t)) || 0)) : 0
    const layak = merchant
      ? bermakna.length && (adaKamus || lolos.length === 1 || dukungMin >= 3)
      // Mayoritas token bermakna harus dikenal kamus; satu kata kamus
      // pendek (tol) tidak menyelamatkan item garble (Tulep Darl tol Uudu).
      : adaKamus && dikenal * 2 >= bermakna.length
    if (layak && (lolos.length * 2 >= token.length || bermakna.length >= 2)) itemLolos.push(lolos.join(' '))
    else dibuang += lolos.length
  }
  return { nilai: itemLolos.join('; '), dibuang }
}

function petaDukungan(kandidatHasil) {
  const peta = new Map()
  for (const h of kandidatHasil || []) {
    const token = new Set(normToken(`${h?.merchant || ''} ${h?.keterangan || ''}`).split(' ').filter(Boolean))
    // normToken membuang spasi; tokenisasi ulang per kata:
    const kata = new Set(String(`${h?.merchant || ''} ${h?.keterangan || ''}`).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
    void token
    for (const k of kata) peta.set(k, (peta.get(k) || 0) + 1)
  }
  return peta.size ? peta : null
}

/**
 * Gerbang akhir hasil OCR sebelum masuk form. Merchant/keterangan yang
 * tidak lolos dikosongkan dan ditandai peringatanGarble supaya UI memberi
 * tahu pengguna mengisi manual, bukan diam-diam mengisi garble.
 */
export function saringHasilOcr(hasil, kandidatHasil = null) {
  if (!hasil || typeof hasil !== 'object') return hasil
  const dukungan = kandidatHasil?.length > 1 ? petaDukungan(kandidatHasil) : null
  const merchant = saringNilaiOcr(hasil.merchant, dukungan, { merchant: true })
  const keterangan = saringNilaiOcr(hasil.keterangan, dukungan)
  const keluar = { ...hasil, merchant: merchant.nilai, keterangan: keterangan.nilai }
  if (Array.isArray(hasil.barang)) {
    keluar.barang = hasil.barang
      .map((b) => ({ ...b, nama: saringNilaiOcr(b?.nama, dukungan).nilai }))
      .filter((b) => b.nama)
  }
  const dibuang = merchant.dibuang + keterangan.dibuang
  if (dibuang > 0) keluar.garbleDibuang = dibuang
  if ((hasil.merchant && !merchant.nilai) || (hasil.keterangan && !keterangan.nilai)) {
    keluar.peringatanGarble = true
  }
  return keluar
}
