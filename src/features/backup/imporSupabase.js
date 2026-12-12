// Pemetaan backup Firestore ternormalisasi -> baris Postgres Supabase.
// ID deterministik UUIDv5: impor ulang tidak dobel. Verifikasi per utang
// dan per akun; selisih apa pun menghentikan cutover (audit F-08/F-09).
import { idImpor } from './uuidv5.js'
import { t as tr } from '../../lib/i18n.js'

// Delta saldo per akun dari transaksi aktif hasil pemetaan (F-02):
// pemasukan +, pengeluaran -, pindah -asal/+tujuan.
export function deltaPerAkun(transaksi) {
  const delta = new Map()
  const tambah = (id, nilai) => { if (id) delta.set(id, (delta.get(id) || 0) + nilai) }
  for (const t of transaksi || []) {
    if (t.deleted_at) continue
    if (t.jenis === 'pindah') { tambah(t.dari_id, -t.jumlah); tambah(t.ke_id, t.jumlah) }
    else tambah(t.akun_id, t.jenis === 'pemasukan' ? t.jumlah : -t.jumlah)
  }
  return delta
}

export async function petakanBackup(data, userId) {
  const peta = async (tipe, daftar) => {
    const m = new Map()
    for (const d of daftar || []) m.set(d.id, await idImpor(userId, tipe, d.id))
    return m
  }
  const idAkun = await peta('akun', data.akun)
  const idKategori = await peta('kategori', data.kategori)
  const idUtang = await peta('utang', data.utang)
  const idTx = await peta('transaksi', data.transaksi)
  const idBayar = await peta('pembayaranUtang', data.pembayaranUtang)
  const idBudget = await peta('budget', data.budget)
  const idAsetInv = await peta('investasiAset', data.investasiAset)
  const idInvTx = await peta('investasiTransaksi', data.investasiTransaksi)
  const hapus = (d) => (d.deleted ? '1970-01-01T00:00:00.000Z' : null)
  const transaksi = (data.transaksi || []).filter((d) => Math.round(d.jumlah || 0) > 0).map((d) => ({
    id: idTx.get(d.id), user_id: userId,
    // Format backup/Firestore memakai 'pindah saldo'; Postgres 'pindah'.
    // Tanpa pemetaan ini pindah saldo terimpor sebagai pengeluaran.
    jenis: d.jenis === 'pemasukan' ? 'pemasukan' : ['pindah', 'pindah saldo'].includes(d.jenis) ? 'pindah' : 'pengeluaran',
    jumlah: Math.round(d.jumlah),
    akun_id: ['pindah', 'pindah saldo'].includes(d.jenis) ? null : (d.akunId && idAkun.get(d.akunId)) || [...idAkun.values()][0] || null,
    dari_id: d.dariId ? idAkun.get(d.dariId) || null : null,
    ke_id: d.keId ? idAkun.get(d.keId) || null : null,
    kategori_id: ['pindah', 'pindah saldo'].includes(d.jenis) ? null : d.kategoriId ? idKategori.get(d.kategoriId) || null : null,
    utang_id: d.utangId ? idUtang.get(d.utangId) || null : null,
    pembayaran_utang_id: d.pembayaranUtangId ? idBayar.get(d.pembayaranUtangId) || null : null,
    investasi_transaksi_id: d.investasiTransaksiId ? idInvTx.get(d.investasiTransaksiId) || null : null,
    investasi_tipe: d.investasiTipe || null, investasi_peran: d.investasiPeran || null,
    tanggal: d.tanggal, jam: d.jam || '00:00', catatan: d.catatan || '',
    ref_struk: String(d.refStruk || '').trim().slice(0, 40) || null,
    deleted_at: hapus(d),
  }))
  // F-02: backup tidak punya kolom saldo awal eksplisit, jadi saldo_awal
  // diturunkan = saldo backup - delta transaksi aktif. Yang dikirim hanya
  // saldo_awal itu; saldo_cache final dibangun ulang server (rebuild),
  // bukan disalin dari backup. Selisih historis yang tidak terjelaskan
  // transaksi tetap terbawa sebagai saldo_awal, bukan hilang diam-diam.
  const delta = deltaPerAkun(transaksi)
  return {
    akun: (data.akun || []).map((d) => {
      const id = idAkun.get(d.id)
      const saldoAwal = Math.round(d.saldo || 0) - (delta.get(id) || 0)
      return {
        id, user_id: userId, nama: d.nama || 'Rekening',
        tipe: d.tipe || 'Lainnya', saldo_awal: saldoAwal, saldo_cache: saldoAwal,
        deleted_at: hapus(d),
      }
    }),
    kategori: (data.kategori || []).map((d) => ({
      id: idKategori.get(d.id), user_id: userId, nama: d.nama || 'Lainnya',
      jenis: d.jenis === 'pemasukan' ? 'pemasukan' : 'pengeluaran', deleted_at: hapus(d),
    })),
    utang: (data.utang || []).map((d) => ({
      id: idUtang.get(d.id), user_id: userId, nama_pihak: d.namaPihak || 'Pihak',
      arah: d.arah === 'piutang' ? 'piutang' : 'utang',
      tipe: d.tipe === 'Cicilan' ? 'Cicilan' : 'Utang',
      total: Math.max(1, Math.round(d.total || 0)),
      sisa_cache: Math.min(Math.max(0, Math.round(d.sisa || 0)), Math.max(1, Math.round(d.total || 0))),
      cicilan_per_bulan: d.cicilanPerBulan ? Math.round(d.cicilanPerBulan) : null,
      tgl_jatuh_tempo: d.tglJatuhTempo || null, tgl_diberikan: d.arah === 'piutang' ? (d.tglDiberikan || null) : null,
      status: d.status || 'Belum Lunas',
      deleted_at: hapus(d),
    })),
    transaksi,
    pembayaran_utang: (data.pembayaranUtang || []).map((d) => {
      const jumlah = Math.round(d.jumlah || 0)
      const kredit = Math.max(jumlah, Math.round(d.kredit ?? d.jumlah ?? 0))
      return {
        id: idBayar.get(d.id), user_id: userId,
        utang_id: idUtang.get(d.utangId), transaksi_id: d.transaksiId ? idTx.get(d.transaksiId) || null : null,
        akun_id: (d.akunId && idAkun.get(d.akunId)) || [...idAkun.values()][0] || null,
        jumlah, kredit, potongan: kredit - jumlah, tanggal: d.tanggal, jam: d.jam || '00:00', deleted_at: hapus(d),
      }
    }),
    investasi_aset: (data.investasiAset || []).map((d) => ({
      id: idAsetInv.get(d.id), user_id: userId, nama: d.nama || 'Investasi',
      jenis: d.jenis || 'lainnya', satuan: d.satuan || 'unit',
      jumlah: Number(d.jumlah) || 0, modal_total: Math.round(d.modalTotal || 0),
      harga_sekarang: Math.round(d.hargaSekarang || 0), deleted_at: hapus(d),
    })),
    investasi_transaksi: (data.investasiTransaksi || []).map((d) => ({
      id: idInvTx.get(d.id), user_id: userId,
      aset_id: idAsetInv.get(d.asetId) || null,
      aset_tujuan_id: d.asetTujuanId ? idAsetInv.get(d.asetTujuanId) || null : null,
      akun_id: (d.akunId && idAkun.get(d.akunId)) || null,
      tipe: d.tipe, jumlah_satuan: Number(d.jumlahSatuan) || 0,
      harga_per_satuan: Math.round(d.hargaPerSatuan || 0),
      nilai_transaksi: Math.round(d.nilaiTransaksi || 0),
      jumlah_tujuan: d.jumlahTujuan == null ? null : Number(d.jumlahTujuan),
      harga_tujuan: d.hargaTujuan == null ? null : Math.round(d.hargaTujuan),
      nilai_tujuan: d.nilaiTujuan == null ? null : Math.round(d.nilaiTujuan),
      fee: Math.round(d.fee || 0),
      modal_terlepas: d.modalTerlepas == null ? null : Math.round(d.modalTerlepas),
      untung_rugi: d.untungRugiTerealisasi == null ? null : Math.round(d.untungRugiTerealisasi),
      tanggal: d.tanggal, jam: d.jam || '00:00',
      transaksi_pokok_id: d.transaksiPokokId ? idTx.get(d.transaksiPokokId) || null : null,
      transaksi_pokok_tujuan_id: d.transaksiPokokTujuanId ? idTx.get(d.transaksiPokokTujuanId) || null : null,
      transaksi_fee_id: d.transaksiFeeId ? idTx.get(d.transaksiFeeId) || null : null,
      transaksi_hasil_id: d.transaksiHasilId ? idTx.get(d.transaksiHasilId) || null : null,
      deleted_at: hapus(d),
    })),
    // Firestore: bulan 0-11. Postgres: teks YYYY-MM dengan bulan 01-12.
    // Baris tanpa kategori/bulan valid dibuang dan dilaporkan verifikasiImpor,
    // bukan dikirim untuk ditolak constraint di tengah impor.
    budget: (data.budget || []).flatMap((d) => {
      const bulan = Number(d.bulan)
      const tahun = Number(d.tahun)
      const kategoriId = idKategori.get(d.kategoriId)
      if (!kategoriId || !Number.isInteger(bulan) || bulan < 0 || bulan > 11 ||
          !Number.isInteger(tahun) || tahun < 2000 || tahun > 2100) return []
      return [{
        id: idBudget.get(d.id), user_id: userId,
        kategori_id: kategoriId,
        bulan: `${tahun}-${String(bulan + 1).padStart(2, '0')}`,
        batas: Math.max(0, Math.round(d.limitNominal || d.batas || 0)), deleted_at: hapus(d),
      }]
    }),
  }
}

// Pilihan eksplisit user sebelum impor (preview BackupModal), diterapkan
// ke salinan data — backup asli tidak diubah dan tidak ada tebakan akun:
// - akunTujuanId: mengisi akunId kosong transaksi aktif non-pindah dan
//   pembayaran aktif, hanya bila akun itu ada dan aktif di backup.
// - akunPasangan 'transaksi'|'pembayaran': pasangan pembayaran-transaksi
//   yang akunnya beda disamakan mengikuti sisi pilihan user.
// Tanpa pilihan, verifikasiImpor tetap memblokir seperti sebelumnya.
export function terapkanPilihanImpor(data, { akunTujuanId, akunPasangan } = {}) {
  const hasil = structuredClone(data)
  const akunAktif = new Set((hasil.akun || []).filter((a) => !a.deleted).map((a) => a.id))
  if (akunTujuanId && akunAktif.has(akunTujuanId)) {
    for (const t of hasil.transaksi || []) {
      if (!t.deleted && !t.akunId && !['pindah', 'pindah saldo'].includes(t.jenis)) t.akunId = akunTujuanId
    }
    for (const b of hasil.pembayaranUtang || []) {
      if (!b.deleted && !b.akunId) b.akunId = akunTujuanId
    }
  }
  if (akunPasangan === 'transaksi' || akunPasangan === 'pembayaran') {
    for (const b of hasil.pembayaranUtang || []) {
      const tx = (hasil.transaksi || []).find((t) => t.id === b.transaksiId)
      if (!tx || !tx.akunId || !b.akunId || tx.akunId === b.akunId) continue
      if (akunPasangan === 'transaksi') b.akunId = tx.akunId
      else tx.akunId = b.akunId
    }
  }
  return hasil
}

export function laporanImpor(data) {
  const aktif = (daftar) => (daftar || []).filter((d) => !d.deleted)
  const idAda = (daftar) => new Set((daftar || []).map((d) => d.id))
  const akunAda = idAda(data.akun)
  const utangAda = idAda(data.utang)
  const transaksiAda = idAda(data.transaksi)
  const pindah = (t) => ['pindah', 'pindah saldo'].includes(t.jenis)
  return {
    transaksiNominalNol: aktif(data.transaksi).filter((t) => Math.round(t.jumlah || 0) <= 0).length,
    transaksiTanpaAkun: aktif(data.transaksi).filter((t) => !t.akunId && !pindah(t)).length,
    pindahTidakLengkap: aktif(data.transaksi).filter((t) => pindah(t) && (!t.dariId || !t.keId || t.dariId === t.keId)).length,
    // F-10 staging: referensi menggantung tidak boleh lolos diam-diam.
    // petakanBackup menaruh transaksi/pembayaran berakun tak dikenal ke
    // akun pertama dan pembayaran berutang tak dikenal jadi utang_id
    // kosong (kolom not null) yang gagal di tengah impor parsial.
    transaksiAkunMenggantung: aktif(data.transaksi).filter((t) =>
      pindah(t)
        ? (t.dariId && !akunAda.has(t.dariId)) || (t.keId && !akunAda.has(t.keId))
        : t.akunId && !akunAda.has(t.akunId)).length,
    // Semua pembayaran (termasuk terhapus) ikut diimpor, jadi utang yang
    // hilang memblokir berapa pun statusnya.
    pembayaranTanpaUtang: (data.pembayaranUtang || []).filter((b) => !b.utangId || !utangAda.has(b.utangId)).length,
    pembayaranTanpaTransaksi: aktif(data.pembayaranUtang).filter((b) => !b.transaksiId || !transaksiAda.has(b.transaksiId)).length,
    pembayaranAkunMenggantung: aktif(data.pembayaranUtang).filter((b) => !b.akunId || !akunAda.has(b.akunId)).length,
    pembayaranNominalTidakValid: aktif(data.pembayaranUtang).filter((b) =>
      Math.round(b.jumlah || 0) <= 0 || Math.round(b.kredit ?? b.jumlah ?? 0) < Math.round(b.jumlah || 0)).length,
    // F-06/F-10 staging: pasangan pembayaran-transaksi wajib konsisten
    // (utang/akun sama bila keduanya ada, status hapus sama, tautan balik
    // cocok). Pasangan tak cocok yang lolos tautkan membuat hapus
    // pembayaran selamanya konflik di server (guard 0028/0029).
    investasiMenggantung: aktif(data.investasiTransaksi).filter((t) =>
      !t.asetId || !idAda(data.investasiAset).has(t.asetId)
      || (t.asetTujuanId && !idAda(data.investasiAset).has(t.asetTujuanId))
      || !t.akunId || !akunAda.has(t.akunId)).length,
    pembayaranPasanganTidakCocok: (data.pembayaranUtang || []).filter((b) => {
      const tx = (data.transaksi || []).find((t) => t.id === b.transaksiId)
      if (!tx) return false
      return Boolean(tx.deleted) !== Boolean(b.deleted)
        || (tx.utangId && b.utangId && tx.utangId !== b.utangId)
        || (tx.akunId && b.akunId && tx.akunId !== b.akunId)
        || (tx.pembayaranUtangId && tx.pembayaranUtangId !== b.id)
    }).length,
  }
}

export function verifikasiImpor(data, baris) {
  const masalah = []
  const aktif = (daftar) => (daftar || []).filter((d) => !d.deleted)
  if (aktif(baris.akun).length !== aktif(data.akun).length) masalah.push(tr('impor_masalah_jumlah_rekening'))
  for (const u of aktif(data.utang)) {
    const kredit = aktif(data.pembayaranUtang).filter((b) => b.utangId === u.id)
      .reduce((s, b) => s + Math.round(b.kredit ?? b.jumlah ?? 0), 0)
    const sisaHitung = Math.max(0, Math.round(u.total || 0) - kredit)
    if (sisaHitung !== Math.round(u.sisa || 0)) {
      masalah.push(tr('impor_masalah_sisa_utang', { nama: u.namaPihak, tercatat: u.sisa, hitung: sisaHitung }))
    }
  }
  const totalTxData = aktif(data.transaksi).reduce((s, t) => s + Math.round(t.jumlah || 0), 0)
  const totalTxBaris = baris.transaksi.filter((t) => !t.deleted_at).reduce((s, t) => s + t.jumlah, 0)
  if (totalTxBaris !== totalTxData) masalah.push(tr('impor_masalah_total_transaksi'))
  const laporan = laporanImpor(data)
  if (laporan.transaksiTanpaAkun) {
    masalah.push(tr('impor_masalah_tanpa_rekening', { n: laporan.transaksiTanpaAkun }))
  }
  if (laporan.pindahTidakLengkap) {
    masalah.push(tr('impor_masalah_pindah_tidak_lengkap', { n: laporan.pindahTidakLengkap }))
  }
  if (laporan.transaksiNominalNol) {
    masalah.push(tr('impor_masalah_nominal_nol', { n: laporan.transaksiNominalNol }))
  }
  if (laporan.transaksiAkunMenggantung) {
    masalah.push(tr('impor_masalah_akun_menggantung', { n: laporan.transaksiAkunMenggantung }))
  }
  if (laporan.pembayaranTanpaUtang) {
    masalah.push(tr('impor_masalah_bayar_tanpa_utang', { n: laporan.pembayaranTanpaUtang }))
  }
  if (laporan.pembayaranTanpaTransaksi) {
    masalah.push(tr('impor_masalah_bayar_tanpa_transaksi', { n: laporan.pembayaranTanpaTransaksi }))
  }
  if (laporan.pembayaranAkunMenggantung) {
    masalah.push(tr('impor_masalah_bayar_akun_menggantung', { n: laporan.pembayaranAkunMenggantung }))
  }
  if (laporan.pembayaranNominalTidakValid) {
    masalah.push(tr('impor_masalah_bayar_nominal', { n: laporan.pembayaranNominalTidakValid }))
  }
  if (laporan.pembayaranPasanganTidakCocok) {
    masalah.push(tr('impor_masalah_bayar_pasangan', { n: laporan.pembayaranPasanganTidakCocok }))
  }
  if (laporan.investasiMenggantung) {
    masalah.push(tr('impor_masalah_investasi', { n: laporan.investasiMenggantung }))
  }
  if (aktif(baris.investasi_aset).length !== aktif(data.investasiAset).length
      || aktif(baris.investasi_transaksi).length !== aktif(data.investasiTransaksi).length) {
    masalah.push(tr('impor_masalah_investasi', { n: Math.abs(aktif(data.investasiTransaksi).length - aktif(baris.investasi_transaksi).length) }))
  }
  if (aktif(baris.budget).length !== aktif(data.budget).length) {
    masalah.push(tr('impor_masalah_budget'))
  }
  return masalah
}

// Urutan impor menghormati foreign key melingkar transaksi <-> pembayaran:
// transaksi masuk tanpa tautan pembayaran, pembayaran masuk, budget masuk,
// lalu tautan transaksi dipasang lewat RPC tautkan_pembayaran_impor
// (0015, UPDATE langsung ditutup). Semua ID
// deterministik dan impor memakai ignore-duplicates, jadi pengulangan aman.
export async function imporBackupKeSupabase(adaptor, baris, masalah = []) {
  // Audit V-11: baris bermasalah (tanpa akun, nominal nol, sisa utang beda,
  // budget tidak valid) memblokir impor sebelum baris pertama dikirim.
  // Melaporkan sesudah impor tidak cukup: transaksi tanpa akun terlanjur
  // mendarat di akun pertama oleh petakanBackup.
  if (masalah?.length) {
    throw new Error(tr('err_impor_diblokir_perbaiki', { masalah: masalah.join('; ') }))
  }
  // Gerbang migrasi wajib di jalur impor juga, bukan hanya sinkron:
  // server bermigrasi separuh tidak boleh menerima baris impor lewat
  // guard lama. Fail-closed sebelum baris pertama dikirim.
  if (typeof adaptor.pastikanMigrasiLengkap !== 'function') {
    throw new Error('Impor Supabase diblokir: adaptor tanpa pastikanMigrasiLengkap (gerbang migrasi)')
  }
  await adaptor.pastikanMigrasiLengkap()
  if (typeof adaptor.rebuildSaldoCache !== 'function') {
    throw new Error('Impor Supabase diblokir: adaptor tanpa rebuildSaldoCache (F-02)')
  }
  if (typeof adaptor.rebuildSisaUtang !== 'function') {
    throw new Error('Impor Supabase diblokir: adaptor tanpa rebuildSisaUtang (F-02)')
  }
  if (typeof adaptor.tautkanPembayaranImpor !== 'function') {
    throw new Error('Impor Supabase diblokir: adaptor tanpa tautkanPembayaranImpor (0015)')
  }
  for (const tabel of ['akun', 'kategori', 'utang']) {
    await adaptor.imporBaris(tabel, baris[tabel])
  }
  // Investasi dua tahap (0043): aset + transaksi investasi tanpa tautan
  // baris tunai dulu (FK transaksi.investasi_transaksi_id), tautan
  // transaksi_*_id dipasang sesudah baris transaksi masuk.
  if ((baris.investasi_aset || []).length) {
    await adaptor.imporBaris('investasi_aset', baris.investasi_aset)
  }
  if ((baris.investasi_transaksi || []).length) {
    const tanpaTautanInv = baris.investasi_transaksi.map((r) => ({
      ...r, transaksi_pokok_id: null, transaksi_pokok_tujuan_id: null,
      transaksi_fee_id: null, transaksi_hasil_id: null,
    }))
    await adaptor.imporBaris('investasi_transaksi', tanpaTautanInv)
  }
  await adaptor.imporBaris(
    'transaksi',
    baris.transaksi.map(({ pembayaran_utang_id: _tautan, ...sisa }) => sisa),
  )
  await adaptor.imporBaris('pembayaran_utang', baris.pembayaran_utang)
  await adaptor.imporBaris('budget', baris.budget)
  for (const tx of baris.transaksi) {
    if (tx.pembayaran_utang_id) {
      await adaptor.tautkanPembayaranImpor(tx.id, tx.pembayaran_utang_id)
    }
  }
  if ((baris.investasi_transaksi || []).length) {
    await adaptor.imporBaris('investasi_transaksi', baris.investasi_transaksi)
  }
  // F-02: sesudah pembayaran masuk, server membangun ulang sisa_cache
  // utang dari total - kredit aktif; sisa payload tidak dipercaya.
  await adaptor.rebuildSisaUtang()
  // F-02: sesudah semua transaksi masuk, server membangun ulang
  // saldo_cache dari saldo_awal + delta; hasil beda dari harapan
  // (saldo backup) memblokir status impor selesai.
  const hasilRebuild = await adaptor.rebuildSaldoCache()
  const delta = deltaPerAkun(baris.transaksi)
  const server = new Map((hasilRebuild || []).map((r) => [r.akun_id, Number(r.saldo_cache)]))
  for (const a of baris.akun) {
    if (a.deleted_at) continue
    const diharapkan = (a.saldo_awal || 0) + (delta.get(a.id) || 0)
    if (server.get(a.id) !== diharapkan) {
      throw new Error(
        tr('err_selisih_saldo_impor', { nama: a.nama, server: server.get(a.id), diharapkan }),
      )
    }
  }
}
