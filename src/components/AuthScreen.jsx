import { GoogleAuthProvider, signInWithCredential, signInWithPopup } from 'firebase/auth'
import { useState } from 'react'
import { getFirebaseApp, googleProvider } from '../lib/firebaseApp.js'
import { konfigurasiSupabase, teksKeamananBackend } from '../lib/supabaseAdapter.js'
import { mulaiLoginGoogle } from '../lib/supabaseAuth.js'
import { useBahasa } from '../lib/i18n.js'

// Kode error Firebase -> kunci kamus (diterjemahkan saat dipakai, bukan saat
// modul dimuat, supaya ikut bahasa aktif).
const PESAN_ERROR = {
  'auth/popup-closed-by-user': 'auth_error_popup_ditutup',
  'auth/cancelled-popup-request': 'auth_error_popup_ditutup',
  'auth/popup-blocked': 'auth_error_popup_diblokir',
  'auth/network-request-failed': 'auth_error_jaringan',
  'auth/configuration-not-found': 'auth_error_metode_google',
  'auth/operation-not-allowed': 'auth_error_metode_google',
  'auth/unauthorized-domain': 'auth_error_domain',
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="var(--color-neu-warning-mid)" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="var(--color-neu-expense)" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="var(--color-neu-primary-mid)" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="var(--color-neu-info)" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
  )
}

export default function AuthScreen({ errorAwal = '' }) {
  const { t: tr } = useBahasa()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(errorAwal)

  async function masuk() {
    if (!navigator.onLine) {
      setError(tr('auth_butuh_internet'))
      return
    }
    setError('')
    setLoading(true)
    try {
      // Audit V-02: backend Supabase login lewat redirect OAuth PKCE;
      // callback ?code= ditukar useAuth sebelum Shell mount.
      const cfg = konfigurasiSupabase()
      if (cfg.aktif) {
        window.location.href = await mulaiLoginGoogle({
          url: cfg.url,
          redirectTo: window.location.origin + window.location.pathname,
        })
        return
      }
      const { auth } = getFirebaseApp()
      const desktop = typeof window !== 'undefined' ? window.myduitDesktop : null
      if (desktop?.hasLoopbackClient && typeof desktop.loginGoogleLoopback === 'function') {
        const res = await desktop.loginGoogleLoopback()
        if (!res?.idToken) throw new Error(res?.error || tr('auth_login_browser_batal'))
        const cred = GoogleAuthProvider.credential(res.idToken)
        await signInWithCredential(auth, cred)
      } else {
        await signInWithPopup(auth, googleProvider)
      }
      // onAuthStateChanged di App akan mengambil alih.
    } catch (e) {
      setError(PESAN_ERROR[e?.code] ? tr(PESAN_ERROR[e.code]) : (e?.message ?? tr('auth_gagal_masuk')))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-screen min-h-dvh flex flex-col items-center justify-center p-6">
      <div className="auth-card clay-card w-full max-w-sm rounded-[32px] p-8 text-center">
        <div className="auth-logo mx-auto mb-5">
          <img src="/favicon.svg" alt="" width="88" height="88" />
        </div>
        <h1 className="brand-title-embossed text-4xl sm:text-5xl font-black tracking-tight">MyDuit</h1>
        <p className="mt-1 text-sm font-semibold text-slate-600">{tr('tagline_kalimat')}</p>
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {tr('auth_desc')}
        </p>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          {tr('kepercayaan_judul')}
        </p>

        <button
          onClick={masuk}
          disabled={loading}
          className="clay-btn btn-lg mt-6 flex w-full items-center justify-center gap-3 text-sm font-bold text-slate-700 transition-all active:scale-[0.98] disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
        >
          {loading ? (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-primary" />
          ) : (
            <GoogleIcon />
          )}
          {loading ? tr('auth_membuka_login') : tr('auth_masuk_google')}
        </button>

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">
            {error}
          </p>
        )}
      </div>
      <p className="mt-6 text-xs font-semibold text-textSecondary">
        {teksKeamananBackend((() => { try { return konfigurasiSupabase().aktif } catch { return false } })())}
      </p>
      <nav aria-label={tr('auth_dokumen_publik')} className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs font-semibold">
        <a className="min-h-6 text-emerald-800 underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700" href="/privacy.html">{tr('auth_privasi')}</a>
        <a className="min-h-6 text-emerald-800 underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700" href="/terms.html">{tr('auth_ketentuan')}</a>
      </nav>
    </main>
  )
}