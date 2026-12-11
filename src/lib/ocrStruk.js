/**
 * ocrStruk.js — Pembacaan struk (OCR) yang berjalan 100% di browser.
 *
 * Mengapa Tesseract.js (bukan API cloud):
 *  - Aplikasi ini offline-first dan data keuangan pribadi; mengirim foto struk
 *    ke server pihak ketiga melanggar janji privasi app.
 *  - Tesseract.js memuat model ke Cache Storage → setelah pemakaian pertama,
 *    OCR tetap bekerja tanpa internet.
 *
 * Yang membuat "bisa membaca struk apa pun":
 *  1. Pra-proses gambar agresif (grayscale + kontras + auto-invert + upscale)
 *     supaya struk termal pudar, foto miring, atau struk gelap tetap terbaca.
 *  2. Dua pass OCR (PSM 6 "blok seragam" lalu PSM 4 "kolom") dan pilih hasil
 *     dengan skor keyakinan terbaik.
 *  3. Parser tahan-banting yang mengenali BANYAK format struk Indonesia:
 *     TOTAL/GRAND TOTAL/JUMLAH/BAYAR/TAGIHAN, tanggal (dd/mm/yyyy, dd-mm-yy,
 *     12 Okt 2026, 2026-10-12), dan pemisah ribuan (1.234.567 / 1,234,567 /
 *     1.234,56 / Rp).
 *  4. Pemilih angka total yang cerdas: buang angka yang jelas bukan total
 *     (nomor telepon, NPWP, tahun, jumlah item) dan prioritaskan angka setelah
 *     kata kunci total.
 *
 * Modul ini murni fungsi (tanpa React) supaya bisa diuji terpisah.
 */

import { cariBarang, petakanKategori, cariPembayar, cariTunai } from './strukMeta.js'
import { praProsesMutakhir } from './imageFilters.js'
import { t as tr } from './i18n.js'

// ===================== PRA-PROSES GAMBAR =====================

/**
 * Batas resolusi aman di mobile RAM hemat:
 * - Batas resolusi diset ~1.6 MP agar Android Webview / Chrome tidak OOM (Out Of Memory)
 *   saat memuat canvas berukuran besar bersamaan dengan Tesseract WASM.
 */
const MAKS_PIKSEL = 1_600_000
function hitungSkala(w0, h0, targetW) {
  let s = Math.max(1, targetW / (w0 || targetW))
  const totalPiksel = (w0 * s) * (h0 * s)
  if (totalPiksel > MAKS_PIKSEL) s *= Math.sqrt(MAKS_PIKSEL / totalPiksel)
  return s
}

/**
 * Kompresi citra kamera HP sebelum masuk ke memory canvas Tesseract.
 * Mencegah error 'Unable to complete previous operation due to low memory' pada Android Chrome.
 */
export async function kompresCitraAman(file, maxDim = 1600, quality = 0.85) {
  if (!file || !file.type.startsWith('image/')) return file
  // Jika ukuran file sudah di bawah 1.5MB, langsung lolos
  if (file.size < 1_500_000) return file

  try {
    const img = await muatGambar(file)
    const w0 = img.naturalWidth || img.width
    const h0 = img.naturalHeight || img.height
    const isTall = h0 / Math.max(1, w0) >= 2.2
    const maxW = isTall ? 1400 : maxDim
    const maxH = isTall ? 3800 : maxDim
    if (w0 <= maxW && h0 <= maxH) return file

    const skala = Math.min(maxW / w0, maxH / h0, 1)
    const w = Math.round(w0 * skala)
    const h = Math.round(h0 * skala)

    const cv = document.createElement('canvas')
    cv.width = w
    cv.height = h
    const ctx = cv.getContext('2d')
    ctx.drawImage(img, 0, 0, w, h)

    return await new Promise((resolve) => {
      cv.toBlob(
        (blob) => {
          if (!blob) return resolve(file)
          const nama = file.name ? file.name.replace(/\.[^.]+$/, '.jpg') : 'struk-opt.jpg'
          resolve(new File([blob], nama, { type: 'image/jpeg' }))
        },
        'image/jpeg',
        quality,
      )
    })
  } catch (err) {
    console.warn('[kompres-citra] fallback file asli:', err)
    return file
  }
}

/** Muat File/Blob menjadi HTMLImageElement. */
function muatGambar(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(tr('ocr_gambar_tidak_terbaca')))
    }
    img.src = url
  })
}

/**
 * Pra-proses: skala abu-abu, auto-kontras (percentile 2–98%), auto-invert bila
 * mayoritas gelap (struk difoto di tempat gelap / mode malam), lalu upscale ke
 * lebar minimal `targetW` (Tesseract akurat pada teks ~30px tinggi).
 * Mengembalikan canvas siap-OCR.
 */
/** Citra asli hanya diskalakan: screenshot digital bersih terbaca paling
 * akurat tanpa binarisasi; varian pra-proses lain tetap untuk foto struk. */
export function praProsesAsli(img, targetW = 1600) {
  const w0 = img.naturalWidth || img.width || targetW
  const h0 = img.naturalHeight || img.height || targetW
  const skala = hitungSkala(w0, h0, targetW)
  const cv = document.createElement('canvas')
  cv.width = Math.round(w0 * skala)
  cv.height = Math.round(h0 * skala)
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height)
  return cv
}

export function praProses(img, targetW = 1600) {
  const w0 = img.naturalWidth || img.width || targetW
  const h0 = img.naturalHeight || img.height || targetW
  const skala = hitungSkala(w0, h0, targetW)
  const w = Math.round(w0 * skala)
  const h = Math.round(h0 * skala)
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, w, h)

  const data = ctx.getImageData(0, 0, w, h)
  const px = data.data
  const n = w * h

  // 1) grayscale + histogram
  const abu = new Uint8ClampedArray(n)
  const hist = new Uint32Array(256)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const g = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0
    abu[j] = g
    hist[g]++
  }

  // 2) auto-kontras: buang 2% ekstrem, regangkan sisanya ke 0..255
  const batas = n * 0.02
  let lo = 0, hi = 255, acc = 0
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > batas) { lo = v; break } }
  acc = 0
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > batas) { hi = v; break } }
  const rentang = Math.max(1, hi - lo)

  // 3) deteksi gelap-terang: kalau median < 128, gambar cenderung gelap → invert
  let median = 128, acc2 = 0
  for (let v = 0; v < 256; v++) { acc2 += hist[v]; if (acc2 >= n / 2) { median = v; break } }
  const invert = median < 110

  for (let j = 0; j < n; j++) {
    let v = ((abu[j] - lo) / rentang) * 255
    if (invert) v = 255 - v
    v = v < 0 ? 0 : v > 255 ? 255 : v
    const k = j * 4
    px[k] = px[k + 1] = px[k + 2] = v
    px[k + 3] = 255
  }
  ctx.putImageData(data, 0, 0)
  return cv
}

/**
 * Box blur (rata-rata lokal) via integral image — O(w·h), dipakai untuk
 * threshold adaptif. Mengembalikan Float32Array rata-rata jendela (2r+1)².
 */
function boxBlur(g, w, h, r) {
  const I = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let s = 0
    for (let x = 0; x < w; x++) {
      s += g[y * w + x]
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r)
      out[y * w + x] =
        (I[(y1 + 1) * (w + 1) + x1 + 1] - I[y0 * (w + 1) + x1 + 1] -
          I[(y1 + 1) * (w + 1) + x0] + I[y0 * (w + 1) + x0]) /
        ((x1 - x0 + 1) * (y1 - y0 + 1))
    }
  }
  return out
}

/**
 * Pra-proses ADAPTIF (Sauvola lokal): hitung rata-rata & simpangan baku lokal
 * tiap piksel, lalu ambang T = m·(1 + k·(s/R − 1)). Jauh lebih tahan terhadap
 * foto struk dengan bayangan, latar ramai, atau pencahayaan tidak rata — pada
 * uji 100 struk Indonesia nyata (CORD) ini menaikkan akurasi total dari 32%
 * menjadi ~53% dibanding pra-proses kontras global.
 */
export function praProsesAdaptif(img, targetW = 2000) {
  const w0 = img.naturalWidth || img.width || targetW
  const h0 = img.naturalHeight || img.height || targetW
  const skala = hitungSkala(w0, h0, targetW)
  const w = Math.round(w0 * skala)
  const h = Math.round(h0 * skala)
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  cv.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, w, h)
  return sauvPiksel(cv)
}

/**
 * Deteksi bounding box area terang (bidang struk) pada versi kecil gambar.
 * Banyak foto struk punya latar gelap/ramai; memotong ke bidang struk sebelum
 * OCR menaikkan akurasi besar (pada uji CORD: 61% → 74%).
 * Mengembalikan { x0, y0, x1, y1 } ternormalisasi 0..1, atau null bila gagal.
 */
function deteksiBidang(img) {
  const aw = 320
  const skala = aw / (img.naturalWidth || img.width)
  const w = aw
  const h = Math.max(1, Math.round((img.naturalHeight || img.height) * skala))
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, w, h)
  const d = ctx.getImageData(0, 0, w, h)
  const p = d.data
  const n = w * h
  const g = new Uint8ClampedArray(n)
  for (let i = 0, j = 0; i < p.length; i += 4, j++) {
    g[j] = (p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114) | 0
  }
  // Ambang Otsu
  const hist = new Uint32Array(256)
  for (let j = 0; j < n; j++) hist[g[j]]++
  let sum = 0
  for (let v = 0; v < 256; v++) sum += v * hist[v]
  let sumB = 0, wB = 0, maks = 0, thr = 128
  for (let v = 0; v < 256; v++) {
    wB += hist[v]
    if (!wB) continue
    const wF = n - wB
    if (!wF) break
    sumB += v * hist[v]
    const mB = sumB / wB, mF = (sum - sumB) / wF
    const antara = wB * wF * (mB - mF) ** 2
    if (antara > maks) { maks = antara; thr = v }
  }
  // Baris/kolom dengan banyak piksel terang = area struk
  const baris = new Int32Array(h), kol = new Int32Array(w)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (g[y * w + x] > thr) { baris[y]++; kol[x]++ }
    }
  }
  const ambangB = w * 0.35, ambangK = h * 0.35
  let y0 = 0, y1 = h - 1, x0 = 0, x1 = w - 1
  while (y0 < h && baris[y0] < ambangB) y0++
  while (y1 > y0 && baris[y1] < ambangB) y1--
  while (x0 < w && kol[x0] < ambangK) x0++
  while (x1 > x0 && kol[x1] < ambangK) x1--
  // Tolak bila hasil deteksi terlalu kecil (kemungkinan salah deteksi)
  if (y1 - y0 < h * 0.3 || x1 - x0 < w * 0.3) return null
  return { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h }
}

/**
 * Pra-proses gabungan: deteksi bidang struk → crop → threshold adaptif Sauvola.
 * Ini varian terkuat untuk foto HP dengan latar ramai/gelap.
 */
export function praProsesCrop(img, targetW = 2000) {
  const b = deteksiBidang(img)
  const W0 = img.naturalWidth || img.width
  const H0 = img.naturalHeight || img.height
  const skala = hitungSkala(W0, H0, targetW)
  let sx = 0, sy = 0, sw = W0, sh = H0
  if (b) {
    const margin = 0.02
    sx = Math.max(0, b.x0 - margin) * W0
    sy = Math.max(0, b.y0 - margin) * H0
    sw = Math.min(1, b.x1 + margin) * W0 - sx
    sh = Math.min(1, b.y1 + margin) * H0 - sy
  }
  const w = Math.max(1, Math.round(sw * skala))
  const h = Math.max(1, Math.round(sh * skala))
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h)
  return sauvPiksel(cv)
}

/**
 * Pra-proses Otsu Binarization murni dengan normalisasi kontras tinggi.
 * Sangat unggul membaca teks struk termal yang pudar atau kontras rendah.
 */
export function praProsesOtsu(img, targetW = 2000) {
  const w0 = img.naturalWidth || img.width || targetW
  const h0 = img.naturalHeight || img.height || targetW
  const skala = hitungSkala(w0, h0, targetW)
  const w = Math.round(w0 * skala)
  const h = Math.round(h0 * skala)
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, w, h)
  const d = ctx.getImageData(0, 0, w, h)
  const p = d.data
  const n = w * h
  const g = new Uint8ClampedArray(n)
  const hist = new Uint32Array(256)
  for (let i = 0, j = 0; i < p.length; i += 4, j++) {
    const v = (p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114) | 0
    g[j] = v
    hist[v]++
  }
  let sum = 0
  for (let v = 0; v < 256; v++) sum += v * hist[v]
  let sumB = 0, wB = 0, maks = 0, thr = 128
  for (let v = 0; v < 256; v++) {
    wB += hist[v]
    if (!wB) continue
    const wF = n - wB
    if (!wF) break
    sumB += v * hist[v]
    const mB = sumB / wB, mF = (sum - sumB) / wF
    const antara = wB * wF * (mB - mF) ** 2
    if (antara > maks) { maks = antara; thr = v }
  }
  for (let j = 0; j < n; j++) {
    const val = g[j] > thr ? 255 : 0
    const k = j * 4
    p[k] = p[k + 1] = p[k + 2] = val
    p[k + 3] = 255
  }
  ctx.putImageData(d, 0, 0)
  return cv
}

/**
 * Threshold adaptif Sauvola di atas canvas grayscale yang sudah tergambar.
 * Dipisah agar bisa dipakai ulang oleh praProsesAdaptif & praProsesCrop.
 */
function sauvPiksel(cv) {
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  const w = cv.width, h = cv.height, n = w * h
  const data = ctx.getImageData(0, 0, w, h)
  const px = data.data
  const abu = new Uint8ClampedArray(n)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    abu[j] = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0
  }
  const r = Math.max(12, Math.round(Math.min(w, h) / 20))
  const rata = boxBlur(abu, w, h, r)
  const kuadrat = new Float32Array(n)
  for (let j = 0; j < n; j++) kuadrat[j] = abu[j] * abu[j]
  const rataKuadrat = boxBlur(kuadrat, w, h, r)
  for (let j = 0; j < n; j++) {
    const m = rata[j]
    const s = Math.sqrt(Math.max(0, rataKuadrat[j] - m * m))
    const T = m * (1 + 0.25 * (s / 128 - 1))
    const v = abu[j] > T ? 255 : 0
    const k = j * 4
    px[k] = px[k + 1] = px[k + 2] = v
    px[k + 3] = 255
  }
  ctx.putImageData(data, 0, 0)
  return cv
}

let workerCache = null
let workerObj = null
let progresOcr = null
// Epoch pembatalan: matikanOcr() menaikkan epoch dan menolak janji batal,
// supaya pipeline yang sedang menunggu recognize() worker yang sudah
// dimatikan berhenti SEKARANG. Tanpa ini recognize() tidak pernah selesai
// dan pipeline zombie menunggu timeout 60 detik (stresstest 10 Des 2026),
// lalu timeout-nya mengosongkan workerCache milik scan berikutnya.
let epochOcr = 0
let tolakBatalOcr = null
const PESAN_BATAL_OCR = 'Pemindaian dibatalkan.'
function janjiBatalOcr(epoch) {
  return new Promise((_, tolak) => {
    if (epoch !== epochOcr) tolak(new Error(PESAN_BATAL_OCR))
    else tolakBatalOcr = tolak
  })
}

/** Janji dengan batas waktu: OCR tidak boleh mentok tanpa kabar selamanya. */
export function denganBatasWaktu(janji, ms, pesan) {
  let timer
  return Promise.race([
    Promise.resolve(janji),
    new Promise((_, tolak) => { timer = setTimeout(() => { const e = new Error(pesan); e.kode = 'batas-waktu'; tolak(e) }, ms) }),
  ]).finally(() => clearTimeout(timer))
}

/**
 * Rentang progress jujur per tahap pipeline. Dulu progress diset 100%
 * SEBELUM fallback rotasi (6 OCR lagi tanpa update) sehingga tampak
 * mentok di 100% — sekarang 100% hanya saat benar-benar selesai.
 */
export function rentangProgresOcr(tahap, indeks, total) {
  const rentang = { tahap1: [0, 0.3], eskalasi: [0.3, 0.45], rotasi: [0.75, 0.24] }[tahap] || [0, 0.99]
  const n = Math.max(1, total)
  return { base: rentang[0] + (indeks / n) * rentang[1], span: rentang[1] / n }
}

async function ambilWorkerOcr() {
  const { createWorker } = await import('tesseract.js')
  if (!workerCache) {
    // Aset OCR same-origin (disalin saat build, lihat vite.config.js):
    // default Tesseract memuat worker+core dari CDN jsdelivr yang diblokir
    // CSP script-src 'self' sehingga scan gagal di HP.
    // Aset TIDAK diprecache SW (16MB); runtime-cache CacheFirst menyimpannya
    // sesudah unduhan pertama. Offline sebelum pernah unduh = gagal di sini,
    // jadi beri pesan yang benar, bukan "foto kurang terang".
    workerCache = denganBatasWaktu(
      createWorker(['ind', 'eng'], 1, {
        workerPath: '/ocr/worker.min.js',
        corePath: '/ocr',
        langPath: '/ocr/lang',
        logger: (m) => {
          if (m.status === 'recognizing text' && progresOcr) {
            progresOcr.cb?.(Math.min(0.99, progresOcr.base + m.progress * progresOcr.span))
          }
        },
      }),
      45000,
      tr('ocr_mesin_terlalu_lama'),
    ).then((w) => { workerObj = w; return w }).catch((e) => {
      workerCache = null
      workerObj = null
      const luring = typeof navigator !== 'undefined' && navigator.onLine === false
      throw new Error(luring
        ? tr('ocr_mesin_belum_terunduh')
        : tr('ocr_mesin_gagal_disiapkan', { error: e?.message || e }))
    })
  }
  return workerCache
}

/**
 * Panaskan worker OCR (unduh core+model bahasa ke runtime-cache SW dan
 * verifikasi siap) — dipanggil saat form dibuka selagi online supaya
 * scan offline berikutnya benar-benar jalan. Tidak melempar.
 */
export async function siapkanOcrOffline() {
  try {
    await ambilWorkerOcr()
    return true
  } catch {
    return false
  }
}

async function ocrSatu(worker, canvas, psm, epoch = epochOcr) {
  try {
    await Promise.race([
      worker.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: '1' }),
      janjiBatalOcr(epoch),
    ])
    const r = await Promise.race([
      denganBatasWaktu(
        worker.recognize(canvas),
        60000,
        tr('ocr_pembacaan_terlalu_lama'),
      ),
      janjiBatalOcr(epoch),
    ])
    const teks = r.data.text || ''
    return { psm, teks, conf: r.data.confidence || 0, alnum: (teks.match(/[A-Za-z0-9]/g) || []).length }
  } catch (e) {
    if (e?.message === PESAN_BATAL_OCR) throw e
    if (e?.kode === 'batas-waktu') { // kode, bukan teks: pesan ikut bahasa aktif
      // Worker macet: matikan supaya scan berikutnya mulai bersih,
      // dan lempar agar UI berhenti dengan pesan jelas (bukan mentok).
      // Hanya kosongkan cache bila worker ini masih yang terdaftar —
      // scan baru sesudah batal tidak boleh kehilangan worker-nya.
      if (workerObj === worker) { workerCache = null; workerObj = null }
      try { await worker.terminate() } catch { /* abaikan */ }
      throw e
    }
    return { psm, teks: '', conf: -1, alnum: 0, error: e?.message }
  }
}

/**
 * Skor kelengkapan field hasil parse (0..100). Dipakai gerbang adaptif:
 * hasil tahap pertama yang lengkap dan yakin tidak perlu OCR ulang dengan
 * semua varian pra-proses.
 */
export function skorKelengkapanHasil(hasil) {
  if (!hasil) return 0
  return (
    (hasil.total ? 30 : 0) +
    (hasil.tanggal ? 20 : 0) +
    (hasil.merchant ? 20 : 0) +
    (hasil.keterangan ? 20 : 0) +
    (hasil.jam ? 5 : 0) +
    (hasil.sumberBayar ? 5 : 0)
  )
}

// ===================== PARSER STRUK =====================

const BULAN_ID = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4,
  mei: 5, may: 5, jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, agt: 8, agustus: 8, aug: 8,
  sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, oct: 10,
  nov: 11, november: 11, des: 12, desember: 12, dec: 12,
}

/** Ubah "1.234.567" / "1,234,567" / "1 234 567" / "Rp 45.000" → 1234567 (integer). */
export function parseAngkaID(s) {
  if (s == null) return null
  let t = String(s).replace(/rp\.?|idr/gi, '').trim()
  // Buang karakter selain digit, titik, koma, spasi
  t = t.replace(/[^\d.,\s]/g, '')
  t = t.replace(/\s/g, '')
  if (!t) return null

  const adaTitik = t.includes('.')
  const adaKoma = t.includes(',')

  if (adaTitik && adaKoma) {
    // Format yang lebih umum di ID: titik = ribuan, koma = desimal.
    // Tapi kalau koma di posisi ribuan (mis. 1,234,567) dan titik desimal (1.234,56),
    // tentukan dari kemunculan TERAKHIR.
    if (t.lastIndexOf(',') > t.lastIndexOf('.')) {
      // 1.234,56 → desimal koma
      t = t.replace(/\./g, '').replace(',', '.')
      return Math.round(parseFloat(t))
    }
    // 1,234.56 → desimal titik
    t = t.replace(/,/g, '')
    return Math.round(parseFloat(t))
  }
  if (adaTitik) {
    // Titik sebagai pemisah ribuan (pola umum ID: 1.234.567) ATAU desimal (45.50).
    const bagian = t.split('.')
    const semua3 = bagian.slice(1).every((p) => p.length === 3)
    if (bagian.length > 2 || (bagian.length === 2 && semua3)) return parseInt(bagian.join(''), 10)
    return Math.round(parseFloat(t))
  }
  if (adaKoma) {
    const bagian = t.split(',')
    const semua3 = bagian.slice(1).every((p) => p.length === 3)
    if (bagian.length > 2 || (bagian.length === 2 && semua3)) return parseInt(bagian.join(''), 10)
    return Math.round(parseFloat(t.replace(',', '.')))
  }
  return parseInt(t, 10)
}

/** Normalisasi OCR: perbaiki huruf yang sering salah di struk termal. */
function normalisasiOcr(teks) {
  return String(teks || '')
    .replace(/\r/g, '')
    .replace(/[|]/g, 'l')          // pipe sering = 'l'/'1'
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    // OCR sering menyisipkan spasi di dalam satu angka ("38. 000", "20, 00").
    // Rapatkan spasi di sekitar pemisah ribuan/desimal agar terbaca satu angka.
    .replace(/(\d)\s*([.,])\s*(\d)/g, '$1$2$3')
    // Perbaikan karakter huruf yang terselip di angka nominal (kesalahan klasik struk pudar):
    // 'O'/'o'/'D' di tengah atau akhir digit -> '0'
    .replace(/(?<=\d)[oODd](?=\d|$)/g, '0')
    .replace(/(^|\s|\d)[oODd](?=\d{2,})/g, '0')
    // 'l'/'I'/'!' di tengah atau akhir digit -> '1'
    .replace(/(?<=\d)[lI!](?=\d|$)/g, '1')
    .replace(/(^|\s)[lI!](?=\d{2,})/g, '1')
    // 'S'/'s' di tengah digit nominal -> '5'
    .replace(/(?<=\d)[Ss](?=\d)/g, '5')
    // 'B' di tengah digit nominal -> '8'
    .replace(/(?<=\d)B(?=\d)/g, '8')
}

/**
 * Pisahkan tanggal+jam yang nempel karena pemisah hilang saat OCR foto
 * struk ritel: "09.12.2610: 01" (aslinya 09.12.26-10:01) semula terbaca
 * tahun 2610 lalu dibuang, sehingga garble kandidat lain ("08.12.26")
 * menang sendirian. Hanya dipisah bila jamnya masuk akal dan memakai
 * titik dua/titik koma — pola titik ("2610.01") terlalu mirip harga.
 */
function pisahTanggalJamNempel(teks) {
  const pisah = (utuh, depan, tahun, j, mn) =>
    +j <= 23 && +mn <= 59 ? `${depan}${tahun}-${j}:${mn}` : utuh
  return String(teks || '')
    .replace(/\b(\d{1,2}[-/.]\d{1,2}[-/.])(20\d{2})(\d{1,2})\s*[:;]\s*(\d{2})\b/g, pisah)
    .replace(/\b(\d{1,2}[-/.]\d{1,2}[-/.])(\d{2})(\d{1,2})\s*[:;]\s*(\d{2})\b/g, pisah)
}

/** Ekstrak tanggal dari teks → 'YYYY-MM-DD' atau null. */
export function cariTanggal(teks) {
  const t = pisahTanggalJamNempel(normalisasiOcr(teks))

  // 1) ISO: 2026-10-12
  let m = t.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) {
    const [, y, bl, hr] = m
    if (+bl >= 1 && +bl <= 12 && +hr >= 1 && +hr <= 31) return `${y}-${pad(bl)}-${pad(hr)}`
  }

  // 2) dd/mm/yyyy atau dd-mm-yy (pola Indonesia). Pindai SEMUA kandidat:
  // teks gabungan multi-kandidat sering memuat tanggal garble lebih dulu
  // ("09.92.26") dan yang benar belakangan; kandidat ber-jam menang.
  const kandidatTanggal = [...t.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(\s*[- +/]\s*\d{1,2}(?:[:;]\s*|\.)\d{2})?/g)]
    .map((mm) => {
      let [, d1, d2, y, jam] = mm
      d1 = +d1; d2 = +d2
      if (y.length === 2) y = '20' + y
      if (+y < 2015 || +y > 2035) return null
      if (d1 >= 1 && d1 <= 31 && d2 >= 1 && d2 <= 12) return { tgl: `${y}-${pad(d2)}-${pad(d1)}`, jam: Boolean(jam) }
      if (d1 >= 1 && d1 <= 12 && d2 >= 1 && d2 <= 31) return { tgl: `${y}-${pad(d1)}-${pad(d2)}`, jam: Boolean(jam) }
      return null
    })
    .filter(Boolean)
  if (kandidatTanggal.length) {
    // Mayoritas tanggal yang sama menang; seri -> yang ber-jam, lalu pertama.
    const hitung = new Map()
    for (const k of kandidatTanggal) hitung.set(k.tgl, (hitung.get(k.tgl) || 0) + 1 + (k.jam ? 0.5 : 0))
    return [...hitung.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }

  // 2b) ddmm.yy jam (0912.26-10:01 — titik pertama hilang saat OCR struk miring)
  m = t.match(/\b(\d{2})(\d{2})[-/.](\d{2})\s*[- ]\s*\d{1,2}[:.]\d{2}/)
  if (m && +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12) return `20${m[3]}-${m[2]}-${m[1]}`

  // 3) dd NamaBulan yyyy  (12 Okt 2026 / 12 Oktober 2026)
  m = t.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(20\d{2})\b/)
  if (m) {
    const bl = BULAN_ID[m[2].toLowerCase()]
    if (bl) return `${m[3]}-${pad(bl)}-${pad(m[1])}`
  }

  // 4) Tanggal transaksi statement: baris "Nov 11" sendiri, tahun dari teks
  //    (lebih tepat untuk form daripada due date jatuh tempo).
  if (/statement|all transactions/i.test(t)) {
    const mt = t.match(/\n\s*([A-Za-z]{3,9})\.?\s+(\d{1,2})\s*(?:\n|$)/)
    const tahun = t.match(/\b(20\d{2})\b/)
    if (mt && tahun) {
      const bl = BULAN_ID[mt[1].toLowerCase()]
      if (bl && +mt[2] >= 1 && +mt[2] <= 31) return `${tahun[1]}-${pad(bl)}-${pad(mt[2])}`
    }
  }

  // 5) NamaBulan dd, yyyy (Dec 02, 2025 — statement paylater berbahasa Inggris)
  m = t.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s*(20\d{2})\b/)
  if (m) {
    const bl = BULAN_ID[m[1].toLowerCase()]
    if (bl && +m[2] >= 1 && +m[2] <= 31) return `${m[3]}-${pad(bl)}-${pad(m[2])}`
  }

  return null
}

/**
 * Tanggal yang sama terbaca di >=2 kandidat OCR terpisah. Satu kandidat
 * saja tidak cukup untuk berhenti dini: digit termal mudah meleset satu
 * angka (09 terbaca 08) dan kandidat berikutnya sering membetulkannya.
 */
export function tanggalDidukungKandidat(tanggal, daftarTeks) {
  if (!tanggal) return false
  return (daftarTeks || []).filter((teks) => cariTanggal(teks) === tanggal).length >= 2
}

function pad(n) {
  return String(n).padStart(2, '0')
}

// Kata kunci total BERTINGKAT: makin tinggi level, makin yakin itu total akhir.
// Level 3 = paling diutamakan (grand total). Level 1 = cadangan.
const KATA_TOTAL_TIER = [
  { level: 3, kata: ['grand total', 'total bayar', 'total belanja', 'total tagihan', 'total akhir', 'total harga', 'jumlah bayar', 'total transaksi', 'total penjualan', 'total bayar rp', 'total netto', 'total'] },
  { level: 2, kata: ['jumlah', 'tagihan', 'harus bayar', 'dibayar', 'amount', 'netto', 'subtotal', 'sales total', 'balance due', 'nominal'] },
  { level: 1, kata: ['bayar', 'tunai', 'cash', 'transfer', 'debit', 'kredit', 'qris', 'gopay', 'ovo', 'shopeepay'] },
]
const KATA_ABAIKAN = [
  'npwp', 'telp', 'telpon', 'telepon', 'hp', 'wa', 'no.', 'no ', 'invoice',
  'struk', 'kasir', 'poin', 'point', 'kembali', 'kembalian', 'change',
  'diskon', 'disc', 'ppn', 'pajak', 'tax', 'kode', 'ref', 'member', 'card',
  'id pelanggan', 'meter', 'tarif', 'antrian', 'meja',
]

/**
 * Normalisasi teks OCR yang lebih agresif untuk baris KATA KUNCI:
 *  - '0' ↔ 'o', '1' ↔ 'l'/'i' pada kata (T0TAL → total, rOTAL → total)
 *  - buang tanda baca yang sering salah dibaca
 * Dipakai HANYA untuk pencocokan kata kunci, bukan untuk membaca angka.
 */
function normalKata(teks) {
  return String(teks || '')
    .toLowerCase()
    .replace(/[0]/g, 'o')
    .replace(/[1|!]/g, 'l')
    .replace(/[5]/g, 's')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Cocokkan kata kunci sebagai kata utuh supaya "subtotal" ≠ "total". */
function adaKata(teks, frasa) {
  const esc = frasa.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z])${esc}([^a-z]|$)`, 'i').test(teks)
}

/**
 * Cocokkan kata kunci dengan toleransi kesalahan OCR ringan (1 huruf beda).
 * Contoh: 'rOTAL', 'T0TAL', 'TOTA1', 'TOTAl' semua harus dianggap 'total'.
 * Hanya menerima frasa satu kata; frasa multi-kata memakai adaKata().
 */
function adaKataFuzzy(teks, frasa) {
  if (frasa.includes(' ')) return adaKata(teks, frasa)
  const norm = normalKata(teks)
  const kata = normalKata(frasa)
  if (kata.length < 4) return adaKata(teks, frasa)
  for (const w of norm.split(' ')) {
    if (w === kata) return true
    // Jangan cocokkan "total" jika kata aslinya adalah "subtotal"
    if (kata === 'total' && w.includes('sub')) continue
    // Toleransi OCR rOTAl / T0T4L / T0TAL / TOTL
    if (Math.abs(w.length - kata.length) <= 1 && jarakEdit(w, kata) <= 1) return true
    if (kata === 'total' && !w.includes('sub') && (w.startsWith('tot') || w.endsWith('tal'))) return true
    if (kata === 'jumlah' && (w.startsWith('jum') || w.endsWith('lah'))) return true
    if (kata === 'bayar' && (w.startsWith('bay') || w.endsWith('yar'))) return true
  }
  return false
}

/** Jarak Levenshtein sederhana (cukup untuk kata pendek). */
function jarakEdit(a, b) {
  const m = a.length, n = b.length
  if (Math.abs(m - n) > 1) return 9
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)])
  for (let j = 0; j <= n; j++) dp[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
  }
  return dp[m][n]
}

function levelTotal(lb) {
  let lvl = 0
  for (const t of KATA_TOTAL_TIER) {
    if (t.kata.some((k) => adaKataFuzzy(lb, k))) lvl = Math.max(lvl, t.level)
  }
  return lvl
}

/**
 * Rapikan angka hasil OCR untuk nominal rupiah:
 *  - Buang karakter non-digit/titik/koma.
 *  - "63.00" (2 digit di belakang titik) biasanya "63.000" yang terpotong OCR
 *    → genapkan ke kelipatan 1000 bila nilainya masuk akal.
 *  - "11.008" pada struk rupiah biasanya "11.000" yang salah baca 0→8.
 */
function rapikanNominal(n, mentah) {
  if (n == null) return null
  const s = String(mentah).trim()
  // "63.00" / "11.50": pada struk rupiah ini hampir selalu "63.000" yang digit
  // terakhirnya hilang saat OCR. Bagian bulat < 1000 ⇒ perlakukan titik sebagai
  // pemisah ribuan (63 → 63000), bukan desimal 63 rupiah.
  const m = s.match(/^(\d{1,3})[.,](\d{2})$/)
  if (m && Number(m[1]) >= 1) return Number(m[1]) * 1000
  // Digit terakhir sering salah baca pada cetakan termal (0↔8, 0↔6).
  // Bila angka tidak bulat ribuan tapi dekat dengan kelipatan 1000, bulatkan.
  if (n >= 1000 && n % 1000 !== 0) {
    const dekat = Math.round(n / 1000) * 1000
    if (Math.abs(dekat - n) <= 10) return dekat
  }
  return n
}

/**
 * Cari nominal total. Strategi bertingkat:
 *  1. Baris dengan kata kunci total (grand total > total > jumlah > bayar).
 *  2. Ambil angka SETELAH kata kunci bila ada (hindari "Tunai 50.000 Kembali 5.000"
 *     salah ambil), kalau tidak ada pakai angka terbesar di baris.
 *  3. Sliding Window Lookahead (R-SWA inspired dari Unlimited-OCR): bila baris
 *     kata kunci total tidak memuat angka (mis. "TOTAL BELANJA\n55.000"), periksa
 *     1-2 baris di bawahnya tanpa salah mengambil baris terlarang.
 *  4. Buang baris ber-kata-terlarang (npwp, telp, kembali, ppn, diskon, ...).
 *  5. Cadangan: angka terbesar di seluruh struk yang masuk akal.
 */
export function cariTotal(teks) {
  const baris = normalisasiOcr(teks).split('\n')
  const kandidat = []

  for (let i = 0; i < baris.length; i++) {
    const b = baris[i]
    const lb = b.toLowerCase()
    if (/total\s*(kuantitas|qty|item|produk|barang)/.test(lb)) continue
    const lvl = levelTotal(lb)
    const terlarang = KATA_ABAIKAN.some((k) => adaKata(lb, k))
    // Baris terlarang hanya boleh lolos bila juga memuat kata kunci total
    // (level >= 1). "Tunai 50.000 Kembali 5.000" tetap dipakai (tunai = level 1,
    // lalu angka PERTAMA setelah kata kunci yang diambil), sedangkan baris
    // "KEMBALI 5.000" murni tetap dibuang.
    if (terlarang && lvl < 1) continue

    let angkaMentah = [...b.matchAll(/(\d[\d.,]{2,})/g)]
    let angka = angkaMentah
      .map((m) => rapikanNominal(parseAngkaID(m[1]), m[1]))
      .filter((n) => n != null && n > 0)
    let sumberBaris = b.trim()

    // Sliding Window Lookahead (R-SWA inspired):
    // Jika baris memuat kata kunci total tingkat tinggi (lvl >= 2) tapi tidak ada angka nominal pada baris ini,
    // jelajahi jendela 1-2 baris berikutnya untuk menangkap nominal total yang tercetak di bawahnya.
    if ((!angka.length || (angka.length === 1 && angka[0] < 100)) && lvl >= 2) {
      for (let offset = 1; offset <= 2 && i + offset < baris.length; offset++) {
        const nextB = baris[i + offset]
        const nextLb = nextB.toLowerCase()
        if (/sub\s*total|diskon|voucher/.test(nextLb)) break
        if (KATA_ABAIKAN.some((k) => adaKata(nextLb, k)) && levelTotal(nextLb) < 1) break
        const nextAngkaMentah = [...nextB.matchAll(/(\d[\d.,]{2,})/g)]
        const nextAngka = nextAngkaMentah
          .map((m) => rapikanNominal(parseAngkaID(m[1]), m[1]))
          .filter((n) => n != null && n >= 100)
        if (nextAngka.length) {
          angkaMentah = nextAngkaMentah
          angka = nextAngka
          sumberBaris = `${b.trim()} -> ${nextB.trim()}`
          break
        }
      }
    }

    if (!angka.length) continue

    // Ambil angka TERBESAR setelah kata kunci total pada baris ini.
    //  - "TOTAL 63.000 DISKON 5.000"  -> 63.000 (bukan 5.000 di kanan)
    //  - "TOTAL (Qty 2.00 60.000"     -> 60.000 (bukan 2.00 di kiri)
    //  - "TOTAL 5815  28,000"         -> 28.000 (5815 = salah baca)
    // Nominal total selalu angka terbesar di antara angka pada baris totalnya,
    // jadi max lebih andal daripada "pertama" maupun "terakhir".
    let nilai = Math.max(...angka)
    if (lvl >= 2 && sumberBaris === b.trim()) {
      const posKata = Math.max(
        ...KATA_TOTAL_TIER.flatMap((t) => t.kata).map((k) => lb.indexOf(k)),
      )
      const setelah = angkaMentah
        .map((m) => ({ n: rapikanNominal(parseAngkaID(m[1]), m[1]), i: m.index }))
        .filter((x) => x.n != null && x.n > 0 && x.i > posKata)
      if (setelah.length) nilai = Math.max(...setelah.map((x) => x.n))
    }
    // Bobot penilaian (scoring):
    // Nilai rupiah wajar struk ritel biasanya >= 1000 dan kelipatan 100/500/1000
    let bobot = lvl * 100
    if (nilai >= 1000) bobot += 20
    if (nilai % 100 === 0) bobot += 10
    if (lvl === 3) bobot += 50
    // Baris uang tunai/kembalian/subtotal bukan total akhir walau angkanya
    // besar; mereka hanya cadangan bila baris total tidak terbaca.
    if (/\b(cash|tunai|change|changed|kembali|kembalian|sub\s*total)\b/i.test(lb)) bobot -= 70
    if (sumberBaris !== b.trim()) bobot -= 40 // nominal lookahead kalah dari baris total langsung
    // Nominal terpotong "323.42" (digit terakhir hilang/tercrop) kalah dari
    // kandidat total lain yang angkanya utuh pada level yang sama.
    if (angkaMentah.some((m) => /^\d{1,3}[.,]\d{2}$/.test(m[1]) && Number(m[1].split(/[.,]/)[0]) * 1000 === nilai)) bobot -= 30
    kandidat.push({ nilai, lvl, bobot, sumber: sumberBaris })
  }

  if (!kandidat.length) return { total: null, sumber: null, lvl: 0 }

  // Prioritas kandidat: bobot tertinggi -> level -> nominal terbesar
  kandidat.sort((a, b) => (b.bobot || 0) - (a.bobot || 0) || b.lvl - a.lvl || b.nilai - a.nilai)

  // Buang nilai tak masuk akal sebagai total (nomor panjang > 9 digit / >= 1 miliar)
  const wajar = kandidat.filter((k) => k.nilai < 1e9 && String(k.nilai).length <= 9)
  const pilih = wajar[0] ?? kandidat[0]
  return { total: pilih.nilai, sumber: pilih.sumber, lvl: pilih.lvl }
}

/** Heuristik jenis: struk minim kata pemasukan → default pengeluaran. */
export function cariJenis(teks) {
  const t = String(teks || '').toLowerCase()
  // Hanya bukti dana benar-benar masuk yang boleh jadi pemasukan. Teks UI
  // marketplace seperti "Pengembalian barang gratis", "Minta pengembalian
  // dana", atau nama produk ber kata "bonus" adalah struk belanja biasa.
  const danaMasuk =
    /\brefund\b/.test(t) ||
    /(pengembalian dana|dana kembali|transfer|dana|uang|top ?up|cashback|gaji|bonus)[^\n]{0,30}\b(diterima|masuk|selesai|berhasil)\b/.test(t) ||
    /\b(diterima|masuk)\b[^\n]{0,30}(pengembalian dana|refund|transfer|top ?up|cashback|gaji|bonus)/.test(t) ||
    /^\s*pemasukan\s*[:-]/m.test(t)
  return danaMasuk ? 'pemasukan' : 'pengeluaran'
}

/**
 * Ambil nama merchant dari baris awal yang paling mungkin (huruf, bukan angka).
 *
 * Screenshot marketplace (Shopee dkk) menaruh judul halaman "Rincian Pesanan"
 * dan alamat penerima di atas nama toko, jadi keduanya harus dilewati; nama
 * toko biasanya sebaris dengan badge "Star+"/"Star" (OCR kadang membacanya
 * "Start" atau menempel ke nama, mis. "StarDe,AR'ra").
 */

/**
 * Jam transaksi dari teks struk: "Waktu Pembayaran 08-12-2026 17:11" menang
 * atas "Waktu Pemesanan ... 09:35"; tanpa label, jam sesudah tanggal.
 * Mengembalikan "HH:MM" atau ''.
 */
export function cariJamStruk(teks) {
  const t = pisahTanggalJamNempel(teks)
  const sah = (m) => m && +m[1] <= 23 && +m[2] <= 59
    ? `${String(+m[1]).padStart(2, '0')}:${String(+m[2]).padStart(2, '0')}` : ''
  // Label eksplisit menang mutlak (struk marketplace punya dua waktu).
  for (const re of [/waktu\s*pembayaran[^\n]*?(\d{1,2})[:.](\d{2})/i,
    /waktu\s*pemesanan[^\n]*?(\d{1,2})[:.](\d{2})/i]) {
    const jam = sah(t.match(re))
    if (jam) return jam
  }
  // Jam nempel tanggal di-voting antar kandidat OCR: kemunculan pertama
  // bisa garble, yang terbaca sama berulang lebih bisa dipercaya.
  // Pemisah jam titik/titik koma dan spasi sesudah titik dua ("10: 01")
  // diterima hanya dalam konteks baris tanggal ini, bukan angka bebas.
  const pola = [
    /\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}[^\n]*?(\d{1,2})(?:[:;]\s*|\.)(\d{2})/g,
    /\d{1,2}[-/.]\d{1,2}[-/.]\d{2}\s*[- +/]\s*(\d{1,2})(?:[:;]\s*|\.)(\d{2})/g,
    /\d{4}[-/.]\d{2}\s*[- +/]\s*(\d{1,2})(?:[:;]\s*|\.)(\d{2})/g,
    /20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}[^\n]*?(\d{1,2})(?:[:;]\s*|\.)(\d{2})/g,
    /\d{1,2}\s+(?:jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)[a-z]*\s+20\d{2}[^\n]*?(\d{1,2})(?:[:;]\s*|\.)(\d{2})/gi,
  ]
  for (const re of pola) {
    const hitung = new Map()
    for (const m of t.matchAll(re)) {
      const jam = sah(m)
      if (jam) hitung.set(jam, (hitung.get(jam) || 0) + 1)
    }
    if (hitung.size) return [...hitung.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }
  return ''
}

export function cariMerchant(teks) {
  const baris = normalisasiOcr(teks)
    .split('\n')
    .map((b) => b.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const bersihkan = (b) => b.replace(/^[^A-Za-z0-9]+/, '').replace(/[^A-Za-z0-9'&.,() -]+$/, '').trim().slice(0, 40)

  // 0a) Brand minimarket dikenal (logo sering garbled: "Ind ma wl").
  for (const b of baris) {
    if (/indomaret|indomarco|ind[a-z]{0,3}maret|ind\s*ma\b|ind\s*mar\w*|ond\s*marel|indomare/i.test(b)) return 'Indomaret'
    if (/alfamart/i.test(b)) return 'Alfamart'
    if (/alfamidi/i.test(b)) return 'Alfamidi'
  }

  // 0) Label penjual eksplisit pada nota/invoice marketplace.
  for (const b of baris) {
    const m = b.match(/nama\s+(?:penjual|toko)\s*[:-]\s*(.+)$/i) || b.match(/^(?:penjual|toko|merchant|seller)\s*[:-]\s*(.+)$/i)
    if (m) {
      const nama = bersihkan(m[1])
      if (nama.replace(/[^A-Za-z]/g, '').length >= 3) return nama
    }
  }

  // 1c) Nama perusahaan berbadan hukum di kepala struk (PT/CV/UD/SDN BHD)
  // lebih andal daripada baris logo pertama yang sering garbled.
  for (const b of baris.slice(0, 10)) {
    if (/\b(sdn\.?\s*bhd|tbk)\b/i.test(b) || /^(pt|cv|ud)\.?\s+[A-Za-z]/i.test(b)) {
      const nama = bersihkan(b.replace(/\(\d[\d-]*[A-Za-z]?\)/g, ''))
      if (nama.replace(/[^A-Za-z]/g, '').length >= 4) return nama
    }
  }

  // 1) Badge marketplace + nama toko dalam satu baris = sinyal terkuat.
  for (const b of baris.slice(0, 10)) {
    const m = b.match(/^(?:start|star\+?)\s*[:-]?\s*(.+)$/i) || b.match(/^star(?=[A-Z])(.+)$/)
    if (m) {
      const nama = bersihkan(m[1])
      if (nama.replace(/[^A-Za-z]/g, '').length >= 3) return nama
    }
  }

  // 1b) Nama toko dalam kurung siku pada baris transaksi statement
  //     ("[BlanjaBuku] Buku Trading ...") dan judul "Invoice Telkom".
  for (const b of baris) {
    const m = b.match(/\[([A-Za-z][A-Za-z0-9 .&-]{2,30})\]/)
    if (m) return bersihkan(m[1])
  }
  for (const b of baris.slice(0, 10)) {
    const m = b.match(/^invoice\s+([A-Za-z][A-Za-z0-9 .&-]{2,30})$/i)
    if (m) return bersihkan(m[1])
  }

  // 2) Baris awal pertama yang bukan judul halaman/UI/alamat/telepon.
  const bukanMerchant = /rincian\s*pesanan|detail\s*(pesanan|order|transaksi)|statement|amount\s*due|hide\s*details|due\s*date|all\s*transactions|pesanan\s*(saya|selesai|dikirim|dibatalkan|diproses|diterima)|checkout|keranjang|hubungi\s*penjual|customer\s*service|butuh\s*bantuan|lihat\s*lebih|batalkan\s*pesanan|metode\s*pembayaran|rincian\s*pembayaran|nota\s*pesanan|nama\s*pembeli|alamat\s*pembeli|handphone|no\.?\s*(pesanan|invoice)|waktu\s*(pemesanan|pembayaran)|tanggal\s*pembelian|total|struk|invoice|nota|kasir|tanggal|garansi|perumahan|\bjl\.?\b|jalan\b|\brt\.?\s*\d|\brw\.?\s*\d|kecamatan|kabupaten|provinsi|\(\+?\d{2,3}\)|\+62/i
  for (const b of baris.slice(0, 8)) {
    const huruf = b.replace(/[^A-Za-z]/g, '')
    const digit = b.replace(/[^0-9]/g, '')
    if (huruf.length >= 4 && digit.length <= 2 && !bukanMerchant.test(b)) {
      // Baris toko TikTok Shop: "XN 'Power Shop seventwo.id LIVE sekarang"
      // -> handle domain adalah nama toko; badge LIVE bukan nama.
      const domain = b.match(/([A-Za-z0-9-]+\.(?:id|com|co\.id))\b/)
      if (domain && /live/i.test(b)) return domain[1]
      return bersihkan(b.replace(/\blive\s*sekarang\b/i, '').replace(/^\S{1,2}\s+['"\u2019]/, ''))
    }
  }
  return ''
}

/**
 * Potong satu irisan (strip) vertikal dari citra sumber ke canvas beresolusi aman.
 */
function potongStripCanvas(img, sy, sh, maxPix = 1_200_000) {
  const w0 = img.naturalWidth || img.width || 1200
  let s = Math.max(1, 1400 / w0)
  if (w0 * s * sh * s > maxPix) {
    s *= Math.sqrt(maxPix / (w0 * s * sh * s))
  }
  const cw = Math.max(1, Math.round(w0 * s))
  const ch = Math.max(1, Math.round(sh * s))
  const cv = document.createElement('canvas')
  cv.width = cw
  cv.height = ch
  cv.getContext('2d').drawImage(img, 0, sy, w0, sh, 0, 0, cw, ch)
  return cv
}

/** Parse teks OCR gabungan menjadi field form pengeluaran. */
export function parseTeksStruk(teksAsli, { confidence = 0, psm = '6', modeProses = 'base', tileCount = 1 } = {}) {
  const teks = rekonstruksiTataLetakBaris(dedupBarisNgram(teksAsli))
  const { total, sumber } = cariTotal(teks)
  const merchant = cariMerchant(teks)
  const jenis = cariJenis(teks)
  const barang = cariBarang(teks)
  const peta = petakanKategori({ barang, merchant, jenis })
  const pembayar = cariPembayar(teks)
  const tunai = cariTunai(teks)
  const tanggal = cariTanggal(teks)
  return {
    teks,
    markdown: susunMarkdownStruk({ merchant, tanggal, total, sumber, barang, pembayar, tunai, teksMentah: teks }),
    total,
    totalSumber: sumber,
    tanggal,
    jam: cariJamStruk(teks),
    jenis,
    merchant,
    barang,
    kategoriNama: peta.kategoriNama,
    kategoriDari: peta.kategoriDari,
    kategoriYakin: peta.yakin,
    keterangan: peta.keterangan,
    sumberBayar: pembayar,
    bayarTunai: tunai,
    confidence,
    psm,
    modeProses,
    tileCount,
    fotoBuram: (teks.match(/[a-zA-Z0-9]/g) || []).length < 15,
  }
}

/**
 * Fungsi utama: terima File gambar -> kembalikan hasil terstruktur.
 *
 * Strategi adaptif terukur pada 50 run benchmark (5 gambar asli Boss ×
 * 10 kondisi termasuk degradasi): tahap pertama hanya citra asli PSM 6.
 * Bila field lengkap (>=90) dan confidence >=80, selesai di situ. Bila
 * tidak, eskalasi ke semua varian pra-proses × PSM 6/4 lalu teks kandidat
 * digabung sebelum parse. Dibanding strategi lama (pilih satu kandidat
 * per irisan): 351/400 vs 317/400 field benar dan rata-rata waktu OCR
 * 6,1 dtk vs 16,2 dtk di VM uji.
 */
export async function bacaStruk(file, onProgress) {
  const fileAman = await kompresCitraAman(file, 1600, 0.85)
  const img = await muatGambar(fileAman)
  const w0 = img.naturalWidth || img.width || 1200
  const h0 = img.naturalHeight || img.height || 1200
  const irisan = hitungIrisanGundam(w0, h0)
  const pakaiGundam = irisan.length > 1
  const modeProses = pakaiGundam ? 'gundam' : 'base'

  // Grup = irisan Gundam (atau satu grup utuh). Varian selain asli dibuat
  // malas (lazy) supaya tahap pertama yang berhasil tidak membayar biaya
  // pra-proses yang tidak dipakai.
  const grup = pakaiGundam
    ? irisan.map((tile) => {
        const strip = potongStripCanvas(img, tile.sy, tile.sh)
        return {
          asli: () => praProsesAsli(strip, 1400),
          lainnya: () => [
            ['mutakhir', praProsesMutakhir(praProsesAdaptif(strip, 1400))],
            ['otsu', praProsesOtsu(strip, 1400)],
          ],
        }
      })
    : [{
        asli: () => praProsesAsli(img, 1600),
        lainnya: () => [
          ['mutakhir', praProsesMutakhir(praProsesAdaptif(img, 1600))],
          ['crop', praProsesCrop(img, 1600)],
          ['otsu', praProsesOtsu(img, 1600)],
          ['kontras', praProses(img, 1500)],
        ],
      }]

  const epoch = epochOcr
  const worker = await Promise.race([ambilWorkerOcr(), janjiBatalOcr(epoch)])
  const kandidatPerGrup = grup.map(() => [])
  const canvasAsli = grup.map((g) => g.asli())

  // Tahap 1: citra asli, PSM 6 saja.
  for (let i = 0; i < grup.length; i++) {
    progresOcr = { cb: onProgress, ...rentangProgresOcr('tahap1', i, grup.length) }
    kandidatPerGrup[i].push({ varian: 'asli', ...(await ocrSatu(worker, canvasAsli[i], '6', epoch)) })
  }
  const tahap1 = kandidatPerGrup.map((daftar) => daftar[0])
  const confTahap1 = Math.round(tahap1.reduce((s, h) => s + Math.max(0, h.conf), 0) / tahap1.length)
  const hasilTahap1 = parseTeksStruk(tahap1.map((h) => h.teks).join('\n'), {
    confidence: confTahap1, psm: '6', modeProses, tileCount: irisan.length,
  })
  if (skorKelengkapanHasil(hasilTahap1) >= 90 && confTahap1 >= 80) {
    progresOcr = null
    onProgress?.(1)
    return { ...hasilTahap1, eskalasiOcr: false }
  }

  // Eskalasi: asli PSM 4 + semua varian lain × PSM 6/4.
  const langkah = []
  for (let i = 0; i < grup.length; i++) {
    langkah.push([i, 'asli', canvasAsli[i], '4'])
    for (const [nama, cv] of grup[i].lainnya()) {
      langkah.push([i, nama, cv, '6'], [i, nama, cv, '4'])
    }
  }
  for (let n = 0; n < langkah.length; n++) {
    const [i, nama, cv, psm] = langkah[n]
    progresOcr = { cb: onProgress, ...rentangProgresOcr('eskalasi', n, langkah.length) }
    kandidatPerGrup[i].push({ varian: nama, ...(await ocrSatu(worker, cv, psm, epoch)) })
    // Berhenti dini: gabungan kandidat sudah lengkap (total+tanggal+
    // merchant+keterangan) DAN tanggalnya didukung >=2 kandidat — varian
    // sisa hanya menambah detik di HP. Tanggal dari satu kandidat saja
    // pernah meleset satu digit (09 terbaca 08) padahal kandidat crop
    // berikutnya membaca yang benar dua kali.
    if (n >= 1) {
      const gabung = kandidatPerGrup.map((d) => d.map((h) => h.teks).join('\n')).join('\n')
      const sementara = parseTeksStruk(gabung, { confidence: 80 })
      if (skorKelengkapanHasil(sementara) >= 90 &&
        tanggalDidukungKandidat(sementara.tanggal, kandidatPerGrup.flat().map((h) => h.teks))) break
    }
  }

  const semua = kandidatPerGrup.flat()
  const confRata = Math.round(semua.reduce((s, h) => s + Math.max(0, h.conf), 0) / semua.length)
  const teksGabung = kandidatPerGrup.map((daftar) => daftar.map((h) => h.teks).join('\n')).join('\n')
  const hasil = parseTeksStruk(teksGabung, {
    confidence: confRata, psm: '6', modeProses, tileCount: irisan.length,
  })

  // Kandidat selaras (varian+PSM yang sama di semua irisan) untuk voting
  // merchant/keterangan di ocrProvider sesudah pengayaan profil.
  const kunciSelaras = [...new Set(semua.map((h) => `${h.varian}|${h.psm}`))]
  const kandidatTeksSelaras = kunciSelaras.map((kunci) => {
    const bagian = kandidatPerGrup
      .map((daftar) => daftar.find((h) => `${h.varian}|${h.psm}` === kunci))
      .filter(Boolean)
    return {
      teks: bagian.map((h) => h.teks).join('\n'),
      conf: bagian.reduce((s, h) => s + Math.max(0, h.conf), 0) / bagian.length,
    }
  })
  // Fallback orientasi: foto struk miring 90° (EXIF tak valid) membuat semua
  // varian di atas garbled. Coba putar 90/270 (adaptif PSM6 + crop PSM11),
  // ambil hasil dengan skor kelengkapan tertinggi.
  let hasilAkhir = hasil
  if (skorKelengkapanHasil(hasil) < 90 && !pakaiGundam) {
    let langkahRotasi = 0
    for (const derajat of [90, 270]) {
      const putar = putarCanvas(img, derajat)
      const teksPutar = []
      let confPutar = 0
      const stripKepala = document.createElement('canvas')
      stripKepala.width = putar.width
      stripKepala.height = Math.round(putar.height * 0.18)
      stripKepala.getContext('2d').drawImage(putar, 0, 0)
      for (const [cv, psm] of [[praProsesAdaptif(putar, 1600), '6'], [praProsesCrop(putar, 1600), '11'], [praProsesAsli(stripKepala, 1600), '6']]) {
        progresOcr = { cb: onProgress, ...rentangProgresOcr('rotasi', langkahRotasi++, 6) }
        const r = await ocrSatu(worker, cv, psm, epoch)
        teksPutar.push(r.teks)
        confPutar = Math.max(confPutar, r.conf)
      }
      const calon = parseTeksStruk(teksPutar.join('\n'), {
        confidence: Math.round(confPutar), psm: '6', modeProses, tileCount: irisan.length,
      })
      const skorCalon = skorKelengkapanHasil(calon)
      const skorKini = skorKelengkapanHasil(hasilAkhir)
      if (skorCalon > skorKini || (skorCalon === skorKini && calon.total && confPutar > confRata)) {
        hasilAkhir = { ...calon, rotasiOcr: derajat }
        kandidatTeksSelaras.length = 0
        kandidatTeksSelaras.push({ teks: teksPutar.join('\n'), conf: confPutar })
      }
    }
  }
  // Brand minimarket sering hanya ada di logo/kepala struk yang terpotong
  // varian pra-proses (merchant jadi garble alamat). Bila belum ketemu
  // brand, OCR strip kepala 18% sekali dan terima hanya brand dikenal.
  if (!pakaiGundam && !/^(indomaret|alfamart|alfamidi)$/i.test(String(hasilAkhir.merchant || '').trim())) {
    const stripKepala = document.createElement('canvas')
    stripKepala.width = w0
    stripKepala.height = Math.round(h0 * 0.18)
    stripKepala.getContext('2d').drawImage(img, 0, 0)
    const r = await ocrSatu(worker, praProsesCrop(stripKepala, 1600), '6', epoch)
    const brand = cariMerchant(r.teks)
    if (/^(indomaret|alfamart|alfamidi)$/i.test(brand)) {
      hasilAkhir = { ...hasilAkhir, merchant: brand }
      kandidatTeksSelaras.push({ teks: r.teks, conf: r.conf })
    }
  }
  progresOcr = null
  onProgress?.(1)
  return { ...hasilAkhir, eskalasiOcr: true, kandidatTeksSelaras }
}

/** Putar citra 90/270 derajat ke canvas baru (fallback foto struk miring). */
function putarCanvas(img, derajat) {
  const w0 = img.naturalWidth || img.width
  const h0 = img.naturalHeight || img.height
  const cv = document.createElement('canvas')
  cv.width = h0
  cv.height = w0
  const ctx = cv.getContext('2d')
  ctx.translate(cv.width / 2, cv.height / 2)
  ctx.rotate((derajat * Math.PI) / 180)
  ctx.drawImage(img, -w0 / 2, -h0 / 2)
  return cv
}

/**
 * Hitung koordinat irisan vertikal Gundam Dynamic Tiling (terinspirasi baidu/Unlimited-OCR).
 * Memecah struk tinggi (h/w >= 2.2 dan h >= 1200) menjadi 2-3 strip tumpang tindih 12%
 * agar teks kecil tidak ikut hancur saat dikompresi oleh batas piksel perangkat.
 *
 * @param {number} width
 * @param {number} height
 * @returns {Array<{ index: number, sy: number, sh: number, label: string }>}
 */
export function hitungIrisanGundam(width, height) {
  const w = Number(width) || 0
  const h = Number(height) || 0
  if (w <= 0 || h <= 0) return []

  const aspect = h / w
  if (aspect < 2.2 || h < 1200) {
    return [{ index: 0, sy: 0, sh: h, label: 'base' }]
  }

  const stripCount = aspect >= 3.4 ? 3 : 2
  const dasar = h / stripCount
  const overlap = Math.round(dasar * 0.12)
  const tiles = []

  for (let i = 0; i < stripCount; i++) {
    const rawStart = Math.floor(i * dasar) - (i > 0 ? overlap : 0)
    const sy = Math.max(0, rawStart)
    const rawEnd = i === stripCount - 1 ? h : Math.ceil((i + 1) * dasar) + overlap
    const ey = Math.min(h, rawEnd)
    tiles.push({
      index: i,
      sy,
      sh: Math.max(1, ey - sy),
      label: `gundam-tile-${i + 1}`,
    })
  }
  return tiles
}

/**
 * Penjaga anti-pengulangan n-gram baris (terinspirasi NGramPerReqLogitsProcessor
 * dari baidu/Unlimited-OCR). Menghapus duplikasi blok batas antar irisan (seam overlap)
 * atau loop derau kertas termal tanpa membuang item pembelian kembar tunggal.
 *
 * @param {string} teks
 * @param {number} [ngramSize=2]
 * @returns {string}
 */
export function dedupBarisNgram(teks, ngramSize = 2) {
  if (!teks) return ''
  const mentah = String(teks)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (mentah.length === 0) return ''

  const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[^a-z0-9 ]/g, '').trim()

  // Tahap 1: hilangkan pengulangan token internal pada satu baris (loop n-gram >= 2 token berulang 3x+)
  const bersihToken = mentah.map((line) => {
    const tokens = line.split(/\s+/)
    if (tokens.length < 6) return line
    for (let n = 2; n <= 5; n++) {
      if (tokens.length < n * 3) continue
      const unit = tokens.slice(0, n).join(' ').toLowerCase()
      let sameCount = 1
      for (let pos = n; pos + n <= tokens.length; pos += n) {
        if (tokens.slice(pos, pos + n).join(' ').toLowerCase() === unit) sameCount++
        else break
      }
      if (sameCount >= 3) {
        return tokens.slice(0, n).join(' ')
      }
    }
    return line
  })

  if (bersihToken.length <= 1) return bersihToken.join('\n')

  // Tahap 2: hapus blok multi-baris n-gram yang berulang di jendela batas potongan (14 baris terakhir)
  const n = Math.max(1, ngramSize)
  const seenBlocks = []
  const out = []

  for (let i = 0; i < bersihToken.length; i++) {
    const line = bersihToken[i]
    const nl = norm(line)

    // Hapus pengulangan baris identik beruntun ke-3 dst (loop karakter termal rusak)
    if (
      nl.length >= 4 &&
      out.length >= 2 &&
      norm(out[out.length - 1]) === nl &&
      norm(out[out.length - 2]) === nl
    ) {
      continue
    }

    // Cek apakah potongan N baris mulai dari posisi i sudah muncul tepat di jendela terakhir (seam overlap)
    if (n >= 2 && i + n <= bersihToken.length) {
      const blok = bersihToken.slice(i, i + n).map(norm)
      const kunciBlok = blok.join('\n')
      const bermakna = blok.every((b) => b.length >= 4)
      if (bermakna && seenBlocks.slice(-14).includes(kunciBlok)) {
        i += n - 1
        continue
      }
      if (bermakna) seenBlocks.push(kunciBlok)
    }

    out.push(line)
  }

  return out.join('\n')
}

/**
 * Rekonstruksi tata letak baris (collinear multi-line text) terinspirasi R-SWA Unlimited-OCR.
 * Menggabungkan token yang terpisah baris secara tidak wajar pada dokumen struk.
 */
export function rekonstruksiTataLetakBaris(teks) {
  if (!teks) return ''
  const baris = String(teks).split('\n')
  const hasil = []
  for (let i = 0; i < baris.length; i++) {
    const cur = baris[i].trim()
    if (!cur) continue
    // Jika baris saat ini berakhir dengan indikator gantung ("TOTAL :", "Rp", "Rp.", "IDR")
    // dan baris berikutnya diawali angka nominal, gabungkan ke satu baris
    if (i + 1 < baris.length && /(total|subtotal|jumlah|grand total|tagihan|rp\.?|idr)\s*:?$/i.test(cur)) {
      const next = baris[i + 1].trim()
      if (/^[\d.,\s]+/.test(next)) {
        hasil.push(`${cur} ${next}`)
        i++ // lewati baris berikutnya
        continue
      }
    }
    hasil.push(cur)
  }
  return hasil.join('\n')
}

/**
 * Konversi teks hasil ekstraksi struk menjadi format Markdown terstruktur offline.
 * Menghasilkan representasi dokumen yang mudah dibaca, rapi, dan konsisten (terinspirasi Unlimited-OCR).
 */
export function susunMarkdownStruk({ merchant, tanggal, total, sumber, barang, pembayar, tunai, teksMentah }) {
  const lines = []
  lines.push('### 🧾 Ringkasan Struk Transaksi')
  if (merchant) lines.push(`- **Merchant / Toko:** ${merchant}`)
  if (tanggal) lines.push(`- **Tanggal:** ${tanggal}`)
  if (total) lines.push(`- **Total Nominal:** Rp ${Number(total).toLocaleString('id-ID')}`)
  if (sumber) lines.push(`- **Baris Deteksi:** \`${sumber}\``)
  if (pembayar) lines.push(`- **Metode Pembayaran:** ${pembayar.nama} (${pembayar.jenis})`)
  else if (tunai) lines.push(`- **Metode Pembayaran:** Tunai / Cash`)

  if (Array.isArray(barang) && barang.length > 0) {
    lines.push('')
    lines.push('#### 📋 Rincian Item Transaksi')
    lines.push('| No | Item / Deskripsi | Qty | Harga Satuan | Subtotal |')
    lines.push('|:--:|:-----------------|:---:|:------------:|:--------:|')
    barang.forEach((b, idx) => {
      const q = b.qty || 1
      const subtotal = b.harga ? b.harga : 0
      const unit = b.harga && b.qty && b.qty > 1 ? Math.round(b.harga / b.qty) : b.harga || 0
      const unitStr = unit ? `Rp ${unit.toLocaleString('id-ID')}` : '-'
      const subStr = subtotal ? `Rp ${subtotal.toLocaleString('id-ID')}` : '-'
      lines.push(`| ${idx + 1} | ${b.nama} | ${q} | ${unitStr} | ${subStr} |`)
    })
  } else if (typeof barang === 'string' && barang) {
    lines.push(`- **Item / Keterangan:** ${barang}`)
  }
  
  lines.push('')
  lines.push('#### 📄 Teks Ekstraksi Struk')
  lines.push('```text')
  lines.push(teksMentah ? teksMentah.trim() : '(tidak ada teks)')
  lines.push('```')
  return lines.join('\n')
}

/** Lepas worker Tesseract (panggil saat komponen dilepas, hemat memori). */
export async function matikanOcr() {
  // Batalkan pipeline yang sedang jalan dulu: recognize() pada worker yang
  // dimatikan tidak pernah selesai, jadi tanpa penolakan epoch ini scan
  // yang dibatalkan menggantung sampai timeout 60 detik.
  epochOcr++
  tolakBatalOcr?.(new Error(PESAN_BATAL_OCR))
  tolakBatalOcr = null
  progresOcr = null
  const cache = workerCache
  workerCache = null
  workerObj = null
  if (cache) {
    try {
      const w = await cache
      await w.terminate()
    } catch {
      /* abaikan */
    }
  }
}
