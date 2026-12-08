/**
 * ocrProvider.js — Provider OCR MyDuit.
 *
 * Hanya dua engine:
 *  - Lokal: Tesseract.js di perangkat (Gundam Dynamic Tiling), offline.
 *  - Gemini: Google Gemini Vision dengan API key milik pengguna (BYOK).
 */

import { bacaStruk } from './ocrStruk.js'
import { perkayaHasilStruk } from './perkayaStruk.js'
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
  return perkayaHasilStruk(hasil)
}
