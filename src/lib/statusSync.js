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
export function turunkanStatusSync({
  online = true,
  pending = null,
  konflik = 0,
  berjalan = false,
  gagal = false,
  gagalPeriksa = false,
  demo = false,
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
  return { keadaan, pending: jumlahPending, konflik: jumlahKonflik }
}
