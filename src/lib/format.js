// Helper format & tanggal (konvensi lokal aktif + konversi kurs Money Changer).
import { ambilRasioKurs, bacaBasisMataUang, desimalMataUang } from './kurs.js'
import { bacaBahasaAktif, t } from './i18n.js'

// ===== DETEKSI CURRENCY dari lokasi akun Google =====
// Firebase Auth tidak menyimpan negara pengguna secara eksplisit, jadi kita
// mengira dari (1) TIMEZONE perangkat (paling akurat untuk lokasi) lalu
// (2) bahasa browser. Default INDONESIA (IDR) untuk app yang memang di-Indonesia.
const _CURRENCY_BY_LOCALE = {
  'id': 'IDR', 'id-id': 'IDR',
  'en-sg': 'SGD', 'en-my': 'MYR', 'en-us': 'USD', 'en-ca': 'CAD',
  'en-gb': 'GBP', 'en-au': 'AUD', 'en-ph': 'PHP', 'en-th': 'THB',
  'en-in': 'INR', 'en-vn': 'VND', 'en-nz': 'NZD', 'vi': 'VND', 'vi-vn': 'VND',
  'ms': 'MYR', 'ms-my': 'MYR', 'th': 'THB', 'th-th': 'THB', 'de': 'EUR', 'fr': 'EUR', 'ja': 'JPY',
}

// Timezone -> kode negara (peta praktis). Kabupaten/lokasi Indonesia & sekitarnya.
const COUNTRY_BY_TZ = {
  'asia/jakarta': 'ID', 'asia/pontianak': 'ID', 'asia/makassar': 'ID', 'asia/jayapura': 'ID',
  'asia/kuala_lumpur': 'MY', 'asia/singapore': 'SG', 'asia/manila': 'PH',
  'asia/bangkok': 'TH', 'asia/ho_chi_minh': 'VN', 'asia/colombo': 'LK',
  'asia/dhaka': 'BD', 'asia/karachi': 'PK', 'asia/kathmandu': 'NP',
  'asia/kolkata': 'IN', 'asia/tokyo': 'JP', 'asia/seoul': 'KR',
  'asia/shanghai': 'CN', 'asia/hong_kong': 'HK', 'asia/taipei': 'TW',
  'australia/sydney': 'AU', 'australia/melbourne': 'AU', 'pacific/auckland': 'NZ',
  'america/new_york': 'US', 'america/los_angeles': 'US', 'america/chicago': 'US',
  'america/toronto': 'CA', 'america/vancouver': 'CA',
  'europe/london': 'GB', 'europe/berlin': 'DE', 'europe/paris': 'FR',
  'europe/amsterdam': 'NL', 'europe/rome': 'IT', 'europe/madrid': 'ES',
}

// Nah, kode negara -> kode mata uang (beberapa negara pakai mata uang sendiri).
const CURRENCY_BY_COUNTRY = {
  ID: 'IDR', MY: 'MYR', SG: 'SGD', PH: 'PHP', TH: 'THB', VN: 'VND', LK: 'LKR',
  BD: 'BDT', PK: 'PKR', NP: 'NPR', IN: 'INR', JP: 'JPY', KR: 'KRW', CN: 'CNY',
  HK: 'HKD', TW: 'TWD', AU: 'AUD', NZ: 'NZD', US: 'USD', CA: 'CAD',
  GB: 'GBP', DE: 'EUR', FR: 'EUR', NL: 'EUR', IT: 'EUR', ES: 'EUR',
}

const CURRENCY_DEFAULT = 'IDR'

// Katalog negara yang didukung (dipakai deteksi otomatis & pemilih lokasi manual).
// Nama yang beda antar bahasa berupa getter ke kamus: dibaca ulang tiap
// render/spread, jadi ikut bahasa aktif tanpa mengubah pemanggil. Nama yang
// sama di ID & EN (Indonesia, Malaysia, Thailand, Vietnam, India, Australia)
// tetap teks biasa.
export const NEGARA = {
  ID: { nama: 'Indonesia', bendera: '🇮🇩', currency: 'IDR', symbol: 'Rp', locale: 'id-ID' },
  MY: { nama: 'Malaysia', bendera: '🇲🇾', currency: 'MYR', symbol: 'RM', locale: 'ms-MY' },
  SG: { get nama() { return t('negara_sg') }, bendera: '🇸🇬', currency: 'SGD', symbol: 'S$', locale: 'en-SG' },
  PH: { get nama() { return t('negara_ph') }, bendera: '🇵🇭', currency: 'PHP', symbol: '₱', locale: 'en-PH' },
  TH: { nama: 'Thailand', bendera: '🇹🇭', currency: 'THB', symbol: '฿', locale: 'th-TH' },
  VN: { nama: 'Vietnam', bendera: '🇻🇳', currency: 'VND', symbol: '₫', locale: 'vi-VN' },
  IN: { nama: 'India', bendera: '🇮🇳', currency: 'INR', symbol: '₹', locale: 'en-IN' },
  CN: { get nama() { return t('negara_cn') }, bendera: '🇨🇳', currency: 'CNY', symbol: '¥', locale: 'zh-CN' },
  JP: { get nama() { return t('negara_jp') }, bendera: '🇯🇵', currency: 'JPY', symbol: '¥', locale: 'ja-JP' },
  KR: { get nama() { return t('negara_kr') }, bendera: '🇰🇷', currency: 'KRW', symbol: '₩', locale: 'ko-KR' },
  US: { get nama() { return t('negara_us') }, bendera: '🇺🇸', currency: 'USD', symbol: 'US$', locale: 'en-US' },
  EU: { get nama() { return t('negara_eu') }, bendera: '🇪🇺', currency: 'EUR', symbol: '€', locale: 'de-DE' },
  GB: { get nama() { return t('negara_gb') }, bendera: '🇬🇧', currency: 'GBP', symbol: '£', locale: 'en-GB' },
  AU: { nama: 'Australia', bendera: '🇦🇺', currency: 'AUD', symbol: 'A$', locale: 'en-AU' },
  NZ: { get nama() { return t('negara_nz') }, bendera: '🇳🇿', currency: 'NZD', symbol: 'NZ$', locale: 'en-NZ' },
  CA: { get nama() { return t('negara_ca') }, bendera: '🇨🇦', currency: 'CAD', symbol: 'C$', locale: 'en-CA' },
}

export function negaraUntukMataUang(currency) {
  const target = String(currency || '').trim().toUpperCase()
  if (!target) return ''
  if (target === 'IDR') return 'ID'
  if (target === 'USD') return 'US'
  if (target === 'EUR') return 'EU'
  for (const [kode, info] of Object.entries(NEGARA)) {
    if (info.currency === target) return kode
  }
  return ''
}

// ===== Lokasi manual (dipilih pengguna, menang atas deteksi timezone) =====
const LS_NEGARA = 'myduit:negara'
export const EVENT_LOKASI = 'myduit:lokasi-update'

export function negaraManual() {
  try {
    const code = localStorage.getItem(LS_NEGARA)
    return code && NEGARA[code] ? code : ''
  } catch {
    return ''
  }
}

// code kosong/null = kembali ke deteksi otomatis.
export function simpanNegaraManual(code) {
  try {
    if (code && NEGARA[code]) localStorage.setItem(LS_NEGARA, code)
    else localStorage.removeItem(LS_NEGARA)
  } catch {
    /* storage diblokir — abaikan, deteksi otomatis tetap jalan */
  }
  _uang = null
  window.dispatchEvent(new CustomEvent(EVENT_LOKASI, { detail: { code: code || '' } }))
}

export function detectTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
}

// Deteksi mata uang: lokasi manual > timezone > locale > default ID.
export function detectCurrency(locale) {
  const manual = negaraManual()
  if (manual) return NEGARA[manual].currency
  const info = detectCountryInfo(locale)
  return info.currency || CURRENCY_DEFAULT
}

// Locale angka: ikut negara manual bila ada, kalau tidak pakai locale browser.
export function detectLocale() {
  const manual = negaraManual()
  if (manual) return NEGARA[manual].locale
  return (typeof navigator !== 'undefined' && navigator.language) || 'id-ID'
}

// Nama & bendera negara utk indikator lokasi di sidebar.
export function detectCountryInfo(locale) {
  const manual = negaraManual()
  if (manual) return { code: manual, manual: true, ...NEGARA[manual] }

  const loc = String(locale || (typeof navigator !== 'undefined' ? navigator.language : '') || '').toLowerCase()
  if (loc.startsWith('id') || loc.includes('id') || loc.startsWith('in')) {
    return { code: 'ID', manual: false, ...NEGARA.ID }
  }

  const tz = detectTimezone().toLowerCase()
  let code = COUNTRY_BY_TZ[tz]
  // Khusus Asia/Bangkok (UTC+7): jika locale bukan bahasa Thai, arahkan ke ID (WIB)
  // karena zona waktu (UTC+7:00) Bangkok, Hanoi, Jakarta adalah standar default Windows di Indonesia.
  if (tz === 'asia/bangkok' && !loc.startsWith('th')) {
    code = 'ID'
  }

  if (!code) {
    const part = loc.split('-')[1]?.toUpperCase()
    code = part && CURRENCY_BY_COUNTRY[part] ? part : 'ID'
  }
  const data = NEGARA[code]
  if (data) return { code, manual: false, ...data }
  return { code: 'ID', manual: false, ...NEGARA.ID }
}

// ===== Mata uang aktif (cache modul) =====
// Semua formatter nominal membaca ini supaya satu pilihan lokasi otomatis
// berlaku di seluruh app. Cache di-reset oleh simpanNegaraManual().
let _uang = null

export function uangAktif() {
  if (!_uang) {
    const info = detectCountryInfo(typeof navigator !== 'undefined' ? navigator.language : 'id-ID')
    _uang = { currency: info.currency, symbol: info.symbol, locale: detectLocale() }
  }
  return _uang
}

// Simbol mata uang aktif ("Rp"/"US$"/…) utk label prefix input & judul kolom.
export function simbolUang() {
  return uangAktif().symbol
}

// ===== Money Changer: konversi tampilan & input <-> basis akun =====
export function rasioKursTampil(kursSnapshot = null) {
  const basisSnap = kursSnapshot?.basis && /^[A-Z]{3}$/.test(String(kursSnapshot.basis).toUpperCase())
    ? String(kursSnapshot.basis).toUpperCase()
    : null
  const basis = basisSnap || bacaBasisMataUang()
  const { currency } = uangAktif()
  if (!basis || basis === currency) return 1
  const r = ambilRasioKurs(basis, currency, kursSnapshot)
  if (!Number.isFinite(r)) {
    // Seharusnya tidak terjadi setelah whitelist basis (kurs.js): basis dan
    // mata uang tampil selalu punya kurs. Bila data lama/corrupt lolos,
    // tampilkan nilai basis apa adanya dan catat — jangan pernah mengarang rasio.
    console.warn('[kurs] Rasio tidak diketahui, tampil tanpa konversi:', basis, '->', currency)
    return 1
  }
  return r
}

export function konversiUntukTampil(n, kursSnapshot = null) {
  const v = Number(n) || 0
  const r = rasioKursTampil(kursSnapshot)
  const res = r === 1 ? v : v * r
  return Math.abs(res) < 1e-9 ? 0 : res
}

export function konversiKeBasis(n, kursSnapshot = null) {
  const v = Number(n) || 0
  const r = rasioKursTampil(kursSnapshot)
  const raw = r === 1 ? v : v / r
  const basis = (kursSnapshot?.basis && /^[A-Z]{3}$/.test(String(kursSnapshot.basis).toUpperCase()))
    ? String(kursSnapshot.basis).toUpperCase()
    : (bacaBasisMataUang() || 'IDR')
  const d = desimalMataUang(basis)
  const faktor = d > 0 ? 10 ** d : 1
  const res = Math.round(raw * faktor) / faktor
  if (!Number.isFinite(res)) return 0
  return Math.max(-MAX_NOMINAL, Math.min(MAX_NOMINAL, res))
}

function jumlahDesimalFormat(currency, absVal) {
  const maksDes = desimalMataUang(currency)
  if (maksDes > 0 && absVal > 0 && absVal < 0.01) return 4
  return maksDes
}

// Angka bergrup tanpa simbol ("1.234.500" / "73.49") mengikuti locale & kurs aktif.
export function formatNominal(n, { kursSnapshot = null } = {}) {
  const { currency, locale } = uangAktif()
  const v = konversiUntukTampil(n, kursSnapshot)
  const dec = jumlahDesimalFormat(currency, Math.abs(v))
  return v.toLocaleString(locale, { maximumFractionDigits: dec })
}

// Format nominal sesuai currency: "Rp 1.000" / "US$ 1.000" / "S$ 1.000", dst.
// `compact` dipakai utk sumbu y (Rp 1rb / 1.000) — pakai Intl currency formatter.
export function formatCurrency(n, currency = 'IDR', locale = 'id-ID', { compact = false } = {}) {
  const v = Number(n) || 0
  const abs = Math.abs(v)
  const maksDes = jumlahDesimalFormat(currency, abs)
  try {
    if (compact) {
      // Ubah jadi format ribuan ringkas: ID "1rb"/"2,5jt"/"1M" (miliar),
      // EN "1K"/"2.5M"/"1B" — akhirannya dari kamus, bukan teks tetap.
      if (abs >= 1e9) return `${(v / 1e9).toLocaleString(locale, { maximumFractionDigits: 1 })}${t('format_singkat_miliar')}`
      if (abs >= 1e6) return `${(v / 1e6).toLocaleString(locale, { maximumFractionDigits: 1 })}${t('format_singkat_juta')}`
      if (abs >= 1e3) return `${(v / 1e3).toLocaleString(locale, { maximumFractionDigits: 1 })}${t('format_singkat_ribu')}`
      return v.toLocaleString(locale, { maximumFractionDigits: maksDes })
    }
    const sym = symbolForCurrency(currency)
    return `${sym} ${v.toLocaleString(locale, { maximumFractionDigits: maksDes })}`
  } catch {
    return `${v.toLocaleString(locale)}`
  }
}

// Simbol per mata uang utk tampilan "Rp"/"US$"/"S$", bukan format default Intl
// (yg bisa menghasilkan spasi / posisi berbeda-beda antar locale).
export function symbolForCurrency(currency) {
  const map = {
    IDR: 'Rp', USD: 'US$', SGD: 'S$', MYR: 'RM', CAD: 'C$', GBP: '£',
    AUD: 'A$', PHP: '₱', THB: '฿', INR: '₹', VND: '₫', EUR: '€', JPY: '¥', NZD: 'NZ$',
    KRW: '₩', CNY: '¥', HKD: 'HK$', TWD: 'NT$', LKR: 'Rs', BDT: '৳', PKR: '₨', NPR: '₨',
  }
  return map[currency] || currency
}

// Formatter nominal utama seluruh app: pakai simbol, kurs aktif, & grouping mata uang aktif.
// (Nama historis "Rupiah" dipertahankan agar call site tidak perlu diubah.)
export function formatRupiah(n, { tanda = false, kursSnapshot = null } = {}) {
  const { currency, locale } = uangAktif()
  const sym = symbolForCurrency(currency)
  const v = konversiUntukTampil(n, kursSnapshot)
  const absVal = Math.abs(v)
  const abs = absVal.toLocaleString(locale, { maximumFractionDigits: jumlahDesimalFormat(currency, absVal) })
  // Simbol menempel ke angka tanpa spasi (konvensi "Rp1.000"): kolom nominal
  // jadi rapat dan tidak bolak-balik lebar saat negara diganti.
  if (tanda) return `${v < 0 ? '−' : '+'} ${sym}${abs}`
  return `${v < 0 ? '− ' : ''}${sym}${abs}`
}

export const MAX_NOMINAL = 999_999_999_999_999

function clampNominalPositif(n) {
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(MAX_NOMINAL, Math.round(n))
}

// "12.500" -> 12500 ; menerima input bebas (bilangan bulat non-negatif)
export function parseNominal(str) {
  if (typeof str === 'number') return clampNominalPositif(str)
  const digits = String(str ?? '').replace(/\D/g, '')
  return digits ? clampNominalPositif(Number(digits)) : 0
}

// Versi bertanda untuk koreksi saldo rekening (mengizinkan saldo negatif/overdraft)
export function parseNominalBertanda(str) {
  if (typeof str === 'number') {
    if (!Number.isFinite(str)) return 0
    return Math.max(-MAX_NOMINAL, Math.min(MAX_NOMINAL, Math.round(str)))
  }
  const raw = String(str ?? '').trim()
  if (!raw) return 0
  const negatif = raw.startsWith('-') || raw.startsWith('−')
  const abs = parseNominal(raw)
  if (abs === 0) return 0
  return negatif ? -abs : abs
}

// Parser angka toleran untuk sumber eksternal (XLSX/CSV/JSON/OCR):
// membedakan akhiran desimal 1-2 digit ("50000.00", "50.000,50") dari ribuan ("50.000").
// Sen dipertahankan (pembulatan 2 desimal, bukan ke bulat) — R-02 re-audit.
function bulatDuaDesimal(n) {
  return Math.round(n * 100) / 100
}

export function parseAngkaEksternal(val) {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return 0
    return Math.max(-MAX_NOMINAL, Math.min(MAX_NOMINAL, bulatDuaDesimal(val)))
  }
  const raw = String(val ?? '').trim()
  if (!raw) return 0
  const negatif = raw.startsWith('-') || raw.startsWith('−')
  const s = raw.replace(/[^\d.,]/g, '')
  if (!s) return 0
  const mDec = s.match(/^([\d.,]+)[.,](\d{1,2})$/)
  if (mDec) {
    const bulat = mDec[1].replace(/[.,]/g, '')
    const num = Number(`${bulat || 0}.${mDec[2]}`)
    if (!Number.isFinite(num)) return 0
    const clamped = Math.min(MAX_NOMINAL, bulatDuaDesimal(num))
    return negatif ? -clamped : clamped
  }
  const digits = s.replace(/[.,]/g, '')
  const num = digits ? Math.min(MAX_NOMINAL, Number(digits)) : 0
  if (!Number.isFinite(num) || num === 0) return 0
  return negatif ? -num : num
}

// Untuk input live: angka -> "12.500" (grouping mengikuti locale aktif)
export function formatRibuanInput(str) {
  const v = parseNominal(str)
  return v ? v.toLocaleString(uangAktif().locale) : ''
}

// Untuk input korreksi saldo bertanda (mempertahankan tanda '-' & angka '0')
export function formatRibuanInputBertanda(str) {
  if (typeof str === 'number') {
    if (!Number.isFinite(str)) return ''
    if (str === 0) return '0'
    const clamped = parseNominalBertanda(str)
    return `${clamped < 0 ? '-' : ''}${Math.abs(clamped).toLocaleString(uangAktif().locale)}`
  }
  const raw = String(str ?? '').trim()
  if (!raw) return ''
  if (raw === '-' || raw === '−') return '-'
  const negatif = raw.startsWith('-') || raw.startsWith('−')
  const v = parseNominal(raw)
  if (!v) return raw.includes('0') ? '0' : (negatif ? '-' : '')
  return `${negatif ? '-' : ''}${v.toLocaleString(uangAktif().locale)}`
}

// ===== Helper Input Desimal Aman untuk Money Changer (mendukung sen seperti US$10.50) =====
function pemisahDesimalLocale(locale) {
  try {
    return (1.1).toLocaleString(locale).includes(',') ? ',' : '.'
  } catch {
    return '.'
  }
}

/**
 * Sanitasi teks yang diketik user pada kolom nominal: menjaga 1 pemisah desimal
 * & hingga 2 digit desimal bila mata uang aktif memakai sen (USD, SGD, MYR, EUR, dst.).
 */
export function sanitizeKetikNominal(str) {
  const { currency, locale } = uangAktif()
  const dMaks = desimalMataUang(currency)
  if (dMaks === 0) return formatRibuanInput(str)

  const raw = String(str ?? '')
  const sep = pemisahDesimalLocale(locale)
  const idx = raw.indexOf(sep)
  if (idx === -1) {
    return formatRibuanInput(raw)
  }

  const intDigits = raw.slice(0, idx).replace(/\D/g, '')
  const fracDigits = raw.slice(idx + 1).replace(/\D/g, '').slice(0, dMaks)
  const intVal = intDigits ? clampNominalPositif(Number(intDigits)) : 0
  const intFormatted = intVal.toLocaleString(locale)
  return `${intFormatted}${sep}${fracDigits}`
}

export function sanitizeKetikNominalBertanda(str) {
  const { currency } = uangAktif()
  const dMaks = desimalMataUang(currency)
  if (dMaks === 0) return formatRibuanInputBertanda(str)

  const raw = String(str ?? '').trim()
  if (!raw) return ''
  if (raw === '-' || raw === '−') return '-'
  const negatif = raw.startsWith('-') || raw.startsWith('−')
  const badan = sanitizeKetikNominal(raw.replace(/^[-−]/, ''))
  if (!badan) return raw.includes('0') ? '0' : (negatif ? '-' : '')
  return `${negatif ? '-' : ''}${badan}`
}

export function parseInputTampil(str) {
  const { currency, locale } = uangAktif()
  const dMaks = desimalMataUang(currency)
  if (dMaks === 0) return parseNominal(str)
  if (typeof str === 'number') {
    if (!Number.isFinite(str) || str <= 0) return 0
    const faktor = 10 ** dMaks
    return Math.min(MAX_NOMINAL, Math.round(str * faktor) / faktor)
  }

  const raw = String(str ?? '').trim()
  if (!raw) return 0
  const sep = pemisahDesimalLocale(locale)
  const lain = sep === '.' ? ',' : '.'
  // 1) Pemisah locale ada: pemisah TERAKHIR adalah desimal, sisanya ribuan
  //    ("1.234,56" de-DE dan "1,234.56" en-US sama-sama 1234.56).
  const idx = raw.lastIndexOf(sep)
  if (idx !== -1) {
    const intDigits = raw.slice(0, idx).replace(/\D/g, '') || '0'
    const fracDigits = raw.slice(idx + 1).replace(/\D/g, '').slice(0, dMaks)
    const num = Number(`${intDigits}.${fracDigits || '0'}`)
    if (!Number.isFinite(num) || num <= 0) return 0
    return Math.min(MAX_NOMINAL, num)
  }
  // 2) Pemisah locale tidak ada, tapi pemisah lain ada — jangan buang diam-diam
  //    lewat parseNominal (itu yang membuat "10.50" de-DE jadi 1050, R-03).
  //    Tentukan dari ekor setelah pemisah terakhir: 1-2 digit = desimal,
  //    0 digit = sedang diketik, 3+ digit = ribuan.
  const idxLain = raw.lastIndexOf(lain)
  if (idxLain !== -1) {
    const ekor = raw.slice(idxLain + 1).replace(/\D/g, '')
    if (ekor.length >= 1 && ekor.length <= 2) {
      const intDigits = raw.slice(0, idxLain).replace(/\D/g, '') || '0'
      const num = Number(`${intDigits}.${ekor}`)
      if (!Number.isFinite(num) || num <= 0) return 0
      return Math.min(MAX_NOMINAL, num)
    }
    if (ekor.length === 0) {
      const intDigits = raw.slice(0, idxLain).replace(/\D/g, '') || '0'
      const num = Number(intDigits)
      if (!Number.isFinite(num) || num <= 0) return 0
      return Math.min(MAX_NOMINAL, num)
    }
  }
  // 3) Tanpa pemisah yang bisa dibaca: hanya digit (ribuan sudah dibuang).
  return parseNominal(raw)
}

export function parseInputTampilBertanda(str) {
  const { currency } = uangAktif()
  const dMaks = desimalMataUang(currency)
  if (dMaks === 0) return parseNominalBertanda(str)
  if (typeof str === 'number') {
    if (!Number.isFinite(str)) return 0
    const faktor = 10 ** dMaks
    return Math.max(-MAX_NOMINAL, Math.min(MAX_NOMINAL, Math.round(str * faktor) / faktor))
  }
  const raw = String(str ?? '').trim()
  if (!raw) return 0
  const negatif = raw.startsWith('-') || raw.startsWith('−')
  const abs = parseInputTampil(raw)
  if (abs === 0) return 0
  return negatif ? -abs : abs
}

export function formatInputTampil(nilaiDasar, { kursSnapshot = null } = {}) {
  if (nilaiDasar === '' || nilaiDasar === null || nilaiDasar === undefined) return ''
  const num = Number(nilaiDasar)
  if (!Number.isFinite(num) || num <= 0) return ''
  const { currency, locale } = uangAktif()
  const v = konversiUntukTampil(num, kursSnapshot)
  const dMaks = desimalMataUang(currency)
  const faktor = dMaks > 0 ? 10 ** dMaks : 1
  const dibulat = Math.round(v * faktor) / faktor
  if (!dibulat) return ''
  return dibulat.toLocaleString(locale, { maximumFractionDigits: dMaks })
}

// Edit transaksi: bila angka tampil tidak berubah dari nilai awal, pakai
// jumlah basis asli — jangan putar lewat tampil lalu konversi balik, karena
// pembulatan 2 desimal menggerogoti jumlah (R-04 re-audit: Rp100.000 yang
// tampil "5.95" kembali sebagai Rp99.960 bila dihitung ulang).
// Mode selain 'edit' (baru/salin) selalu konversi biasa.
export function jumlahSimpanDariTampil(teksTampil, { mode, jumlahBasisAsli, teksAwalTampil, kursSnapshot = null } = {}) {
  const nTampil = parseInputTampil(teksTampil)
  if (mode === 'edit' && Number.isFinite(jumlahBasisAsli) && jumlahBasisAsli > 0 && teksAwalTampil != null) {
    const nAwal = parseInputTampil(teksAwalTampil)
    if (nTampil > 0 && nTampil === nAwal) return jumlahBasisAsli
  }
  return konversiKeBasis(nTampil, kursSnapshot)
}

export function formatInputTampilBertanda(nilaiDasar) {
  if (nilaiDasar === '' || nilaiDasar === null || nilaiDasar === undefined) return ''
  const num = Number(nilaiDasar)
  if (!Number.isFinite(num)) return ''
  if (num === 0) return '0'
  const { currency, locale } = uangAktif()
  const v = konversiUntukTampil(num)
  const dMaks = desimalMataUang(currency)
  const faktor = dMaks > 0 ? 10 ** dMaks : 1
  const dibulat = Math.round(v * faktor) / faktor
  if (dibulat === 0) return '0'
  return `${dibulat < 0 ? '-' : ''}${Math.abs(dibulat).toLocaleString(locale, { maximumFractionDigits: dMaks })}`
}

export function isoHariIni() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Jam lokal saat pengguna menekan simpan. Dipakai bila field jam dikosongkan.
export function jamSekarang() {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// Hanya terima HH:mm dari <input type="time">; selain itu dianggap kosong.
export function jamValid(jam) {
  return typeof jam === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(jam.trim()) ? jam.trim() : ''
}

export function isoDari(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function tanggalKalenderValid(y, bln, tgl) {
  const dt = new Date(y, bln - 1, tgl)
  return dt.getFullYear() === y && dt.getMonth() === bln - 1 && dt.getDate() === tgl
}

// Parse tanggal YYYY-MM-DD secara aman (kembalikan null bila format/kalender tidak valid).
export function parseTanggalIsoAman(iso) {
  if (typeof iso !== 'string') return null
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return null
  const y = Number(m[1]), bln = Number(m[2]), tgl = Number(m[3])
  if (!tanggalKalenderValid(y, bln, tgl)) return null
  return new Date(y, bln - 1, tgl)
}

// Pastikan nilai tanggal selalu dalam format kanonik YYYY-MM-DD
export function kanonikTanggal(val) {
  if (!val) return isoHariIni()
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    const s = val.trim()
    return parseTanggalIsoAman(s) ? s : isoHariIni()
  }
  if (typeof val === 'string') {
    const s = val.trim()
    const m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/)
    if (m) {
      let y = Number(m[3])
      if (y < 100) y += 2000
      const bln = Number(m[2])
      const tgl = Number(m[1])
      if (tanggalKalenderValid(y, bln, tgl)) {
        return `${y}-${String(bln).padStart(2, '0')}-${String(tgl).padStart(2, '0')}`
      }
    }
  }
  const d = val instanceof Date ? val : new Date(val)
  if (!isNaN(d.getTime())) {
    return isoDari(d)
  }
  return isoHariIni()
}

function bahasaTanggalAktif(lang) {
  if (lang === 'en' || lang === 'id') return lang
  // Sumber yang sama dengan UI (termasuk deteksi bahasa browser saat belum
  // ada pilihan tersimpan) — dulu hanya membaca localStorage, jadi kunjungan
  // pertama dari browser Inggris menampilkan UI Inggris tapi tanggal Indonesia.
  return bacaBahasaAktif()
}

// Satu-satunya format tanggal yang tampil di seluruh aplikasi: "17 Nov 2026".
// Opsi `singkat` memakai tahun dua digit: "17 Nov 26". Bulan selalu singkat
// supaya hasilnya sama di bahasa ID maupun EN (Nov tetap Nov).
export function tanggalTampil(iso, { lang = null, singkat = false } = {}) {
  const b = bahasaTanggalAktif(lang)
  let d = parseTanggalIsoAman(iso)
  if (!d && iso) {
    const dObj = new Date(iso)
    if (!isNaN(dObj.getTime())) d = dObj
  }
  if (!d) return typeof iso === 'string' && iso ? iso : '—'
  return new Intl.DateTimeFormat(b === 'en' ? 'en-US' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    year: singkat ? '2-digit' : 'numeric',
  }).format(d)
}

// Hari Ini / Kemarin dipertahankan, tanggal lain memakai format kanonik
// `tanggalTampil` (17 Nov 2026). Perbandingan memakai ISO lokal yang sudah
// kanonik, jadi tidak terpengaruh timezone server.
export function tanggalRelatifLabel(iso, lang = null) {
  const b = bahasaTanggalAktif(lang)
  if (!iso) return b === 'en' ? 'No date' : 'Tanpa tanggal'
  if (iso === isoHariIni()) return b === 'en' ? 'Today' : 'Hari Ini'
  const kemarin = new Date()
  kemarin.setDate(kemarin.getDate() - 1)
  if (iso === isoDari(kemarin)) return b === 'en' ? 'Yesterday' : 'Kemarin'
  return tanggalTampil(iso, { lang: b })
}

export function tanggalLabel(iso, lang = null) {
  return tanggalRelatifLabel(iso, lang)
}

export function tanggalPendek(iso, lang = null) {
  if (!iso) return '—'
  return tanggalTampil(iso, { lang })
}

// Rentang tanggal untuk chip filter. 'semua' -> null (tanpa batas).
export function rangeForFilter(chip, rentang = {}) {
  const now = new Date()
  const today = isoHariIni()
  switch (chip) {
    case 'hari':
      return { start: today, end: today }
    case '7hari': {
      const d = new Date(now)
      d.setDate(d.getDate() - 6)
      return { start: isoDari(d), end: today }
    }
    case '30hari': {
      const d = new Date(now)
      d.setDate(d.getDate() - 29)
      return { start: isoDari(d), end: today }
    }
    case 'minggu': {
      const d = new Date(now)
      const day = (d.getDay() + 6) % 7 // Senin = 0
      d.setDate(d.getDate() - day)
      return { start: isoDari(d), end: today }
    }
    case 'bulan': {
      const awal = new Date(now.getFullYear(), now.getMonth(), 1)
      const akhir = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      return { start: isoDari(awal), end: isoDari(akhir) }
    }
    case 'tahun':
      return { start: `${now.getFullYear()}-01-01`, end: `${now.getFullYear()}-12-31` }
    case 'rentang': {
      const start = rentang.start || '0000-01-01'
      const end = rentang.end || '9999-12-31'
      return start <= end ? { start, end } : { start: end, end: start }
    }
    default:
      return null // semua
  }
}
