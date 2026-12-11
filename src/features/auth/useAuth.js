import { onAuthStateChanged } from 'firebase/auth'
import { useEffect, useState } from 'react'
import { getFirebaseApp } from '../../lib/firebaseApp.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import {
  bacaCallbackAuth, bacaSesi, hapusSesi, hapusVerifierPkce, penggunaDariSesi,
  segarkanSesi, sesiKedaluwarsa, simpanSesi, tukarKodePkce,
} from '../../lib/supabaseAuth.js'
import { t } from '../../lib/i18n.js'

export function isLocalMockAllowed() {
  if (import.meta.env?.DEV) return true
  if (typeof window === 'undefined') return false
  if (window.myduitDesktop) return false
  return ['localhost', '127.0.0.1', '[::1]'].includes(window.location?.hostname)
}

// Audit V-02: backend Supabase punya gerbang login sendiri. Callback PKCE
// (?code=) ditukar di sini — sebelum Shell mount — lalu sesi lokal dibaca;
// sesi kedaluwarsa di-refresh sekali, gagal refresh = keluar (bukan anon).
function jalankanAuthSupabase(cfg, setState) {
  let batal = false
  const terapkan = (sesi) => {
    if (batal) return
    const user = penggunaDariSesi(sesi)
    setState(user ? { status: 'masuk', user } : { status: 'keluar', user: null })
  }
  ;(async () => {
    try {
      const callback = bacaCallbackAuth(window.location.search, window.location.hash)
      let sesi = null
      if (callback.error) {
        // Login gagal di provider: bersihkan URL + verifier, kembali ke
        // layar login dengan pesan jelas (bukan diam / layar setup buntu).
        hapusVerifierPkce()
        history.replaceState(null, '', window.location.pathname)
        if (!batal) setState({ status: 'keluar', user: null, error: callback.pesan })
        return
      }
      if (callback.code) {
        try {
          sesi = simpanSesi(await tukarKodePkce({ url: cfg.url, anonKey: cfg.anonKey, code: callback.code }))
        } catch {
          // Kode sekali pakai yang gagal ditukar tidak boleh tertinggal di
          // URL: reload akan mengulang kode mati yang sama selamanya.
          hapusVerifierPkce()
          history.replaceState(null, '', window.location.pathname)
          if (!batal) {
            setState({ status: 'keluar', user: null, error: t('auth_login_gagal_diselesaikan') })
          }
          return
        }
        history.replaceState(null, '', window.location.pathname)
      } else {
        // Token implicit-flow di hash tidak pernah dipakai (V-03); bersihkan.
        if (window.location.hash.includes('access_token')) {
          history.replaceState(null, '', window.location.pathname)
        }
        sesi = bacaSesi()
      }
      if (sesi && sesiKedaluwarsa(sesi)) {
        if (!sesi.refresh_token) {
          hapusSesi()
          sesi = null
        } else {
          try {
            sesi = simpanSesi(await segarkanSesi({
              url: cfg.url, anonKey: cfg.anonKey, refreshToken: sesi.refresh_token,
            }))
          } catch {
            hapusSesi()
            sesi = null
          }
        }
      }
      terapkan(sesi)
    } catch (e) {
      if (!batal) setState({ status: 'error', user: null, error: e?.message ?? String(e) })
    }
  })()
  // Login/logout di tab lain ikut tercermin lewat event storage.
  const onStorage = (e) => {
    if (e.key === 'myduit:supabase-sesi') terapkan(bacaSesi())
  }
  window.addEventListener('storage', onStorage)
  return () => {
    batal = true
    window.removeEventListener('storage', onStorage)
  }
}

// status: 'loading' (cek sesi) | 'masuk' | 'keluar' | 'error'
export function useAuth() {
  const [state, setState] = useState({ status: 'loading', user: null })

  useEffect(() => {
    if (typeof window !== 'undefined' && isLocalMockAllowed()) {
      try {
        if (localStorage.getItem('myduit:mock_unauth')) {
          setState({ status: 'keluar', user: null })
          return () => {}
        }
        const mockFlag = window.__MYDUIT_MOCK_USER__ || localStorage.getItem('myduit:mock_user')
        if (mockFlag) {
          setState({
            status: 'masuk',
            user: {
              uid: 'demo_user_001',
              email: 'demo@myduit.app',
              displayName: 'Demo User',
              photoURL: 'https://lh3.googleusercontent.com/a/default-user',
            },
          })
          return () => {}
        }
      } catch {
        // Abaikan error akses storage pada mode terisolasi
      }
    }
    let cfg
    try {
      cfg = konfigurasiSupabase()
    } catch (e) {
      setState({ status: 'error', user: null, error: e?.message ?? String(e) })
      return () => {}
    }
    if (cfg.aktif) return jalankanAuthSupabase(cfg, setState)
    let unsub = () => {}
    try {
      const { auth } = getFirebaseApp()
      unsub = onAuthStateChanged(auth, (user) => {
        setState({ status: user ? 'masuk' : 'keluar', user })
      })
    } catch (e) {
      setState({ status: 'error', user: null, error: e?.message ?? String(e) })
    }
    return () => unsub()
  }, [])

  return state
}
