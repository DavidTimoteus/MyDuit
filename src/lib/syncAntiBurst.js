// Kebijakan waktu sync per pemicu. Pelajaran 11 Des 2026: versi anti-burst
// pertama membuat SEMUA pemicu membayar skenario hipotetis 500 pengguna
// buka bareng — buka aplikasi menunggu acak 5-30 detik, dan sync sukses
// <3 menit dilewati sehingga perubahan antar-perangkat tertahan. Ditambah
// sync hanya jalan saat mount/online, perubahan perangkat lain bisa tidak
// pernah muncul tanpa reload. Sekarang jeda acak besar HANYA untuk pemicu
// yang beneran bisa serentak massal (kembali online, mis. jaringan pulih);
// buka aplikasi nyaris langsung (jitter <=1 detik tanpa op, 0 bila ada op),
// fokus/interval/mutasi tanpa jeda buatan. Pull tetap delta berkursor per
// batch 3 tabel, gagal sementara di-backoff maks 3 percobaan. Data lokal
// tetap aman: semua ini hanya mengatur kapan sync, tidak menghapus op.
export const JEDA_ONLINE_OP_MS = [0, 5000]
export const JEDA_ONLINE_TANPA_OP_MS = [5000, 30000]
export const JEDA_MOUNT_TANPA_OP_MS = [0, 1000]
// Jarak minimum antar-sync hanya untuk pemicu pasif yang bisa beruntun
// (fokus bolak-balik, interval) — bukan jendela buta untuk mount/mutasi.
export const JARAK_MIN_SYNC_MS = { fokus: 10000, interval: 30000 }
export const INTERVAL_SYNC_MS = 60000
export const DEBOUNCE_MUTASI_MS = 800
export const KONKURENSI_PULL = 3
export const BACKOFF_DASAR_MS = [5000, 15000, 45000]
export const MAKS_PERCOBAAN_SYNC = 3
const BACKOFF_MAKS_MS = 120000

// Acak seragam [0,1): crypto bila tersedia (browser/Node), fallback
// Math.random hanya bila crypto tidak ada. Tes meng-inject acak sendiri.
export function acakBawaan() {
  const cryptoObj = globalThis.crypto
  if (cryptoObj?.getRandomValues) {
    const b = new Uint32Array(1)
    cryptoObj.getRandomValues(b)
    return b[0] / 4294967296
  }
  return Math.random()
}
export function acakDalam(min, maks, acak = acakBawaan) {
  return Math.floor(min + acak() * (maks - min + 1))
}
// Pemicu: 'mount' | 'online' | 'fokus' | 'interval' | 'mutasi'.
// Hanya 'online' yang bisa menembak serentak satu wilayah (jaringan pulih),
// jadi hanya itu yang disebar lebar. Perubahan pengguna sendiri ('mutasi',
// atau op tertunda saat mount) tidak pernah ditahan jeda buatan.
export function hitungJedaSync({ adaOpTertunda, pemicu = 'mount', acak = acakBawaan } = {}) {
  if (pemicu === 'online') {
    const [min, maks] = adaOpTertunda ? JEDA_ONLINE_OP_MS : JEDA_ONLINE_TANPA_OP_MS
    return acakDalam(min, maks, acak)
  }
  if (pemicu === 'mount' && !adaOpTertunda) return acakDalam(...JEDA_MOUNT_TANPA_OP_MS, acak)
  return 0
}
export function bagiMenjadiBatch(daftar, ukuran = KONKURENSI_PULL) {
  const hasil = []
  for (let i = 0; i < (daftar?.length || 0); i += ukuran) hasil.push(daftar.slice(i, i + ukuran))
  return hasil
}
export function kunciSyncTerakhir(uid) {
  return `myduit:sync-terakhir:${String(uid)}`
}
export function bacaSyncTerakhir(penyimpanan, uid) {
  try {
    const mentah = penyimpanan?.getItem?.(kunciSyncTerakhir(uid))
    const angka = Number(mentah)
    return Number.isFinite(angka) && angka > 0 ? angka : null
  } catch { return null }
}
export function tulisSyncTerakhir(penyimpanan, uid, sekarang = Date.now()) {
  try { penyimpanan?.setItem?.(kunciSyncTerakhir(uid), String(sekarang)) } catch { /* sync tetap jalan tanpa penanda */ }
}
// Op tertunda/konflik selalu sync. Mount/online/mutasi selalu sync juga:
// membuka aplikasi adalah permintaan data segar, bukan untuk dilewati
// karena sync 2 menit lalu sukses di perangkat INI (perangkat lain bisa
// sudah berubah sesudahnya). Hanya pemicu pasif (fokus/interval) yang
// dihormati jarak minimumnya supaya fokus beruntun tidak jadi polling.
// Gagal baca penanda = fail-open (tetap sync).
export function perluSync({ penyimpanan, uid, adaOpTertunda, adaKonflik, pemicu = 'mount', sekarang = Date.now() } = {}) {
  if (adaOpTertunda || adaKonflik) return true
  const jarakMin = JARAK_MIN_SYNC_MS[pemicu] || 0
  if (!jarakMin) return true
  const terakhir = bacaSyncTerakhir(penyimpanan, uid)
  if (terakhir === null) return true
  return sekarang - terakhir >= jarakMin
}
// Retry hanya untuk galat sementara (429/5xx/jaringan). Auth, gerbang
// migrasi, dan konflik deterministik tidak akan pulih dengan retry.
export function layakCobaLagi(galat) {
  const pesan = String(galat?.message || '')
  if (/MIGRASI_BELUM_LENGKAP|PERLU_LOGIN/.test(pesan)) return false
  const status = galat?.statusHttp
  if (status === 429 || (typeof status === 'number' && status >= 500)) return true
  if (typeof status === 'number') return false
  return /429|5\d\d|timeout|jaringan|network|fetch|ECONN|EAI_AGAIN/i.test(pesan)
}
// Backoff eksponensial 5s/15s/45s + jitter 0-1s. Retry-After server menang
// bila lebih besar (dijepit 120 detik supaya tidak menunggu selamanya).
export function hitungBackoff(percobaanGagal, galat, acak = acakBawaan) {
  const dasar = BACKOFF_DASAR_MS[Math.min(Math.max(percobaanGagal - 1, 0), BACKOFF_DASAR_MS.length - 1)]
  const retryAfter = Number(galat?.retryAfterMs ?? NaN)
  const tunggu = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.max(dasar, retryAfter) : dasar
  return Math.min(tunggu + acakDalam(0, 1000, acak), BACKOFF_MAKS_MS)
}
// Jalankan percobaan dengan backoff; berhenti sesudah MAKS_PERCOBAAN_SYNC
// percobaan total atau galat yang tidak layak retry. `tidur` di-inject
// supaya tes tidak menunggu detik sungguhan.
export async function cobaDenganBackoff(percobaan, { tidur = (ms) => new Promise((r) => setTimeout(r, ms)), acak = acakBawaan } = {}) {
  let gagal = 0
  for (;;) {
    try {
      return await percobaan()
    } catch (e) {
      gagal++
      if (gagal >= MAKS_PERCOBAAN_SYNC || !layakCobaLagi(e)) throw e
      await tidur(hitungBackoff(gagal, e, acak))
    }
  }
}
// Penunda yang bisa dibatalkan (unmount / sync sudah jalan): tunggu()
// true bila jeda penuh, false bila dibatalkan.
export function buatPenunda() {
  let id = null
  let selesai = null
  return {
    tunggu(ms) {
      if (ms <= 0) return Promise.resolve(true)
      return new Promise((resolve) => {
        selesai = resolve
        id = setTimeout(() => { id = null; selesai = null; resolve(true) }, ms)
      })
    },
    batalkan() {
      if (id !== null) { clearTimeout(id); id = null }
      if (selesai) { const s = selesai; selesai = null; s(false) }
    },
  }
}
