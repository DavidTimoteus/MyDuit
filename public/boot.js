(function () {
  try {
    var t = localStorage.getItem('myduit:theme') || 'neumorphism'
    document.documentElement.setAttribute('data-theme', t)
  } catch {
    // Abaikan error storage pada mode terisolasi
  }

  // Bahasa sebelum bundel React hidup: judul tab, deskripsi, placeholder
  // cold-start index.html, dan 404.html statis aslinya Indonesia, jadi
  // pengguna Inggris melihat Indonesia dulu (judul tab malah selamanya,
  // karena tidak ada yang menimpanya). Deteksi sama dengan
  // bacaBahasaAktif() di src/lib/i18n.js; teks Inggris di bawah menyalin
  // kamus (judul_dokumen/tagline_kalimat/splash_subjudul) karena berkas
  // statis ini tidak bisa mengimpor kamus — ubah keduanya bila berubah.
  // Ganti bahasa di tengah sesi ditangani simpanBahasa().
  try {
    var tersimpan = null
    try { tersimpan = localStorage.getItem('myduit:bahasa') } catch { /* abaikan */ }
    var bahasa = tersimpan === 'id' || tersimpan === 'en' ? tersimpan : null
    if (!bahasa) {
      var loc = String((navigator && navigator.language) || '').toLowerCase()
      bahasa = loc.startsWith('en') ? 'en' : 'id'
    }
    document.documentElement.lang = bahasa
    if (bahasa === 'en') {
      if (document.title.startsWith('MyDuit')) {
        document.title = 'MyDuit — Personal Finance'
        var desc = document.querySelector('meta[name="description"]')
        if (desc) desc.setAttribute('content', 'Track, monitor, and control your personal finances. Offline-first.')
      }
      document.addEventListener('DOMContentLoaded', function () {
        var teks = {
          'root-placeholder-tagline': 'Track. Monitor. Control.',
          'root-placeholder-sub': 'Your income and expenses in one place.',
          'halaman-404-judul': '404 — asset not found',
          'halaman-404-desc': 'The requested file does not exist. Reload the page to get the latest version.',
          'halaman-404-kembali': 'Back to MyDuit',
        }
        for (var id in teks) {
          var el = document.getElementById(id)
          if (el) el.textContent = teks[id]
        }
        if (document.getElementById('halaman-404-judul')) document.title = 'Asset not found — MyDuit'
      })
    }
  } catch {
    // Placeholder bawaan tetap tampil bila deteksi gagal
  }

  window.addEventListener('vite:preloadError', function () {
    try {
      if (!sessionStorage.getItem('myduit-preload-reload')) {
        sessionStorage.setItem('myduit-preload-reload', '1')
        window.location.reload()
      }
    } catch {
      window.location.reload()
    }
  })
})()
