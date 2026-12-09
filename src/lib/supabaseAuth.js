// Auth Supabase tanpa SDK: Google OAuth + sesi tersimpan lokal.
// Aktif hanya di belakang flag VITE_BACKEND=supabase.
const KUNCI_SESI = 'myduit:supabase-sesi'
export function urlLoginGoogle(url, redirectTo) {
  return `${url.replace(/\/$/, '')}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`
}
export function simpanSesi(sesi) {
  localStorage.setItem(KUNCI_SESI, JSON.stringify(sesi))
}
export function bacaSesi() {
  try { return JSON.parse(localStorage.getItem(KUNCI_SESI)) } catch { return null }
}
export function hapusSesi() { localStorage.removeItem(KUNCI_SESI) }
export function sesiDariHash(hash) {
  const p = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  const access = p.get('access_token')
  if (!access) return null
  return { access_token: access, refresh_token: p.get('refresh_token'), expires_in: Number(p.get('expires_in') || 3600) }
}
export async function segarkanSesi({ url, anonKey, refreshToken, fetchFn = fetch }) {
  const res = await fetchFn(`${url.replace(/\/$/, '')}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  })
  if (!res.ok) throw new Error(`refresh sesi gagal ${res.status}`)
  return res.json()
}
