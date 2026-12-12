// Ringkasan konflik sinkronisasi untuk halaman penanganan: detail tapi
// ringkas — apa yang bentrok, isi versi lokal, kapan dibuat/terdeteksi.
// Murni (tanpa DOM) supaya bisa dites; nominal diformat pemanggil.
// Peta di bawah berisi KUNCI kamus, diterjemahkan t() saat dipanggil supaya
// ikut bahasa aktif (bukan bahasa saat modul dimuat).
import { t } from './i18n.js'

const LABEL_TABEL = {
  akun: 'konflik_rekening', kategori: 'kategori', utang: 'utang',
  transaksi: 'konflik_transaksi', budget: 'konflik_anggaran',
  pembayaran_utang: 'konflik_pembayaran_utang', investasi_aset: 'investasi_judul',
}
const LABEL_TIPE = {
  transaksi: 'konflik_transaksi', bayar_utang: 'konflik_pembayaran_utang',
  pindah_saldo: 'pindah_saldo', koreksi_saldo: 'konflik_koreksi_saldo',
  hapus_pindah_saldo: 'konflik_hapus_pindah_saldo',
  hapus_pembayaran_utang: 'konflik_hapus_pembayaran_utang',
  investasi_beli: 'investasi_beli_label_judul', investasi_jual: 'investasi_jual_label_judul',
  investasi_tukar: 'investasi_tukar_label_judul', investasi_harga: 'investasi_perbarui_harga',
  investasi_koreksi: 'investasi_koreksi_label_judul',
  investasi_aset_koreksi: 'investasi_aset_koreksi_label_judul',
}
const LABEL_AKSI = { insert: 'konflik_aksi_tambah', update: 'konflik_aksi_ubah', delete: 'konflik_aksi_hapus' }

// Penjelasan alasan server apa adanya: guard hapus khusus/bayar menolak
// dengan alasan deterministik, mengulang op yang sama tanpa perubahan
// server pasti bentrok lagi — user wajib tahu sebab persisnya.
const PENJELASAN_ALASAN = {
  pembayaran_sudah_terhapus: 'konflik_alasan_pembayaran_sudah_terhapus',
  utang_sudah_terhapus: 'konflik_alasan_utang_sudah_terhapus',
  utang_tidak_aktif: 'konflik_alasan_utang_tidak_aktif',
  akun_tidak_aktif: 'konflik_alasan_akun_tidak_aktif',
  kategori_tidak_aktif: 'konflik_alasan_kategori_tidak_aktif',
  tautan_tidak_cocok: 'konflik_alasan_tautan_tidak_cocok',
  kredit_melebihi_sisa: 'konflik_alasan_kredit_melebihi_sisa',
  id_sudah_dipakai: 'konflik_alasan_id_sudah_dipakai',
  saldo_tidak_mencukupi: 'konflik_alasan_saldo_tidak_mencukupi',
  nominal_tidak_valid: 'konflik_alasan_nominal_tidak_valid',
  payload_ditolak_server: 'konflik_alasan_payload_ditolak_server',
  transaksi_sudah_terhapus: 'konflik_alasan_transaksi_sudah_terhapus',
  kategori_masih_dipakai: 'konflik_alasan_kategori_masih_dipakai',
  total_di_bawah_terbayar: 'konflik_alasan_total_di_bawah_terbayar',
  transaksi_tertaut_utang: 'konflik_alasan_transaksi_tertaut_utang',
  total_tidak_valid: 'konflik_alasan_total_tidak_valid',
  pindah_tidak_valid: 'konflik_alasan_pindah_tidak_valid',
  saldo_tidak_valid: 'konflik_alasan_saldo_tidak_valid',
  payload_tidak_valid: 'konflik_alasan_payload_tidak_valid',
  op_tidak_diizinkan: 'konflik_alasan_op_tidak_diizinkan',
  tipe_tidak_didukung_batch: 'konflik_alasan_tipe_tidak_didukung_batch',
  exception_batch: 'konflik_alasan_exception_batch',
  jual_melebihi_milik: 'konflik_alasan_jual_melebihi_milik',
  fee_melebihi_hasil: 'konflik_alasan_fee_melebihi_hasil',
  aset_tidak_aktif: 'konflik_alasan_aset_tidak_aktif',
  investasi_tidak_valid: 'konflik_alasan_investasi_tidak_valid',
  transaksi_tertaut_investasi: 'konflik_alasan_transaksi_tertaut_investasi',
  koreksi_merusak_riwayat: 'konflik_alasan_koreksi_merusak_riwayat',
  aset_masih_punya_transaksi: 'konflik_alasan_aset_masih_punya_transaksi',
  rekening_tidak_aktif: 'konflik_alasan_akun_tidak_aktif',
  investasi_sudah_terhapus: 'konflik_alasan_investasi_sudah_terhapus',
}
export function pesanAlasanKonflik(hasil) {
  if (hasil?.alasan && PENJELASAN_ALASAN[hasil.alasan]) return t(PENJELASAN_ALASAN[hasil.alasan])
  if (hasil?.status === 'tidak_ditemukan') return t('konflik_alasan_tidak_ditemukan')
  return null
}

// Beli aset BARU yang ditolak hanya karena saldo server kurang: tidak ada
// versi server yang ditimpa, jadi op yang sama aman diantre ulang apa
// adanya (opId baru) sesudah saldo cukup — id barisnya belum ada di server.
export function bisaCobaLagiSaldo(op) {
  return op?.tipe === 'investasi_beli' && !op?.data?.baseVersion
    && op?.hasil?.status === 'tidak_valid'
    && op?.hasil?.alasan === 'saldo_tidak_mencukupi'
}

// Baris lokal ciptaan op yang belum tentu ada di server. Bila konflik
// dibuang (pakai versi server), baris ini wajib dihapus lokal — pull
// tidak pernah menghapus baris yang tidak dikenal server, jadi tanpa ini
// tersisa "ghost" lokal yang chip-nya mengaku tersinkron. Aset lama
// (baseVersion terisi) TIDAK termasuk: baris server-nya dipulihkan pull.
export function barisCiptaanOpKonflik(op) {
  const d = op?.data || {}
  const baris = []
  const tambah = (tabel, id) => { if (id) baris.push({ tabel, id }) }
  if (['investasi_beli', 'investasi_jual', 'investasi_tukar'].includes(op?.tipe)) {
    tambah('investasi_transaksi', d.investasiId)
    for (const kunci of ['txPokokId', 'txPokokTujuanId', 'txFeeId', 'txHasilId']) {
      tambah('transaksi', d[kunci])
    }
    if (!d.baseVersion) tambah('investasi_aset', d.asetId)
    if (op.tipe === 'investasi_tukar' && !d.baseVersionTujuan) {
      tambah('investasi_aset', d.asetTujuanId)
    }
  } else if (op?.tipe === 'investasi_koreksi') {
    // Baris tunai yang baru muncul karena koreksi hanya ada lokal bila
    // server menolak; baris lama dipulihkan pull.
    for (const id of Object.values(d.txBaruIds || {})) tambah('transaksi', id)
  } else if ((op?.tipe === 'umum' || op?.tipe === 'transaksi') && op?.aksi === 'insert') {
    tambah(op.tipe === 'umum' ? op.tabel : 'transaksi', op.id)
  }
  return baris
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
  if (op?.tipe === 'investasi_aset_koreksi') {
    return d.baseVersion ? { tabel: 'investasi_aset', id: d.asetId } : null
  }
  if (op?.tipe === 'investasi_koreksi') {
    if (!d.baseVersion) return null
    const target = { tabel: 'investasi_aset', id: d.asetId }
    if (d.asetTujuanId) target.tujuan = { tabel: 'investasi_aset', id: d.asetTujuanId }
    return target
  }
  if (['investasi_beli', 'investasi_jual', 'investasi_tukar', 'investasi_harga'].includes(op?.tipe)) {
    // Aset baru (baseVersion kosong) tidak bisa dikirim ulang di atas
    // versi server; beli lagi/jual/tukar/harga bisa.
    if (!d.baseVersion) return null
    const target = { tabel: 'investasi_aset', id: d.asetId }
    // Tukar menyentuh DUA aset: versi tujuan yang basi sama-sama membuat
    // kirim ulang bentrok lagi, jadi ikut dibaca segar.
    if (op.tipe === 'investasi_tukar' && d.asetTujuanId) {
      target.tujuan = { tabel: 'investasi_aset', id: d.asetTujuanId }
    }
    return target
  }
  return null // pindah_saldo: id sudah ada di server, kirim ulang pasti bentrok lagi
}

export function ringkasKonflik(op) {
  const d = op?.data || {}
  const judul = op?.tipe === 'umum'
    ? `${t(LABEL_TABEL[op.tabel] || 'konflik_data')} (${t(LABEL_AKSI[op.aksi] || 'konflik_aksi_ubah')})`
    : t(LABEL_TIPE[op?.tipe] || 'konflik_perubahan_data')
  const tidakValid = op?.hasil?.status === 'tidak_valid'
  const rincian = []
  const tambah = (label, nilai) => {
    if (nilai !== null && nilai !== undefined && nilai !== '') rincian.push({ label, nilai: String(nilai) })
  }
  tambah(t('nama'), d.nama || d.nama_pihak || d.namaAset)
  tambah(t('catatan'), d.catatan)
  if (op?.tipe === 'investasi_koreksi') {
    if (d.aksi) tambah(t('konflik_aksi_label'), t(d.aksi === 'hapus' ? 'konflik_aksi_hapus' : 'konflik_aksi_ubah'))
  } else if (Number.isFinite(Number(d.jumlah)) && d.jumlah !== undefined) tambah(t('nominal'), `Rp${Number(d.jumlah).toLocaleString('id-ID')}`)
  if (Number.isFinite(Number(d.total)) && d.total !== undefined) tambah(t('total'), `Rp${Number(d.total).toLocaleString('id-ID')}`)
  if (Number.isFinite(Number(d.saldoBaru))) tambah(t('konflik_saldo_baru'), `Rp${Number(d.saldoBaru).toLocaleString('id-ID')}`)
  if (Number.isFinite(Number(d.batas))) tambah(t('konflik_batas'), `Rp${Number(d.batas).toLocaleString('id-ID')}`)
  tambah(t('tanggal'), d.tanggal)
  const bisaPakaiSaya = bisaCobaLagiSaldo(op)
    || (!tidakValid && Boolean(targetVersiKonflik(op)?.id))
  return {
    judul,
    tidakValid,
    penjelasan: pesanAlasanKonflik(op?.hasil) || (tidakValid
      ? t('konflik_penjelasan_tidak_valid')
      : t('konflik_penjelasan_umum')),
    rincian: rincian.slice(0, 4),
    dibuat: op?.dibuat || null,
    terdeteksi: op?.konflikPada || null,
    versiServer: op?.hasil?.version_server ?? null,
    bisaPakaiSaya,
    // Tombol "Pakai Versi Saya" yang disabled wajib beralasan terlihat.
    alasanTidakBisa: bisaPakaiSaya ? null : (tidakValid
      ? t('konflik_tidak_bisa_tidak_valid')
      : t('konflik_tidak_bisa_kirim_ulang')),
  }
}

// Op baru untuk "pakai versi saya": id op baru (idempotensi lama tidak
// menghalangi) + baseVersion versi server terbaru. Tukar juga menulis
// baseVersionTujuan segar (null bila aset tujuan memang belum ada di
// server). Beli-baru ditolak saldo: antre ulang tanpa target versi.
export function opPakaiVersiSaya(op, versiServer, versiTujuan) {
  const cobaLagiSaldo = bisaCobaLagiSaldo(op)
    && (versiServer === null || versiServer === undefined)
  if (!cobaLagiSaldo
    && (versiServer === null || versiServer === undefined || !Number.isFinite(Number(versiServer)))) {
    throw new Error(t('konflik_versi_server_tidak_diketahui'))
  }
  const baru = { ...op, opId: undefined, hasil: undefined, konflikPada: undefined, percobaan: 0 }
  delete baru.opId; delete baru.hasil; delete baru.konflikPada
  if (op.tipe === 'transaksi' || op.tipe === 'umum') baru.baseVersion = Number(versiServer)
  else {
    baru.data = { ...op.data, baseVersion: cobaLagiSaldo ? null : Number(versiServer) }
    if ((op.tipe === 'investasi_tukar' || op.tipe === 'investasi_koreksi') && versiTujuan !== undefined) {
      baru.data.baseVersionTujuan = versiTujuan === null ? null : Number(versiTujuan)
    }
  }
  return baru
}
