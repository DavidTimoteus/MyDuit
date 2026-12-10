/**
 * ocrProvider.js — Provider OCR MyDuit.
 *
 * Hanya dua engine:
 *  - Lokal: Tesseract.js di perangkat (Gundam Dynamic Tiling), offline.
 *  - Gemini: Google Gemini Vision dengan API key milik pengguna (BYOK).
 */

import { bacaStruk, parseTeksStruk } from './ocrStruk.js'
import { perkayaHasilStruk } from './perkayaStruk.js'
import { saringHasilOcr } from './saringGarble.js'
import {
  bacaGeminiKey,
  simpanGeminiKey,
  hapusGeminiKey,
  ujiKoneksiGemini,
  panggilGeminiVision,
} from './geminiOcr.js'

export { bacaGeminiKey, simpanGeminiKey, hapusGeminiKey, ujiKoneksiGemini }

const STORAGE_KEY_ENGINE = 'myduit_ocr_engine'
// Kunci engine lama (Auto/Puter/endpoint/crop) dibersihkan saat config dibaca
// supaya preferensi lama tidak menghidupkan jalur yang sudah dihapus.
const KUNCI_ENGINE_LAMA = ['myduit_ocr_puter_provider', 'myduit_ocr_endpoint', 'myduit_ocr_crop_mode']

function normalisasiEngine(engine) {
  return engine === 'gemini' ? 'gemini' : 'local'
}


const normVote = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
function tokenF1Vote(a, b) {
  const A = new Set(normVote(a).split(' ').filter(Boolean))
  const B = new Set(normVote(b).split(' ').filter(Boolean))
  if (!A.size || !B.size) return 0
  const sama = [...A].filter((x) => B.has(x)).length
  return (2 * sama) / (A.size + B.size)
}

/**
 * Voting merchant + keterangan dari kandidat OCR selaras yang sudah
 * diperkaya profil. Merchant: mayoritas ternormalisasi berbobot
 * confidence. Keterangan: medoid (paling mirip kandidat lain), bukan
 * yang terpanjang, supaya duplikasi gabungan tidak menang.
 */
export function pilihMerchantKeterangan(kandidatHasil) {
  const daftar = (kandidatHasil || []).filter(Boolean)
  // Brand minimarket dikenal menang atas voting garble header
  // ("AMGPANDAN" pernah mengalahkan Indomaret yang terbaca di kandidat lain).
  const brand = daftar.map((h) => h.merchant).find((m) => /^(indomaret|alfamart|alfamidi)$/i.test(String(m || '').trim()))
  const hitung = new Map()
  for (const h of daftar) {
    const kunci = normVote(h.merchant)
    if (!kunci) continue
    const lama = hitung.get(kunci) || { nilai: h.merchant, skor: 0 }
    lama.skor += 1 + (h.confidence || 0) / 100
    hitung.set(kunci, lama)
  }
  const merchant = [...hitung.values()].sort((a, b) => b.skor - a.skor)[0]?.nilai
  const berKeterangan = daftar.filter((h) => h.keterangan && !/^(struk|change|changed|jumlah item)$/i.test(h.keterangan.trim()))
  const keterangan = berKeterangan
    .map((h) => ({
      nilai: h.keterangan,
      skor: berKeterangan.reduce((s, o) => s + tokenF1Vote(h.keterangan, o.keterangan), 0) + (h.confidence || 0) / 1000,
    }))
    .sort((a, b) => b.skor - a.skor)[0]?.nilai
  return { merchant: brand || merchant, keterangan }
}

/**
 * Baca konfigurasi OCR aktif dari LocalStorage.
 * Engine lama apa pun selain Gemini dimigrasikan ke engine lokal.
 * @returns {{ engine: 'local'|'gemini', hasGeminiKey: boolean }}
 */
export function bacaOcrConfig() {
  let engine = 'local'
  let hasGeminiKey = false
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      engine = normalisasiEngine(window.localStorage.getItem(STORAGE_KEY_ENGINE))
      for (const kunci of KUNCI_ENGINE_LAMA) window.localStorage.removeItem(kunci)
      hasGeminiKey = Boolean(bacaGeminiKey())
    }
  } catch {
    /* abaikan */
  }
  return { engine, hasGeminiKey }
}

/**
 * Simpan preferensi engine OCR. Nilai selain Gemini selalu menjadi lokal.
 * @param {{ engine?: 'local'|'gemini' }} config
 */
export function simpanOcrConfig(config = {}) {
  try {
    if (typeof window !== 'undefined' && window.localStorage && config.engine) {
      window.localStorage.setItem(STORAGE_KEY_ENGINE, normalisasiEngine(config.engine))
    }
  } catch {
    /* abaikan */
  }
}

/**
 * Pindai dokumen keuangan/struk dengan engine lokal atau Gemini.
 *
 * @param {File|Blob|string} file
 * @param {object} options
 * @param {'local'|'gemini'} [options.engine]
 * @param {string} [options.geminiApiKey]
 * @param {(p: number) => void} [options.onProgress]
 * @returns {Promise<object>} Skema hasil terstruktur MyDuit
 */
/**
 * Validasi file struk sebelum OCR. Mengembalikan pesan kesalahan atau null.
 * Sebagian Android memberi file.type kosong untuk gambar galeri, jadi
 * ekstensi ikut diperiksa. HEIC ditolak eksplisit: Chrome/Gemini tidak
 * bisa mendekodenya dan pesan generik membingungkan pengguna.
 */
export function validasiFileStruk(file) {
  if (!file) return 'File harus berupa gambar (JPG/PNG/WebP).'
  const nama = String(file.name || '').toLowerCase()
  if (file.type === 'image/heic' || file.type === 'image/heif' || /\.(heic|heif)$/.test(nama)) {
    return 'Format HEIC belum didukung. Ubah ke JPG/PNG dulu, atau screenshot struknya lalu upload.'
  }
  const gambar = String(file.type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/.test(nama)
  if (!gambar) return 'File harus berupa gambar (JPG/PNG/WebP).'
  if (file.size > 15 * 1024 * 1024) return 'Gambar terlalu besar (maks 15 MB).'
  return null
}

export async function scanDokumenKeuangan(file, options = {}) {
  const engine = normalisasiEngine(options.engine || bacaOcrConfig().engine)
  const hasil =
    engine === 'gemini'
      ? await panggilGeminiVision(file, (options.geminiApiKey || bacaGeminiKey()).trim(), {
          onProgress: options.onProgress,
        })
      : await bacaStruk(file, options.onProgress).then((hasilLokal) => ({
          ...hasilLokal,
          engine: hasilLokal.modeProses === 'gundam' ? 'tesseract-gundam' : 'tesseract-local',
        }))
  // Pengayaan profil penerbit berlaku untuk kedua engine.
  const diperkaya = perkayaHasilStruk(hasil)
  let kandidatHasil = null
  if (engine === 'local' && hasil.kandidatTeksSelaras?.length) {
    kandidatHasil = hasil.kandidatTeksSelaras.map((k) =>
      perkayaHasilStruk({ ...parseTeksStruk(k.teks, { confidence: k.conf }), confidence: k.conf }))
    const { merchant, keterangan } = pilihMerchantKeterangan(kandidatHasil)
    if (merchant) diperkaya.merchant = merchant
    if (keterangan) diperkaya.keterangan = keterangan
    delete diperkaya.kandidatTeksSelaras
  }
  // Gerbang anti huruf liar: merchant/keterangan ragu dikosongkan, bukan
  // diisi garble ke form.
  return saringHasilOcr(diperkaya, kandidatHasil)
}
