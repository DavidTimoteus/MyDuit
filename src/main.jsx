import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { bacaBahasaAktif } from './lib/i18n.js'
import 'flatpickr/dist/flatpickr.min.css'
import './styles/index.css'

// Fase 6 (R-17): sinkronkan atribut lang dokumen dengan bahasa aktif saat
// boot — sebelumnya index.html selalu lang="id" walau user memilih English,
// jadi pembaca layar mengucapkan teks Inggris dengan aturan bahasa Indonesia.
// simpanBahasa() sudah menjaga lang saat bahasa diganti di tengah sesi.
if (typeof document !== 'undefined' && document.documentElement) {
  document.documentElement.lang = bacaBahasaAktif()
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller)
  const MODAL_SELECTOR = '[aria-modal="true"], .modal-backdrop-wrap, .backdrop-blur-sm'
  // Cek update SW bukan hanya saat load: PWA Android sering resume dari
  // background tanpa reload, jadi bundle lama bisa dipakai berjam-jam.
  // Cek lagi saat app kembali terlihat/fokus/online + berkala 15 menit.
  let regSw = null
  let cekTerakhir = 0
  const cekUpdate = () => {
    if (!regSw || Date.now() - cekTerakhir < 60_000) return
    cekTerakhir = Date.now()
    regSw.update().catch(() => {})
  }
  navigator.serviceWorker.ready.then((reg) => { regSw = reg; cekUpdate() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cekUpdate() })
  window.addEventListener('focus', cekUpdate)
  window.addEventListener('online', cekUpdate)
  setInterval(cekUpdate, 15 * 60_000)
  const cobaReloadAman = () => {
    if (window._swReloading) return
    if (document.querySelector(MODAL_SELECTOR)) {
      window.dispatchEvent(
        new CustomEvent('myduit:toast', {
          detail: {
            type: 'info',
            msg: 'Pembaruan aplikasi siap diterapkan setelah Anda menutup jendela ini.',
          },
        }),
      )
      if (!window._swReloadObserver) {
        const obs = new MutationObserver(() => {
          if (!document.querySelector(MODAL_SELECTOR)) {
            obs.disconnect()
            window._swReloadObserver = null
            if (!window._swReloading) {
              window._swReloading = true
              window.location.reload()
            }
          }
        })
        obs.observe(document.body, { childList: true, subtree: true })
        window._swReloadObserver = obs
      }
      return
    }
    window._swReloading = true
    window.location.reload()
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Abaikan klaim awal SW pada kunjungan pertama (!hadController)
    if (!hadController) return
    cobaReloadAman()
  })
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
