// Ringkasan konflik sinkronisasi untuk halaman penanganan: detail tapi
// ringkas — apa yang bentrok, isi versi lokal, kapan dibuat/terdeteksi.
// Murni (tanpa DOM) supaya bisa dites; nominal diformat pemanggil.
const LABEL_TABEL = {
  akun: 'Rekening', kategori: 'Kategori', utang: 'Utang',
  transaksi: 'Transaksi', budget: 'Anggaran', pembayaran_utang: 'Pembayaran utang',
}
const LABEL_TIPE = {
  transaksi: 'Transaksi', bayar_utang: 'Pembayaran utang',
  pindah_saldo: 'Pindah saldo', koreksi_saldo: 'Koreksi saldo',
  hapus_pindah_saldo: 'Hapus pindah saldo',
  hapus_pembayaran_utang: 'Hapus pembayaran utang',
}
const LABEL_AKSI = { insert: 'tambah', update: 'ubah', delete: 'hapus' }

// Penjelasan alasan server apa adanya: guard hapus khusus/bayar menolak
// dengan alasan deterministik, mengulang op yang sama tanpa perubahan
// server pasti bentrok lagi — user wajib tahu sebab persisnya.
const PENJELASAN_ALASAN = {
  pembayaran_sudah_terhapus: 'Pembayaran ini sudah terhapus di server, tetapi transaksi pasangannya masih ada.',
  utang_sudah_terhapus: 'Utang pasangannya sudah terhapus di server.',
  utang_tidak_aktif: 'Utang pasangannya sudah tidak aktif di server.',
  akun_tidak_aktif: 'Rekening pasangannya sudah tidak aktif di server.',
  kategori_tidak_aktif: 'Kategori pasangannya sudah tidak aktif di server.',
  tautan_tidak_cocok: 'Tautan pembayaran dan transaksi pasangannya tidak cocok di server.',
  kredit_melebihi_sisa: 'Jumlah pembayaran melebihi sisa utang di server.',
  id_sudah_dipakai: 'Data dengan id yang sama sudah ada di server.',
  saldo_tidak_mencukupi: 'Saldo rekening di server tidak mencukupi untuk pembayaran ini.',
  nominal_tidak_valid: 'Nominal perubahan ini tidak sah menurut server.',
  payload_ditolak_server: 'Isi perubahan ini ditolak server.',
  transaksi_sudah_terhapus: 'Transaksi ini sudah terhapus di server.',
  kategori_masih_dipakai: 'Kategori ini masih dipakai data lain di server.',
  total_di_bawah_terbayar: 'Total utang di bawah jumlah yang sudah terbayar di server.',
}
export function pesanAlasanKonflik(hasil) {
  if (hasil?.alasan && PENJELASAN_ALASAN[hasil.alasan]) return PENJELASAN_ALASAN[hasil.alasan]
  if (hasil?.status === 'tidak_ditemukan') return 'Data pasangannya sudah tidak ada di server.'
  return null
}

// Baris server yang versinya menentukan konflik ini (untuk "pakai versi saya").
export function targetVersiKonflik(op) {
  const d = op?.data || {}
  if (op?.tipe === 'transaksi') return { tabel: 'transaksi', id: op.id }
  if (op?.tipe === 'umum') return { tabel: op.tabel, id: op.id }
  if (op?.tipe === 'bayar_utang') return { tabel: 'utang', id: d.utangId }
  if (op?.tipe === 'koreksi_saldo') return { tabel: 'akun', id: d.akunId }
  if (op?.tipe === 'hapus_pindah_saldo' || op?.tipe === 'hapus_pembayaran_utang') {
    return { tabel: 'transaksi', id: d.transaksiId }
  }
  return null // pindah_saldo: id sudah ada di server, kirim ulang pasti bentrok lagi
}

export function ringkasKonflik(op) {
  const d = op?.data || {}
  const judul = op?.tipe === 'umum'
    ? `${LABEL_TABEL[op.tabel] || 'Data'} (${LABEL_AKSI[op.aksi] || 'ubah'})`
    : (LABEL_TIPE[op?.tipe] || 'Perubahan data')
  const tidakValid = op?.hasil?.status === 'tidak_valid'
  const rincian = []
  const tambah = (label, nilai) => {
    if (nilai !== null && nilai !== undefined && nilai !== '') rincian.push({ label, nilai: String(nilai) })
  }
  tambah('Nama', d.nama || d.nama_pihak)
  tambah('Catatan', d.catatan)
  if (Number.isFinite(Number(d.jumlah)) && d.jumlah !== undefined) tambah('Nominal', `Rp${Number(d.jumlah).toLocaleString('id-ID')}`)
  if (Number.isFinite(Number(d.total)) && d.total !== undefined) tambah('Total', `Rp${Number(d.total).toLocaleString('id-ID')}`)
  if (Number.isFinite(Number(d.saldoBaru))) tambah('Saldo baru', `Rp${Number(d.saldoBaru).toLocaleString('id-ID')}`)
  if (Number.isFinite(Number(d.batas))) tambah('Batas', `Rp${Number(d.batas).toLocaleString('id-ID')}`)
  tambah('Tanggal', d.tanggal)
  const bisaPakaiSaya = !tidakValid && Boolean(targetVersiKonflik(op)?.id)
  return {
    judul,
    tidakValid,
    penjelasan: pesanAlasanKonflik(op?.hasil) || (tidakValid
      ? 'Server menolak perubahan ini karena isinya tidak sah. Versi server tetap dipakai bila kamu memilihnya.'
      : 'Data yang sama berubah di perangkat lain sesudah perubahan ini dibuat, jadi server menolak menimpanya.'),
    rincian: rincian.slice(0, 4),
    dibuat: op?.dibuat || null,
    terdeteksi: op?.konflikPada || null,
    versiServer: op?.hasil?.version_server ?? null,
    bisaPakaiSaya,
    // Tombol "Pakai Versi Saya" yang disabled wajib beralasan terlihat.
    alasanTidakBisa: bisaPakaiSaya ? null : (tidakValid
      ? 'Perubahan ini ditolak server karena isinya tidak sah, jadi tidak bisa dikirim ulang.'
      : 'Perubahan ini tidak bisa dikirim ulang di atas versi server.'),
  }
}

// Op baru untuk "pakai versi saya": id op baru (idempotensi lama tidak
// menghalangi) + baseVersion versi server terbaru.
export function opPakaiVersiSaya(op, versiServer) {
  if (versiServer === null || versiServer === undefined || !Number.isFinite(Number(versiServer))) {
    throw new Error('Versi server tidak diketahui.')
  }
  const baru = { ...op, opId: undefined, hasil: undefined, konflikPada: undefined, percobaan: 0 }
  delete baru.opId; delete baru.hasil; delete baru.konflikPada
  if (op.tipe === 'transaksi' || op.tipe === 'umum') baru.baseVersion = Number(versiServer)
  else baru.data = { ...op.data, baseVersion: Number(versiServer) }
  return baru
}
