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
  return {
    judul,
    tidakValid,
    penjelasan: tidakValid
      ? 'Server menolak perubahan ini karena isinya tidak sah. Versi server tetap dipakai bila kamu memilihnya.'
      : 'Data yang sama berubah di perangkat lain sesudah perubahan ini dibuat, jadi server menolak menimpanya.',
    rincian: rincian.slice(0, 4),
    dibuat: op?.dibuat || null,
    terdeteksi: op?.konflikPada || null,
    versiServer: op?.hasil?.version_server ?? null,
    bisaPakaiSaya: !tidakValid && Boolean(targetVersiKonflik(op)?.id),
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
