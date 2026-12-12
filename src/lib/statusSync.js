// Turunan keadaan indikator status sinkronisasi dari fakta yang benar-benar
// diketahui klien: antrean outbox (pending), konflik tersimpan, apakah sync
// SEDANG jalan (bukan cuma menunggu debounce/jeda/backoff), kegagalan sync
// terakhir, dan koneksi. Murni tanpa DOM/jaringan supaya bisa dites.
//
// Kejujuran keadaan:
// - 'tersinkron' hanya bila antrean terbukti kosong dan sync terakhir tidak
//   gagal; sebelum antrean pertama kali terbaca keadaannya 'memeriksa',
//   bukan mengklaim tersinkron.
// - 'menyinkronkan' hanya saat pemanggil menandai sync benar-benar jalan.
// - konflik menang atas keadaan lain: itu yang butuh keputusan pengguna,
//   walau ada juga op menunggu (angkanya tetap tampil di detail).
// Alasan kegagalan sync terakhir dalam bahasa sebab, bukan tebakan:
// semua galat dulu dilabeli "coba lagi saat koneksi membaik" walau
// jaringan lancar dan sebabnya login kedaluwarsa, gerbang migrasi,
// server sibuk, atau perubahan ditolak server (keluhan Boss 12 Des
// 2026). Klasifikasi dari fakta galat adaptor (statusHttp +
// kodeSupabase, lihat supabaseAdapter) dan pesan gerbang; yang tidak
// dikenali tetap 'tidak-diketahui', tidak dituduh jaringan.
// - 'jaringan': fetch gagal sebelum jawaban server (tanpa status HTTP)
// - 'login': sesi ditolak/kedaluwarsa (401/403, PERLU_LOGIN)
// - 'migrasi': gerbang versi migrasi menahan sync
// - 'server': server sibuk/belum siap (429, 5xx, fungsi belum terpasang)
// - 'ditolak': server menolak perubahan ini (400/409/422 deterministik)
export function alasanGagalSync(galat, { online = true } = {}) {
  const pesan = String(galat?.message || galat || '')
  if (/MIGRASI_BELUM_LENGKAP/.test(pesan)) return 'migrasi'
  const status = galat?.statusHttp
  if (status === 401 || status === 403 || /PERLU_LOGIN|tidak login/i.test(pesan)) return 'login'
  if (status === 429 || (typeof status === 'number' && status >= 500)) return 'server'
  if (status === 400 || status === 409 || status === 422) return 'ditolak'
  if (typeof status === 'number') return 'server'
  if (!online || /failed to fetch|network|jaringan|timeout|ECONN|EAI_AGAIN|load failed/i.test(pesan)) {
    return 'jaringan'
  }
  return 'tidak-diketahui'
}

export function turunkanStatusSync({
  online = true,
  pending = null,
  konflik = 0,
  berjalan = false,
  gagal = false,
  gagalPeriksa = false,
  demo = false,
  alasanGagal = null,
} = {}) {
  const bersih = (n) => Math.max(0, Math.floor(Number(n) || 0))
  const jumlahKonflik = bersih(konflik)
  const jumlahPending = pending === null || pending === undefined ? null : bersih(pending)
  let keadaan
  if (demo) keadaan = 'demo'
  else if (jumlahKonflik > 0) keadaan = 'konflik'
  else if (gagalPeriksa) keadaan = 'gagal'
  else if (berjalan) keadaan = 'menyinkronkan'
  else if (jumlahPending === null) keadaan = 'memeriksa'
  else if (!online) keadaan = jumlahPending > 0 ? 'offline-menunggu' : 'offline'
  else if (gagal) keadaan = 'gagal'
  else if (jumlahPending > 0) keadaan = 'menunggu'
  else keadaan = 'tersinkron'
  return {
    keadaan,
    pending: jumlahPending,
    konflik: jumlahKonflik,
    // Alasan hanya bermakna saat keadaan gagal; keadaan lain tidak
    // membawa sisa alasan lama.
    alasanGagal: keadaan === 'gagal'
      ? (gagalPeriksa ? 'periksa' : (alasanGagal || 'tidak-diketahui'))
      : null,
  }
}
