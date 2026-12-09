// Auth Supabase tanpa SDK: Google OAuth PKCE + sesi lokal ber-expires_at.
// Aktif hanya di belakang flag VITE_BACKEND=supabase.
const KUNCI_SESI = 'myduit:supabase-sesi'
const KUNCI_VERIFIER = 'myduit:supabase-pkce-verifier'
function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export async function buatPkce() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return { verifier, challenge: base64Url(new Uint8Array(digest)) }
}
export function urlLoginGoogle(url, redirectTo, challenge) {
  const q = new URLSearchParams({ provider: 'google', redirect_to: redirectTo })
  if (challenge) {
    q.set('code_challenge', challenge)
    q.set('code_challenge_method', 'S256')
  }
  return `${url.replace(/\/$/, '')}/auth/v1/authorize?${q}`
}
export async function mulaiLoginGoogle({ url, redirectTo }) {
  const { verifier, challenge } = await buatPkce()
  sessionStorage.setItem(KUNCI_VERIFIER, verifier)
  return urlLoginGoogle(url, redirectTo, challenge)
}
export async function tukarKodePkce({ url, anonKey, code, fetchFn = fetch }) {
  const verifier = sessionStorage.getItem(KUNCI_VERIFIER)
  if (!verifier) throw new Error('PKCE verifier tidak ditemukan')
  const res = await fetchFn(`${url.replace(/\/$/, '')}/auth/v1/token?grant_type=pkce`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
  })
  if (!res.ok) throw new Error(`tukar kode PKCE gagal ${res.status}`)
  sessionStorage.removeItem(KUNCI_VERIFIER)
  return normalisasiSesi(await res.json())
}
export function normalisasiSesi(sesi, sekarang = Date.now()) {
  if (!sesi?.access_token) return null
  return {
    ...sesi,
    expires_at: sesi.expires_at
      ? (sesi.expires_at > 1e12 ? sesi.expires_at : sesi.expires_at * 1000)
      : sekarang + Number(sesi.expires_in || 3600) * 1000,
  }
}
export function simpanSesi(sesi) {
  const normal = normalisasiSesi(sesi)
  if (normal) localStorage.setItem(KUNCI_SESI, JSON.stringify(normal))
  return normal
}
export function bacaSesi() {
  try { return normalisasiSesi(JSON.parse(localStorage.getItem(KUNCI_SESI))) } catch { return null }
}
export function sesiKedaluwarsa(sesi, sekarang = Date.now()) {
  return !sesi?.expires_at || sesi.expires_at <= sekarang
}
export function hapusSesi() { localStorage.removeItem(KUNCI_SESI) }
// UID pemilik sesi: user.id bila ikut tersimpan, selain itu klaim sub JWT.
// Dipakai menamai IndexedDB per-UID (audit V-04). Implicit-flow hash sudah
// dihapus (audit V-03): callback hanya menerima ?code= PKCE.
function klaimJwt(sesi) {
  const bagian = String(sesi?.access_token || '').split('.')
  if (bagian.length !== 3) return null
  try {
    const b64 = bagian[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    return JSON.parse(atob(padded))
  } catch { return null }
}
export function uidDariSesi(sesi) {
  if (sesi?.user?.id) return sesi.user.id
  return klaimJwt(sesi)?.sub || null
}
// Petakan sesi Supabase ke bentuk user yang dipakai UI (sama seperti user
// Firebase: uid/email/displayName/photoURL) supaya Shell tidak perlu tahu
// backend mana yang aktif (audit V-02). Null bila sesi tidak punya UID.
export function penggunaDariSesi(sesi) {
  const uid = uidDariSesi(sesi)
  if (!uid) return null
  const klaim = klaimJwt(sesi) || {}
  const meta = sesi?.user?.user_metadata || klaim.user_metadata || {}
  return {
    uid,
    email: sesi?.user?.email || klaim.email || '',
    displayName: meta.full_name || meta.name || '',
    photoURL: meta.avatar_url || meta.picture || '',
  }
}
export async function segarkanSesi({ url, anonKey, refreshToken, fetchFn = fetch }) {
  const res = await fetchFn(`${url.replace(/\/$/, '')}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  })
  if (!res.ok) throw new Error(`refresh sesi gagal ${res.status}`)
  return normalisasiSesi(await res.json())
}
export async function logoutSupabase({ url, anonKey, token, fetchFn = fetch }) {
  try {
    await fetchFn(`${url.replace(/\/$/, '')}/auth/v1/logout`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    })
  } finally {
    hapusSesi()
  }
}
export async function pastikanProfil({ url, anonKey, token, user, fetchFn = fetch }) {
  if (!token) throw new Error('PERLU_LOGIN: token sesi Supabase kosong')
  if (!user?.id) throw new Error('user sesi tidak ada')
  const res = await fetchFn(`${url.replace(/\/$/, '')}/rest/v1/profil?on_conflict=user_id`, {
    method: 'POST',
    headers: {
      apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
      Prefer: 'resolution=ignore-duplicates,return=minimal',
    },
    body: JSON.stringify({
      user_id: user.id,
      nama: user.user_metadata?.full_name || user.user_metadata?.name || '',
    }),
  })
  if (!res.ok) throw new Error(`buat profil gagal ${res.status}`)
}
