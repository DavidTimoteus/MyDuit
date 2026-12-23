// Lapisan data Supabase lokal di belakang flag. Belum menggantikan db.js
// Firestore selama branch diaudit; modul ini memetakan bentuk UI <-> baris
// Postgres dan membangun op outbox yang idempoten + berversi.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export function wajibUuid(id, nama = 'id') {
  if (!UUID.test(String(id || ''))) throw new Error(`${nama} harus UUID`)
  return id
}
export const barisKeAkun = (r) => ({ id: r.id, nama: r.nama, tipe: r.tipe, saldo: r.saldo_cache, version: r.version })
export const barisKeKategori = (r) => ({ id: r.id, nama: r.nama, jenis: r.jenis, version: r.version })
// Nomor referensi struk anti-duplikat: trim + maks 40, kosong jadi null
// (sama dengan batas field Firestore di db.js dan check kolom Postgres).
export function normalisasiRefStruk(ref) {
  const r = String(ref || '').trim().slice(0, 40)
  return r || null
}
export const barisKeTransaksi = (r) => ({
  // Postgres 'pindah', UI/backup 'pindah saldo' — normalisasi di satu pintu
  // ini, kalau tidak semua tampilan menganggapnya pengeluaran tanpa kategori.
  id: r.id, jenis: r.jenis === 'pindah' ? 'pindah saldo' : r.jenis, jumlah: r.jumlah, akunId: r.akun_id, dariId: r.dari_id,
  keId: r.ke_id, kategoriId: r.jenis === 'pindah' ? null : r.kategori_id, utangId: r.utang_id,
  pembayaranUtangId: r.pembayaran_utang_id,
  investasiTransaksiId: r.investasi_transaksi_id || null,
  investasiTipe: r.investasi_tipe || null, investasiPeran: r.investasi_peran || null,
  tanggal: r.tanggal, jam: String(r.jam || '00:00').slice(0, 5),
  catatan: r.catatan || '', refStruk: r.ref_struk || null, version: r.version,
  createdAt: r.created_at || null,
})
export const barisKeUtang = (r) => ({
  id: r.id, namaPihak: r.nama_pihak, deskripsi: r.deskripsi || '', arah: r.arah,
  tipe: r.tipe, total: r.total, sisa: r.sisa_cache,
  cicilanPerBulan: r.cicilan_per_bulan, tglJatuhTempo: r.tgl_jatuh_tempo, tglDiberikan: r.tgl_diberikan || null,
  status: r.status, rincian: Array.isArray(r.rincian) ? r.rincian : [], version: r.version,
})
export const barisKePembayaran = (r) => ({
  id: r.id, utangId: r.utang_id, transaksiId: r.transaksi_id, akunId: r.akun_id,
  jumlah: r.jumlah, kredit: r.kredit, potongan: r.potongan || 0,
  tanggal: r.tanggal, jam: String(r.jam || '00:00').slice(0, 5), version: r.version,
})
// RPC terapkan_op hanya menerima insert/update/delete; UI memakai istilah
// simpan/hapus. Normalisasi di sini agar op tidak ditolak tidak_valid.
export function normalisasiAksi(aksi, baseVersion) {
  if (['delete', 'hapus'].includes(aksi)) return 'delete'
  if (['insert', 'tambah'].includes(aksi)) return 'insert'
  if (['update', 'edit'].includes(aksi)) return 'update'
  return baseVersion ? 'update' : 'insert'
}
export const barisKeMutasiLog = (r) => ({
  id: r.id, akunId: r.akun_id, transaksiId: r.transaksi_id || null,
  aksi: r.aksi, delta: r.delta, timestamp: r.created_at, createdAt: r.created_at,
  version: r.version,
})
export const barisKeInvestasiAset = (r) => ({
  id: r.id, nama: r.nama, jenis: r.jenis, satuan: r.satuan,
  jumlah: Number(r.jumlah) || 0, modalTotal: Number(r.modal_total) || 0,
  hargaSekarang: Number(r.harga_sekarang) || 0, version: r.version,
})
export const barisKeInvestasiTransaksi = (r) => ({
  id: r.id, asetId: r.aset_id, asetTujuanId: r.aset_tujuan_id || null,
  akunId: r.akun_id, tipe: r.tipe, jumlahSatuan: Number(r.jumlah_satuan) || 0,
  hargaPerSatuan: Number(r.harga_per_satuan) || 0,
  nilaiTransaksi: Number(r.nilai_transaksi) || 0,
  jumlahTujuan: r.jumlah_tujuan == null ? null : Number(r.jumlah_tujuan),
  hargaTujuan: r.harga_tujuan == null ? null : Number(r.harga_tujuan),
  nilaiTujuan: r.nilai_tujuan == null ? null : Number(r.nilai_tujuan),
  fee: Number(r.fee) || 0,
  modalTerlepas: r.modal_terlepas == null ? null : Number(r.modal_terlepas),
  untungRugiTerealisasi: r.untung_rugi == null ? null : Number(r.untung_rugi),
  tanggal: r.tanggal, jam: String(r.jam || '00:00').slice(0, 5),
  transaksiPokokId: r.transaksi_pokok_id || null,
  transaksiPokokTujuanId: r.transaksi_pokok_tujuan_id || null,
  transaksiFeeId: r.transaksi_fee_id || null,
  transaksiHasilId: r.transaksi_hasil_id || null,
  version: r.version, createdAt: r.created_at || null,
})
export const barisKeBudget = (r) => {
  const [tahun, bulan] = String(r.bulan).split('-').map(Number)
  return { id: r.id, kategoriId: r.kategori_id, limitNominal: r.batas, bulan: bulan - 1, tahun, version: r.version }
}
function opUmum(tabel, aksi, id, baseVersion, data = {}) {
  return { tipe: 'umum', tabel, aksi: normalisasiAksi(aksi, baseVersion), id: wajibUuid(id), baseVersion: baseVersion ?? null, data }
}
export const opAkun = (aksi, a) => opUmum('akun', aksi, a.id, a.version, { nama: a.nama, tipe: a.tipe })
export const opKategori = (aksi, k) => opUmum('kategori', aksi, k.id, k.version, { nama: k.nama, jenis: k.jenis })
export const opUtang = (aksi, u) => opUmum('utang', aksi, u.id, u.version, {
  nama_pihak: u.namaPihak, arah: u.arah, tipe: u.tipe, total: Math.round(u.total),
  cicilan_per_bulan: u.cicilanPerBulan ?? null, tgl_jatuh_tempo: u.tglJatuhTempo ?? null,
  tgl_diberikan: u.tglDiberikan ?? null, deskripsi: u.deskripsi || '', rincian: u.rincian || [],
  status: u.status || 'Belum Lunas',
})
export const opBudget = (aksi, b) => opUmum('budget', aksi, b.id, b.version, {
  kategori_id: wajibUuid(b.kategoriId, 'kategoriId'),
  bulan: `${b.tahun}-${String(Number(b.bulan) + 1).padStart(2, '0')}`,
  batas: Math.max(0, Math.round(b.limitNominal || 0)),
})
export function opTransaksi(aksi, t) {
  return {
    tipe: 'transaksi', aksi: normalisasiAksi(aksi, t.version), id: wajibUuid(t.id), baseVersion: t.version ?? null,
    data: {
      jenis: t.jenis === 'pindah saldo' ? 'pindah' : t.jenis, jumlah: Math.round(t.jumlah), akun_id: t.akunId || null,
      dari_id: t.dariId || null, ke_id: t.keId || null, kategori_id: t.jenis === 'pindah saldo' ? null : t.kategoriId || null,
      utang_id: t.utangId || null, tanggal: t.tanggal, jam: t.jam || '00:00',
      catatan: t.catatan || '', ref_struk: normalisasiRefStruk(t.refStruk),
      deleted: normalisasiAksi(aksi, t.version) === 'delete',
    },
  }
}
