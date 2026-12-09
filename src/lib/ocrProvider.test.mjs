// Uji unit ocrProvider: hanya engine lokal dan Gemini.
// Jalankan: node src/lib/ocrProvider.test.mjs
import {
  bacaOcrConfig,
  simpanOcrConfig,
  scanDokumenKeuangan,
  bacaGeminiKey,
  simpanGeminiKey,
  hapusGeminiKey,
  pilihMerchantKeterangan,
  validasiFileStruk,
} from './ocrProvider.js'

let lulus = 0
let gagal = 0
const galat = []

function cek(nama, dapat, harap) {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else {
    gagal++
    galat.push(`  ✗ ${nama}\n      harap: ${JSON.stringify(harap)}\n      dapat: ${JSON.stringify(dapat)}`)
  }
}

// Mock localStorage untuk Node.
const mockStorage = {}
globalThis.window = {
  localStorage: {
    getItem: (k) => mockStorage[k] ?? null,
    setItem: (k, v) => { mockStorage[k] = String(v) },
    removeItem: (k) => { delete mockStorage[k] },
  },
}

// Default engine lokal.
cek('default engine lokal', bacaOcrConfig().engine, 'local')
cek('default belum ada kunci Gemini', bacaOcrConfig().hasGeminiKey, false)

// Engine lama apa pun dimigrasikan ke lokal dan kuncinya dibersihkan.
for (const lama of ['auto', 'unlimited', 'ppocr']) {
  mockStorage.myduit_ocr_engine = lama
  mockStorage.myduit_ocr_puter_provider = 'mistral'
  mockStorage.myduit_ocr_endpoint = 'https://ocr.example.com'
  mockStorage.myduit_ocr_crop_mode = 'base'
  cek(`engine lama ${lama} menjadi lokal`, bacaOcrConfig().engine, 'local')
  cek(`kunci lama ${lama} dibersihkan`, [
    mockStorage.myduit_ocr_puter_provider,
    mockStorage.myduit_ocr_endpoint,
    mockStorage.myduit_ocr_crop_mode,
  ], [undefined, undefined, undefined])
}

// Hanya local/gemini yang bisa disimpan.
simpanOcrConfig({ engine: 'gemini' })
cek('simpan engine gemini', bacaOcrConfig().engine, 'gemini')
simpanOcrConfig({ engine: 'unlimited' })
cek('simpan engine asing menjadi lokal', bacaOcrConfig().engine, 'local')

// Kunci Gemini tetap tersimpan dan terbaca config.
hapusGeminiKey()
cek('kunci Gemini awal kosong', bacaGeminiKey(), '')
simpanGeminiKey('AIzaSyTestKey')
cek('kunci Gemini tersimpan', bacaGeminiKey(), 'AIzaSyTestKey')
cek('hasGeminiKey terbaca', bacaOcrConfig().hasGeminiKey, true)
hapusGeminiKey()

// Jalur Gemini tetap bekerja lewat scanDokumenKeuangan.
const fetchAsli = globalThis.fetch
try {
  globalThis.fetch = async (url) => {
    if (String(url).includes('generativelanguage.googleapis.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  merchant: 'Warung Bakso',
                  tanggal: '2026-11-13',
                  total: 32000,
                  jenis: 'pengeluaran',
                  barang: [{ nama: 'Bakso Urat', qty: 1, harga: 32000 }],
                }),
              }],
            },
          }],
        }),
      }
    }
    return { ok: false, status: 503, statusText: 'Service Unavailable', json: async () => ({}) }
  }
  const dummy = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const hasil = await scanDokumenKeuangan(dummy, { engine: 'gemini', geminiApiKey: 'AIzaSyTestKey' })
  cek('engine Gemini menghasilkan gemini-flash', hasil.engine, 'gemini-flash')
  cek('total Gemini terbaca', hasil.total, 32000)
} finally {
  globalThis.fetch = fetchAsli
}

const vote = pilihMerchantKeterangan([
  { merchant: 'seventwo.id', keterangan: 'Kemeja Premium Toyobo 1pcs', confidence: 80 },
  { merchant: 'Power Shop seventwo.id LIVE', keterangan: 'Sampah OCR panjang sekali tidak jelas', confidence: 70 },
  { merchant: 'seventwo.id', keterangan: 'Kemeja Premium Toyobo', confidence: 75 },
])
cek('voting merchant mayoritas', vote.merchant, 'seventwo.id')
cek('keterangan medoid bukan terpanjang', vote.keterangan.startsWith('Kemeja Premium Toyobo'), true)

// Validasi file struk: type kosong dari sebagian Android tetap diterima bila ekstensi gambar
cek('file jpg type kosong diterima', validasiFileStruk({ name: 'struk.jpg', type: '', size: 1000 }), null)
cek('file txt ditolak', typeof validasiFileStruk({ name: 'catatan.txt', type: 'text/plain', size: 1000 }), 'string')
cek('file heic ditolak dengan pesan format', /HEIC/.test(validasiFileStruk({ name: 'foto.heic', type: 'image/heic', size: 1000 }) || ''), true)
cek('file >15MB ditolak', typeof validasiFileStruk({ name: 'besar.png', type: 'image/png', size: 16 * 1024 * 1024 }), 'string')
cek('file png normal diterima', validasiFileStruk({ name: 'struk.png', type: 'image/png', size: 1000 }), null)

console.log(`\n=== UJI OCR PROVIDER: ${lulus} lulus, ${gagal} gagal ===`)
if (gagal) {
  console.log(galat.join('\n'))
  process.exit(1)
}
console.log('Semua uji provider OCR lulus.')
