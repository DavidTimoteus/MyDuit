import { useEffect, useState } from 'react'
import { portalBody } from '../lib/portal.js'

const KUNCI_OFFLINE = 'myduit:offline-sejak'

// Pop-up sesudah kembali online dari offline lama: sinkronisasi Firestore
// memakai last-write-wins, jadi duplikat/konflik hanya bisa diputuskan
// user sendiri lewat Periksa Data — sistem mengabari, tidak menghapus.
export default function SyncConflictPopup({ onPeriksa }) {
  const [tampil, setTampil] = useState(false)

  useEffect(() => {
    const tandaiOffline = () => {
      try { localStorage.setItem(KUNCI_OFFLINE, String(Date.now())) } catch { /* abaikan */ }
    }
    const kembaliOnline = () => {
      let sejak = 0
      try { sejak = Number(localStorage.getItem(KUNCI_OFFLINE) || 0) } catch { /* abaikan */ }
      try { localStorage.removeItem(KUNCI_OFFLINE) } catch { /* abaikan */ }
      if (sejak && Date.now() - sejak > 60_000) setTampil(true)
    }
    if (navigator.onLine === false) tandaiOffline()
    window.addEventListener('offline', tandaiOffline)
    window.addEventListener('online', kembaliOnline)
    return () => {
      window.removeEventListener('offline', tandaiOffline)
      window.removeEventListener('online', kembaliOnline)
    }
  }, [])

  if (!tampil) return null
  return portalBody(
    <div className="modal-backdrop-wrap fixed inset-0 z-[10050] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label="Sinkronisasi selesai"
        className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <span className="material-symbols-outlined icon-md">sync_problem</span>
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-slate-800">Kembali Daring</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Data saat luring sudah disinkronkan. Kalau ada catatan yang sama dari
              perangkat lain, bisa muncul duplikat atau konflik — periksa dan
              putuskan sendiri, sistem tidak menghapus apa pun otomatis.
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setTampil(false)}
            className="clay-btn clay-btn-secondary btn-md text-xs font-bold text-slate-600">
            Nanti Saja
          </button>
          <button type="button" onClick={() => { setTampil(false); onPeriksa?.() }}
            className="clay-btn clay-key-blue solid-blue btn-md text-xs font-extrabold text-white">
            Periksa Data
          </button>
        </div>
      </div>
    </div>,
  )
}
