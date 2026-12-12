import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

import { fileURLToPath } from 'node:url'
import { copyFileSync, mkdirSync } from 'node:fs'

// Salin aset OCR Tesseract ke dist/ocr agar same-origin (CSP script-src
// 'self' memblokir default CDN jsdelivr; scan gagal di HP karenanya).
const salinAsetOcr = {
  name: 'salin-aset-ocr',
  apply: 'build',
  closeBundle() {
    const salin = (dari, ke) => { mkdirSync(new URL('.', `file://${ke}`).pathname, { recursive: true }); copyFileSync(dari, ke) }
    const dist = fileURLToPath(new URL('./dist/ocr/', import.meta.url))
    salin(fileURLToPath(new URL('./node_modules/tesseract.js/dist/worker.min.js', import.meta.url)), `${dist}worker.min.js`)
    for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'])
      salin(fileURLToPath(new URL(`./node_modules/tesseract.js-core/${f}`, import.meta.url)), `${dist}${f}`)
    for (const l of ['ind', 'eng'])
      salin(fileURLToPath(new URL(`./node_modules/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, import.meta.url)), `${dist}lang/${l}.traineddata.gz`)
  },
}

// Path absolut ke stub kosong (lihat resolve.alias di bawah).
const emptyStub = fileURLToPath(new URL('./src/lib/empty-stub.js', import.meta.url))

// Build cutover (VITE_BACKEND=supabase): SDK Firebase tidak boleh ikut
// bundel — semua jalur Firestore/Auth Firebase sudah digerbang flag backend,
// jadi impor firebase/* dialihkan ke stub lokal yang gagal keras bila ada
// jalur bocor. Mode Firestore (default) tidak berubah sama sekali.
const backendSupabase = process.env.VITE_BACKEND === 'supabase'
const firebaseStub = fileURLToPath(new URL('./src/lib/firebase-stub-supabase.js', import.meta.url))

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: true,
    port: 4173,
    allowedHosts: true,
  },
  build: {
    // Pisah vendor besar supaya browser bisa cache-nya terpisah dari kode app.
    // Tanpa ini, satu deploy baru membatalkan seluruh cache dan user mengunduh
    // ulang >1MB — hal yang paling terasa di jaringan seluler.
    rollupOptions: {
      output: {
        // Hanya lib besar yang dipisah eksplisit. Sisanya dikembalikan
        // undefined supaya Rollup memakai pemisahan alaminya — penting karena
        // catch-all `return 'vendor'` justru menelan jspdf ke chunk awal
        // (terbukti: chunk vendor membengkak jadi 830 kB) dan membatalkan
        // efek lazy-load yang sudah dibangun.
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          // React + ReactDOM jarang berubah: pisahkan agar cache browser tidak
          // batal tiap kali kode app diedit (dan sebaliknya).
          if (id.includes('/react-dom/') || id.includes('/react/') ||
              id.includes('/scheduler/')) return 'vendor-react'
          if (id.includes('chart.js')) return 'vendor-chart'
          if (id.includes('xlsx')) return 'vendor-xlsx'
          // Pecah Firebase per subsistem agar ukuran chunk tetap < 700 kB dan cache lebih efisien
          if (id.includes('@firebase/firestore') || id.includes('firebase/firestore')) {
            return 'vendor-firebase-firestore'
          }
          if (id.includes('@firebase/auth') || id.includes('firebase/auth')) {
            return 'vendor-firebase-auth'
          }
          if (id.includes('firebase') || id.includes('@firebase')) return 'vendor-firebase-app'
          // undefined = serahkan ke Rollup (jspdf tetap di chunk lazy-nya).
          return undefined
        },
      },
    },
    chunkSizeWarningLimit: 700,
  },
  resolve: {
    // jsPDF mengimpor html2canvas/canvg/dompurify lewat dynamic import
    // BER-VARIABEL: `import(i.html2canvas)`. Rollup tidak bisa menganalisis
    // bentuk seperti itu, jadi ia membundel ketiganya apa adanya — padahal
    // laporan MyDuit digambar sepenuhnya sebagai vektor dan tidak pernah
    // memanggilnya. Akibatnya user mengunduh ~800KB mati, bahkan di halaman
    // login (Vite men-preload chunk-nya di index.html). Alias ke stub kosong
    // memutus rantai itu; jsPDF hanya memanggilnya kalau ada ForeignObject,
    // yang tidak pernah terjadi di sini.
    alias: [
      ...(backendSupabase
        ? [{ find: /^firebase(\/.*)?$/, replacement: firebaseStub }]
        : []),
      { find: /^html2canvas$/, replacement: emptyStub },
      { find: /^canvg$/, replacement: emptyStub },
      { find: /^dompurify$/, replacement: emptyStub },
    ],
  },
  plugins: [
    salinAsetOcr,
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'favicon.svg'],
      manifest: {
        id: '/',
        name: 'MyDuit — Personal Finance',
        short_name: 'MyDuit',
        description: 'Offline-first personal finance tracker for transactions, multi-account budgets, debts, historical FX & PDF reports.',
        categories: ['finance', 'productivity'],
        lang: 'en', // manifest statis: nama+deskripsi Inggris, lang mengikuti isinya
        dir: 'ltr',
        theme_color: '#E5E5E5',
        background_color: '#E5E5E5',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        // Share-target teks: mendarat di kolom Catat Cepat untuk ditinjau,
        // tidak pernah langsung disimpan (handler di CatatCepat.jsx).
        share_target: {
          action: '/',
          method: 'GET',
          params: { title: 'title', text: 'text' },
        },
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache HANYA aset yang dibutuhkan untuk membuka app: HTML, CSS,
        // bundel utama, dan ikon. Chunk besar (pdf/xlsx/chart/firebase) sengaja
        // TIDAK diprecache: semuanya sudah lazy, dan memprecache-nya membuat
        // setiap kunjungan mengunduh >2MB sebelum app bisa dipakai — justru
        // mematikan alasan utama PWA ini ada (dipakai offline di HP).
        // Chunk yang sudah terunduh tetap tersimpan di HTTP cache biasa dan
        // service worker runtime-cache saat benar-benar dibuka.
        // R-02 Fase 5 re-audit: 'assets/*.js' diganti allowlist eksplisit
        // 'assets/index-*.js' — pola lama tetap menelan SEMUA chunk lazy
        // (TransaksiView, Shell, BackupModal, ...) + SDK Puter 541 kB yang
        // lolos sebagai index-* (1,43 MB precache). Chunk entry Vite selalu
        // bernama index-*.js; chunk lazy bernama sesuai modulnya.
        globPatterns: [
          'index.html',
          'boot.js',
          'manifest.webmanifest',
          'registerSW.js',
          'assets/index-*.js',
          'assets/*.css',
          'fonts/*.woff2',
          'icons/*.png',
          'favicon.svg',
        ],
        globIgnores: [
          // BUN-01 (audit 25 Nov 2026): 'assets/*.js' di atas cocok dengan
          // SEMUA chunk JS, termasuk vendor-* (chart + seluruh Firebase).
          // Komentar lama mengklaim chunk besar "sengaja TIDAK diprecache",
          // tapi globIgnores lama hanya mengecualikan xlsx/jspdf — vendor-chart
          // dan vendor-firebase-* tetap ikut terprecache (>2MB di kunjungan
          // pertama). Kecualikan semua chunk vendor di sini; yang tersisa
          // di precache hanyalah bundel entry + CSS + ikon.
          // R-02 Fase 5: allowlist di atas sudah menyaring, tapi abaikan ini
          // tetap dipertahankan sebagai jaring pengaman bila pola berubah.
          '**/vendor-*.js',
          '**/vendor-xlsx-*.js',
          '**/jspdf*.js',
          '**/autotable*.js',
          '**/purify*.js',
          '**/html2canvas*.js',
        ],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/privacy\.html/, /^\/terms\.html/, /^\/\.well-known\//],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        // Chunk lazy yang dibuka saat runtime disimpan di cache ini supaya
        // kunjungan berikutnya tidak perlu unduh ulang.
        runtimeCaching: [
          {
            urlPattern: /\/assets\/.*\.(?:js|css)$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'myduit-lazy-chunks',
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          // Font teks Manrope + ikon Material Symbols lokal, ikut precache
          // fonts/*.woff2 di atas — tidak ada Google Fonts lagi.
          // Aset OCR (Tesseract): worker, WASM core, dan model bahasa (ind/eng)
          // same-origin di /ocr (salinAsetOcr). Di-cache agar pemakaian KEDUA dan
          // seterusnya berjalan offline — konsisten dengan janji offline-first
          // app. CacheFirst karena aset ini berversi (URL mengandung versi) dan
          // tidak akan berubah.
          {
            urlPattern: /\/ocr\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'myduit-ocr-assets',
              // Model bahasa ~10-15MB per bahasa + core WASM ~4MB.
              expiration: { maxEntries: 24, maxAgeSeconds: 60 * 60 * 24 * 180 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
    }),
  ],
})