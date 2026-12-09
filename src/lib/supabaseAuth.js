// Auth Supabase tanpa SDK: Google OAuth PKCE + sesi lokal ber-expires_at.
// Aktif hanya di belakang flag VITE_BACKEND=supabase.
import { validasiUrlSupabase } from './supabaseAdapter.js'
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
  return `${validasiUrlSupabase(url)}/auth/v1/authorize?${q}`
}
// Callback OAuth: sukses = ?code= PKCE di query. Gagal (consent ditolak,
// akun bukan test user saat consent Testing, galat server) kembali dengan
// error=... di query atau hash. Pesan dibuat tetap per kode error yang
// dikenal; error_description mentah dari URL TIDAK dipantulkan ke UI
// (OWASP: reflected input) dan kode di hash tidak pernah diterima (V-03).
const PESAN_CALLBACK = {
  access_denied: 'Login Google ditolak atau dibatalkan. Coba lagi, atau pakai akun yang diizinkan.',
  server_error: 'Server login sedang bermasalah. Coba lagi sebentar lagi.',
  temporarily_unavailable: 'Server login sedang tidak tersedia. Coba lagi sebentar lagi.',
}
export function bacaCallbackAuth(search = '', hash = '') {
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''))
  const h = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  const mentah = q.get('error') || h.get('error')
  if (mentah) {
    const error = /^[a-z_]{1,64}$/.test(mentah) ? mentah : 'tidak_dikenal'
    return {
      code: null,
      error,
      pesan: PESAN_CALLBACK[error] || 'Login Google gagal. Coba lagi.',
    }
  }
  return { code: q.get('code') || null, error: null, pesan: '' }
}
export function hapusVerifierPkce() {
  try { sessionStorage.removeItem(KUNCI_VERIFIER) } catch { /* abaikan */ }
}
export async function mulaiLoginGoogle({ url, redirectTo }) {
  const { verifier, challenge } = await buatPkce()
  sessionStorage.setItem(KUNCI_VERIFIER, verifier)
  return urlLoginGoogle(url, redirectTo, challenge)
}
// Single-flight per kode: useAuth dan Shell sama-sama menukar ?code=
// callback saat mount. Kode auth sekali pakai, jadi penukaran kedua
// pasti ditolak server dan bisa mengubah login sukses jadi status error.
// Pemanggil bersamaan berbagi satu request; entri dibuang begitu selesai.
const tukarBerjalan = new Map()
export function tukarKodePkce({ url, anonKey, code, fetchFn = fetch }) {
  const kunci = `${validasiUrlSupabase(url)}\n${code}`
  const berjalan = tukarBerjalan.get(kunci)
  if (berjalan) return berjalan
  const janji = (async () => {
    const verifier = sessionStorage.getItem(KUNCI_VERIFIER)
    if (!verifier) throw new Error('PKCE verifier tidak ditemukan')
    const res = await fetchFn(`${validasiUrlSupabase(url)}/auth/v1/token?grant_type=pkce`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    })
    if (!res.ok) throw new Error(`tukar kode PKCE gagal ${res.status}`)
    sessionStorage.removeItem(KUNCI_VERIFIER)
    return normalisasiSesi(await res.json())
  })()
  tukarBerjalan.set(kunci, janji)
  const bersihkan = () => {
    if (tukarBerjalan.get(kunci) === janji) tukarBerjalan.delete(kunci)
  }
  janji.then(bersihkan, bersihkan)
  return janji
}
export function normalisasiSesi(sesi, sekarang = Date.now()) {
  if (!sesi?.access_token) return null
  // Allowlist (OWASP minimisasi data sensitif): respons auth bisa membawa
  // provider_token/provider_refresh_token Google dan identitas mentah;
  // field itu tidak dipakai UI dan tidak boleh ikut tersimpan di
  // localStorage. Hanya token sesi + profil tampilan yang dipertahankan.
  const metaMentah = sesi.user?.user_metadata || {}
  const userMetadata = {}
  for (const kunci of ['full_name', 'name', 'avatar_url', 'picture']) {
    if (typeof metaMentah[kunci] === 'string' && metaMentah[kunci]) userMetadata[kunci] = metaMentah[kunci]
  }
  const user = sesi.user?.id || sesi.user?.email || Object.keys(userMetadata).length
    ? {
        ...(sesi.user?.id ? { id: sesi.user.id } : {}),
        ...(sesi.user?.email ? { email: sesi.user.email } : {}),
        ...(Object.keys(userMetadata).length ? { user_metadata: userMetadata } : {}),
      }
    : null
  return {
    access_token: sesi.access_token,
    ...(sesi.refresh_token ? { refresh_token: sesi.refresh_token } : {}),
    ...(sesi.token_type ? { token_type: sesi.token_type } : {}),
    expires_at: sesi.expires_at
      ? (sesi.expires_at > 1e12 ? sesi.expires_at : sesi.expires_at * 1000)
      : sekarang + Number(sesi.expires_in || 3600) * 1000,
    ...(user ? { user } : {}),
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
export function hapusSesi() {
  localStorage.removeItem(KUNCI_SESI)
  try { sessionStorage.removeItem(KUNCI_VERIFIER) } catch { /* abaikan */ }
}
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
// Single-flight per refresh token: useAuth, sync Shell, dan BackupModal
// bisa me-refresh bersamaan. Supabase merotasi refresh token, jadi
// pemakaian kedua token lama ditolak — dan pemanggil yang gagal bisa
// menghapus sesi segar yang baru disimpan pemanggil lain. Pemanggil
// bersamaan berbagi satu request; entri dibuang begitu selesai.
const refreshBerjalan = new Map()
export function segarkanSesi({ url, anonKey, refreshToken, fetchFn = fetch }) {
  const berjalan = refreshBerjalan.get(refreshToken)
  if (berjalan) return berjalan
  const janji = (async () => {
    const res = await fetchFn(`${validasiUrlSupabase(url)}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    })
    if (!res.ok) throw new Error(`refresh sesi gagal ${res.status}`)
    return normalisasiSesi(await res.json())
  })()
  refreshBerjalan.set(refreshToken, janji)
  const bersihkan = () => {
    if (refreshBerjalan.get(refreshToken) === janji) refreshBerjalan.delete(refreshToken)
  }
  janji.then(bersihkan, bersihkan)
  return janji
}
// F-09 lanjutan: access token Supabase berumur pendek (~1 jam), sedangkan
// sync bisa terjadi jauh sesudah mount (kembali online, PWA lama terbuka).
// Refresh proaktif bila token kedaluwarsa atau <60 detik lagi kedaluwarsa
// supaya sync tidak putus 401 di tengah jalan. Token masih segar = tanpa
// fetch. Refresh gagal: token sudah mati -> sesi dibersihkan + null
// (fail-closed); token masih berlaku -> sesi lama dipertahankan.
export async function pastikanSesiSegar({
  url, anonKey, sesi = bacaSesi(), fetchFn = fetch, sekarang = Date.now(), ambangMs = 60_000,
} = {}) {
  if (!sesi?.access_token) return null
  const kedaluwarsa = sesiKedaluwarsa(sesi, sekarang)
  if (!kedaluwarsa && sesi.expires_at - sekarang > ambangMs) return sesi
  if (!sesi.refresh_token) {
    if (kedaluwarsa) { hapusSesi(); return null }
    return sesi
  }
  try {
    return simpanSesi(await segarkanSesi({
      url, anonKey, refreshToken: sesi.refresh_token, fetchFn,
    }))
  } catch {
    if (kedaluwarsa) { hapusSesi(); return null }
    return sesi
  }
}
// F-09: logout scope global (semua sesi/refresh token dicabut server),
// sesi + verifier PKCE selalu dibersihkan lokal. Tanpa token tidak ada
// request yang dikirim (jangan kirim Authorization kosong).
export async function logoutSupabase({ url, anonKey, token, fetchFn = fetch }) {
  try {
    if (token) {
      await fetchFn(`${validasiUrlSupabase(url)}/auth/v1/logout?scope=global`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      })
    }
  } finally {
    hapusSesi()
  }
}
// F-03: profil dibuat RPC pastikan_profil (migrasi 0010) yang memaksa
// user_id dari JWT; insert langsung ke tabel profil ditutup server.
export async function pastikanProfil({ url, anonKey, token, user, fetchFn = fetch }) {
  if (!token) throw new Error('PERLU_LOGIN: token sesi Supabase kosong')
  if (!user?.id) throw new Error('user sesi tidak ada')
  const res = await fetchFn(`${validasiUrlSupabase(url)}/rest/v1/rpc/pastikan_profil`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_nama: user.user_metadata?.full_name || user.user_metadata?.name || '',
    }),
  })
  if (!res.ok) throw new Error(`buat profil gagal ${res.status}`)
}

// Basis mata uang di profil Supabase (pengganti meta/mataUang Firestore):
// profil.mata_uang + mata_uang_ditetapkan (migrasi 0009). Default kolom
// 'IDR' tidak boleh mengunci onboarding akun kosong, jadi penanda
// ditetapkan membedakan "belum dipilih" dari "memilih IDR".
export function putuskanBasisProfil({ profil, adaDataLokal, provisional = 'IDR' } = {}) {
  const kode = String(profil?.mataUang || '').trim().toUpperCase()
  const valid = /^[A-Z]{3}$/.test(kode)
  if (valid && profil.ditetapkan) return { basis: kode, terkunci: true, perluTulis: false }
  // Non-IDR tanpa penanda hanya bisa hasil pilihan sebelum migrasi 0009.
  if (valid && kode !== 'IDR') return { basis: kode, terkunci: true, perluTulis: true }
  // Akun lama yang sudah punya data dianggap berbasis IDR (setara Firestore).
  if (adaDataLokal) return { basis: 'IDR', terkunci: true, perluTulis: true }
  const prov = /^[A-Z]{3}$/.test(String(provisional || '').toUpperCase())
    ? String(provisional).toUpperCase() : 'IDR'
  return { basis: prov, terkunci: false, perluTulis: false }
}
function headerProfil(anonKey, token) {
  if (!token) throw new Error('PERLU_LOGIN: token sesi Supabase kosong')
  return { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
}
export async function bacaProfilMataUang({ url, anonKey, token, fetchFn = fetch }) {
  const headers = headerProfil(anonKey, token)
  const dasar = `${validasiUrlSupabase(url)}/rest/v1/profil`
  let res = await fetchFn(`${dasar}?select=mata_uang,mata_uang_ditetapkan`, { headers })
  if (!res.ok && res.status === 400) {
    // Server belum migrasi 0009: baca kolom lama, penanda dianggap belum ada.
    res = await fetchFn(`${dasar}?select=mata_uang`, { headers })
  }
  if (!res.ok) throw new Error(`baca profil gagal ${res.status}`)
  const baris = await res.json()
  const p = Array.isArray(baris) ? baris[0] : null
  if (!p) return null
  return { mataUang: p.mata_uang || '', ditetapkan: p.mata_uang_ditetapkan === true }
}
export async function tulisProfilMataUang({ url, anonKey, token, uid, mataUang, fetchFn = fetch }) {
  const kode = String(mataUang || '').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(kode)) throw new Error('Kode mata uang tidak valid.')
  if (!uid) throw new Error('uid wajib untuk menulis profil')
  const headers = { ...headerProfil(anonKey, token), Prefer: 'return=representation' }
  const target = `${validasiUrlSupabase(url)}/rest/v1/profil?user_id=eq.${encodeURIComponent(uid)}`
  const kirim = (body) => fetchFn(target, { method: 'PATCH', headers, body: JSON.stringify(body) })
  let res = await kirim({ mata_uang: kode, mata_uang_ditetapkan: true, updated_at: new Date().toISOString() })
  if (!res.ok && res.status === 400) {
    res = await kirim({ mata_uang: kode, updated_at: new Date().toISOString() })
  }
  if (!res.ok) throw new Error(`tulis profil gagal ${res.status}`)
  const baris = await res.json().catch(() => null)
  if (Array.isArray(baris) && baris.length === 0) throw new Error('profil tidak ditemukan')
}
