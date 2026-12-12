// Lapisan mutasi Supabase: setiap tulisan UI menjadi satu op outbox
// idempoten + baris lokal optimistis, supaya offline tetap terbaca dan
// sinkron belakangan. Op diantre DULU sebelum baris lokal ditulis: crash
// di tengah tidak menghilangkan tulisan (push lalu pull memulihkan lokal).
// Saldo/sisa lokal disesuaikan optimistis mengikuti delta yang sama dengan
// RPC server; konflik versi dimunculkan outbox, tidak ditimpa diam-diam.
import { antreOp } from './outbox.js'
import { t as tr } from './i18n.js'
import { daftarBarisLokal, tulisBarisLokal } from './supabaseSync.js'
import { normalisasiRefStruk, opAkun, opBudget, opKategori, opTransaksi, opUtang, wajibUuid } from './supabaseDb.js'

const sekarang = () => new Date().toISOString()
export const namaKategoriBayar = (utang) => utang?.arah === 'piutang' ? 'Piutang' : utang?.tipe === 'Cicilan' ? 'Cicilan' : 'Utang'
const versiBaru = (lama) => (lama?.version || 0) + 1
const delta = (t) => (t.jenis === 'pemasukan' ? Math.round(t.jumlah) : -Math.round(t.jumlah))

function gabungPenyesuaian(daftar) {
  const peta = new Map()
  for (const p of daftar) {
    if (!p.akunId || !p.delta) continue
    peta.set(p.akunId, (peta.get(p.akunId) || 0) + p.delta)
  }
  return [...peta].filter(([, d]) => d).map(([akunId, d]) => ({ akunId, delta: d }))
}

export function rencanaTransaksi(lama, baru) {
  const t = baru || lama
  const aksi = !lama ? 'insert' : !baru ? 'delete' : 'update'
  const penyesuaian = []
  if (lama) penyesuaian.push({ akunId: lama.akunId, delta: -delta(lama) })
  if (baru) penyesuaian.push({ akunId: baru.akunId, delta: delta(baru) })
  return {
    // akun_lama_id hanya untuk perlindungan pull lokal (server mengabaikan
    // field ekstra p_data); saldo akun lama ikut disesuaikan optimistis.
    op: (() => {
      const op = opTransaksi(aksi, { ...t, version: lama?.version ?? null })
      if (lama?.akunId && lama.akunId !== t.akunId) op.data.akun_lama_id = lama.akunId
      return op
    })(),
    baris: [{
      tabel: 'transaksi',
      data: {
        id: wajibUuid(t.id), jenis: t.jenis, jumlah: Math.round(t.jumlah),
        akun_id: t.akunId || null, dari_id: t.dariId || null, ke_id: t.keId || null,
        kategori_id: t.kategoriId || null, utang_id: t.utangId || null,
        pembayaran_utang_id: t.pembayaranUtangId || null,
        tanggal: t.tanggal, jam: t.jam || '00:00', catatan: t.catatan || '',
        ref_struk: normalisasiRefStruk(t.refStruk),
        version: versiBaru(lama), updated_at: sekarang(),
        deleted_at: baru ? null : sekarang(),
      },
    }],
    penyesuaianAkun: gabungPenyesuaian(penyesuaian),
  }
}

const BUILDER = { akun: opAkun, kategori: opKategori, utang: opUtang, budget: opBudget }

function barisUmum(tabel, lama, baru) {
  const d = baru || lama
  const dasar = { id: wajibUuid(d.id), version: versiBaru(lama), updated_at: sekarang(), deleted_at: baru ? null : sekarang() }
  if (tabel === 'akun') {
    return { ...dasar, nama: d.nama, tipe: d.tipe || 'Lainnya', saldo_cache: Math.round(d.saldo ?? lama?.saldo ?? 0) }
  }
  if (tabel === 'kategori') return { ...dasar, nama: d.nama, jenis: d.jenis }
  if (tabel === 'utang') {
    const total = Math.round(d.total)
    const sisa = lama ? Math.max(0, total - ((lama.total || 0) - (lama.sisa || 0))) : total
    return {
      ...dasar, nama_pihak: d.namaPihak, deskripsi: d.deskripsi || '',
      arah: d.arah || 'utang', tipe: d.tipe || 'Utang', total, sisa_cache: sisa,
      cicilan_per_bulan: d.cicilanPerBulan ?? null, tgl_jatuh_tempo: d.tglJatuhTempo ?? null,
      tgl_diberikan: d.tglDiberikan ?? lama?.tglDiberikan ?? null,
      status: sisa === 0 ? 'Lunas' : 'Belum Lunas',
    }
  }
  if (tabel === 'budget') {
    return {
      ...dasar, kategori_id: wajibUuid(d.kategoriId, 'kategoriId'),
      bulan: `${d.tahun}-${String(Number(d.bulan) + 1).padStart(2, '0')}`,
      batas: Math.max(0, Math.round(d.limitNominal || 0)),
    }
  }
  throw new Error(`tabel mutasi tidak dikenal: ${tabel}`)
}

export function rencanaUmum(tabel, lama, baru) {
  if (!BUILDER[tabel]) throw new Error(`tabel mutasi tidak dikenal: ${tabel}`)
  const aksi = !lama ? 'insert' : !baru ? 'delete' : 'update'
  const d = { ...(baru || lama), version: lama?.version ?? null }
  const op = BUILDER[tabel](aksi, d)
  // Saldo awal akun baru wajib ikut op insert (allowlist server); edit akun
  // tidak boleh menyentuh saldo_cache langsung.
  if (tabel === 'akun' && aksi === 'insert') op.data.saldo_cache = Math.round(d.saldo || 0)
  return { op, baris: [{ tabel, data: barisUmum(tabel, lama, baru) }], penyesuaianAkun: [] }
}

export function rencanaPindahSaldo({ id, dariId, keId, jumlah, tanggal, jam, catatan }) {
  if (dariId === keId) throw new Error(tr('err_pindah_asal_tujuan_beda'))
  const nominal = Math.round(jumlah)
  if (!(nominal > 0)) throw new Error(tr('err_pindah_harus_positif'))
  return {
    op: {
      tipe: 'pindah_saldo',
      data: { transaksiId: wajibUuid(id), dariId: wajibUuid(dariId, 'dariId'), keId: wajibUuid(keId, 'keId'), jumlah: nominal, tanggal },
    },
    baris: [{
      tabel: 'transaksi',
      data: {
        id, jenis: 'pindah', jumlah: nominal, akun_id: null, dari_id: dariId, ke_id: keId,
        kategori_id: null, utang_id: null, pembayaran_utang_id: null,
        tanggal, jam: jam || '00:00', catatan: catatan || '',
        version: 1, updated_at: sekarang(), deleted_at: null,
      },
    }],
    penyesuaianAkun: gabungPenyesuaian([
      { akunId: dariId, delta: -nominal }, { akunId: keId, delta: nominal },
    ]),
  }
}

export function rencanaBayarUtang({ pembayaranId, transaksiId, tanggal, jam, jumlah, kredit, kategoriId, akun, utang }) {
  const jamAman = /^([01]\d|2[0-3]):[0-5]\d$/.test(jam || '') ? jam : '00:00'
  const kas = Math.round(jumlah)
  const kreditBulat = Math.round(kredit ?? jumlah)
  if (!(kas > 0) || kreditBulat < kas) throw new Error(tr('err_kredit_di_bawah_kas'))
  if (kreditBulat > (utang.sisa || 0)) throw new Error(tr('err_kredit_melebihi_sisa'))
  const piutang = utang.arah === 'piutang'
  const sisa = (utang.sisa || 0) - kreditBulat
  return {
    op: {
      tipe: 'bayar_utang',
      data: {
        pembayaranId: wajibUuid(pembayaranId, 'pembayaranId'),
        transaksiId: wajibUuid(transaksiId, 'transaksiId'),
        utangId: wajibUuid(utang.id, 'utangId'), akunId: wajibUuid(akun.id, 'akunId'),
        kategoriId: kategoriId || null, jumlah: kas, kredit: kreditBulat, tanggal, jam: jamAman,
        baseVersion: utang.version ?? null,
      },
    },
    baris: [
      {
        tabel: 'transaksi',
        data: {
          id: transaksiId, jenis: piutang ? 'pemasukan' : 'pengeluaran', jumlah: kas,
          akun_id: akun.id, dari_id: null, ke_id: null, kategori_id: kategoriId || null,
          utang_id: utang.id, pembayaran_utang_id: pembayaranId, tanggal, jam: jamAman,
          catatan: `${piutang ? 'Terima piutang ' : utang.tipe === 'Cicilan' ? 'Bayar cicilan ' : 'Bayar utang '}${utang.namaPihak || ''}`.trim(),
          version: 1, updated_at: sekarang(), deleted_at: null,
        },
      },
      {
        tabel: 'pembayaran_utang',
        data: {
          id: pembayaranId, utang_id: utang.id, transaksi_id: transaksiId, akun_id: akun.id,
          jumlah: kas, kredit: kreditBulat, potongan: kreditBulat - kas, tanggal, jam: jamAman,
          version: 1, updated_at: sekarang(), deleted_at: null,
        },
      },
      {
        tabel: 'utang',
        data: {
          id: utang.id, nama_pihak: utang.namaPihak, deskripsi: utang.deskripsi || '',
          arah: utang.arah, tipe: utang.tipe || 'Utang', total: Math.round(utang.total || 0),
          sisa_cache: sisa, cicilan_per_bulan: utang.cicilanPerBulan ?? null,
          tgl_jatuh_tempo: utang.tglJatuhTempo ?? null, tgl_diberikan: utang.tglDiberikan ?? null,
          status: sisa === 0 ? 'Lunas' : 'Belum Lunas',
          version: versiBaru(utang), updated_at: sekarang(), deleted_at: null,
        },
      },
    ],
    penyesuaianAkun: gabungPenyesuaian([{ akunId: akun.id, delta: piutang ? kas : -kas }]),
  }
}

// deps bisa disuntik untuk tes; default memakai outbox + IndexedDB lokal asli.
export async function jalankanRencana(uid, rencana, deps = {}) {
  const antre = deps.antre || antreOp
  const tulis = deps.tulis || ((tabel, data) => tulisBarisLokal(tabel, data, uid))
  const daftarAkun = deps.daftarAkun || (() => daftarBarisLokal('akun', uid))
  const op = await antre(uid, rencana.op)
  for (const b of rencana.baris) await tulis(b.tabel, b.data)
  if (rencana.logKoreksi?.delta) {
    // Id sama dengan baris server (op_id) supaya pull tidak mendobelkan.
    await tulis('mutasi_log', {
      id: op.opId, transaksi_id: null, ...rencana.logKoreksi,
      created_at: sekarang(), updated_at: sekarang(), deleted_at: null, version: 1,
    })
  }
  if (rencana.penyesuaianAkun?.length) {
    const akunLokal = await daftarAkun()
    for (const p of rencana.penyesuaianAkun) {
      const akun = akunLokal.find((a) => a.id === p.akunId)
      if (akun) {
        await tulis('akun', {
          ...akun, saldo_cache: (akun.saldo_cache || 0) + p.delta,
          version: (akun.version || 0) + 1, updated_at: sekarang(),
        })
      }
    }
  }
  // Kabari Shell supaya op langsung dikirim (debounce pendek di sana).
  // Tanpa ini op hanya naik saat mount/kembali online berikutnya — akar
  // "catat di HP tidak muncul di web" 11 Des 2026.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('myduit:op-tertunda'))
  return op
}

// --- Investasi (0043): satu op atomik per beli/jual/tukar/harga, baris
// lokal optimistis sama persis dengan yang ditulis RPC server (aset,
// investasi_transaksi, baris transaksi pokok/fee/hasil) supaya pull
// menimpanya tanpa dobel dan saldo lokal bergerak tepat sekali.
import { beliInvestasi, jualInvestasi, tukarInvestasi } from '../features/investasi/investasi.js'

const fmtJumlahInv = (n) => String(Number(n)).replace('.', ',')
function barisAsetInv(aset, lama) {
  return {
    tabel: 'investasi_aset',
    data: {
      id: wajibUuid(aset.id), nama: aset.nama, jenis: aset.jenis, satuan: aset.satuan,
      jumlah: aset.jumlah, modal_total: Math.round(aset.modalTotal),
      harga_sekarang: Math.round(aset.hargaSekarang),
      version: versiBaru(lama), updated_at: sekarang(), deleted_at: null,
    },
  }
}
function barisTxInv({ id, jenis, jumlah, akunId, kategoriId, tanggal, jam, catatan, investasiId, tipe, peran }) {
  return {
    tabel: 'transaksi',
    data: {
      id: wajibUuid(id), jenis, jumlah: Math.round(jumlah), akun_id: akunId,
      dari_id: null, ke_id: null, kategori_id: kategoriId || null, utang_id: null,
      pembayaran_utang_id: null, investasi_transaksi_id: investasiId,
      investasi_tipe: tipe, investasi_peran: peran,
      tanggal, jam: jam || '00:00', catatan, ref_struk: null,
      version: 1, updated_at: sekarang(), deleted_at: null,
    },
  }
}
function barisInvTransaksi(t, extra = {}) {
  return {
    tabel: 'investasi_transaksi',
    data: {
      id: t.id, aset_id: t.asetId, aset_tujuan_id: t.asetTujuanId || null,
      akun_id: t.rekeningId, tipe: t.tipe, jumlah_satuan: t.jumlahSatuan,
      harga_per_satuan: Math.round(t.hargaPerSatuan), nilai_transaksi: t.nilaiTransaksi,
      jumlah_tujuan: t.jumlahTujuan ?? null,
      harga_tujuan: t.hargaTujuan == null ? null : Math.round(t.hargaTujuan),
      nilai_tujuan: t.nilaiTujuan ?? null, fee: t.fee || 0,
      modal_terlepas: t.modalTerlepas ?? null,
      untung_rugi: t.untungRugiTerealisasi ?? null,
      tanggal: t.tanggal, jam: t.jam || '00:00',
      transaksi_pokok_id: extra.txPokokId || null,
      transaksi_pokok_tujuan_id: extra.txPokokTujuanId || null,
      transaksi_fee_id: extra.txFeeId || null,
      transaksi_hasil_id: extra.txHasilId || null,
      version: 1, updated_at: sekarang(), deleted_at: null,
    },
  }
}

export function rencanaInvestasiBeli({ aset, lama, investasiId, txPokokId, txFeeId, jumlah, harga, fee, akunId, kategoriPokokId, kategoriFeeId, tanggal, jam }) {
  const hasil = beliInvestasi(
    lama ? { ...lama } : { ...aset, jumlah: 0, modalTotal: 0, hargaSekarang: 0 },
    { jumlahSatuan: jumlah, hargaPerSatuan: harga, fee, rekeningId: akunId, tanggal },
  )
  const asetBaru = { ...aset, ...hasil.aset, id: aset.id }
  const t = { ...hasil.transaksi, id: investasiId, asetId: aset.id, jam }
  const baris = [barisAsetInv(asetBaru, lama), barisInvTransaksi(t, {
    txPokokId, txFeeId: hasil.transaksi.fee > 0 ? txFeeId : null,
  }), barisTxInv({
    id: txPokokId, jenis: 'pengeluaran', jumlah: hasil.transaksi.nilaiTransaksi,
    akunId, kategoriId: kategoriPokokId, tanggal, jam,
    catatan: `${aset.nama} · ${fmtJumlahInv(jumlah)} ${aset.satuan}`,
    investasiId, tipe: 'beli', peran: 'pokok',
  })]
  if (hasil.transaksi.fee > 0) {
    baris.push(barisTxInv({
      id: txFeeId, jenis: 'pengeluaran', jumlah: hasil.transaksi.fee,
      akunId, kategoriId: kategoriFeeId, tanggal, jam,
      catatan: `Fee beli ${aset.nama}`,
      investasiId, tipe: 'beli', peran: 'fee',
    }))
  }
  return {
    op: {
      tipe: 'investasi_beli',
      data: {
        asetId: wajibUuid(aset.id), investasiId: wajibUuid(investasiId),
        txPokokId: wajibUuid(txPokokId), txFeeId: wajibUuid(txFeeId),
        nama: aset.nama, jenis: aset.jenis, satuan: aset.satuan,
        jumlah, harga: Math.round(harga), fee: Math.round(fee || 0), akunId: wajibUuid(akunId),
        kategoriPokokId: kategoriPokokId || null, kategoriFeeId: kategoriFeeId || null,
        tanggal, jam: jam || '00:00', baseVersion: lama?.version ?? null,
      },
    },
    baris,
    penyesuaianAkun: [{ akunId, delta: hasil.tunaiDelta }],
  }
}

export function rencanaInvestasiJual({ aset, investasiId, txPokokId, txFeeId, txHasilId, jumlah, harga, fee, akunId, kategoriPokokId, kategoriFeeId, kategoriHasilId, tanggal, jam }) {
  const hasil = jualInvestasi(aset, {
    jumlahSatuan: jumlah, hargaPerSatuan: harga, fee, rekeningId: akunId, tanggal,
  })
  const t = { ...hasil.transaksi, id: investasiId, asetId: aset.id, jam }
  const untung = hasil.transaksi.untungRugiTerealisasi
  const baris = [barisAsetInv({ ...aset, ...hasil.aset }, aset), barisInvTransaksi(t, {
    txPokokId: hasil.transaksi.modalTerlepas > 0 ? txPokokId : null,
    txFeeId: hasil.transaksi.fee > 0 ? txFeeId : null,
    txHasilId: untung !== 0 ? txHasilId : null,
  })]
  if (hasil.transaksi.modalTerlepas > 0) {
    baris.push(barisTxInv({
      id: txPokokId, jenis: 'pemasukan', jumlah: hasil.transaksi.modalTerlepas,
      akunId, kategoriId: kategoriPokokId, tanggal, jam,
      catatan: `${aset.nama} · ${fmtJumlahInv(jumlah)} ${aset.satuan} (modal kembali)`,
      investasiId, tipe: 'jual', peran: 'pokok',
    }))
  }
  if (untung !== 0) {
    baris.push(barisTxInv({
      id: txHasilId, jenis: untung > 0 ? 'pemasukan' : 'pengeluaran',
      jumlah: Math.abs(untung), akunId, kategoriId: kategoriHasilId, tanggal, jam,
      catatan: `${untung > 0 ? 'Untung' : 'Rugi'} jual ${aset.nama}`,
      investasiId, tipe: 'jual', peran: 'hasil',
    }))
  }
  if (hasil.transaksi.fee > 0) {
    baris.push(barisTxInv({
      id: txFeeId, jenis: 'pengeluaran', jumlah: hasil.transaksi.fee,
      akunId, kategoriId: kategoriFeeId, tanggal, jam,
      catatan: `Fee jual ${aset.nama}`,
      investasiId, tipe: 'jual', peran: 'fee',
    }))
  }
  return {
    op: {
      tipe: 'investasi_jual',
      data: {
        asetId: wajibUuid(aset.id), investasiId: wajibUuid(investasiId),
        txPokokId: wajibUuid(txPokokId), txFeeId: wajibUuid(txFeeId), txHasilId: wajibUuid(txHasilId),
        jumlah, harga: Math.round(harga), fee: Math.round(fee || 0), akunId: wajibUuid(akunId),
        kategoriPokokId: kategoriPokokId || null, kategoriFeeId: kategoriFeeId || null,
        kategoriHasilId: kategoriHasilId || null,
        tanggal, jam: jam || '00:00', baseVersion: aset.version ?? null,
      },
    },
    baris,
    penyesuaianAkun: [{ akunId, delta: hasil.tunaiDelta }],
  }
}

export function rencanaInvestasiTukar({ aset, asetTujuan, lamaTujuan, investasiId, txPokokId, txPokokTujuanId, txFeeId, txHasilId, jumlah, harga, jumlahTujuan, hargaTujuan, fee, akunId, kategoriPokokId, kategoriTujuanId, kategoriFeeId, kategoriHasilId, tanggal, jam }) {
  const tujuanAwal = lamaTujuan
    ? { ...lamaTujuan }
    : { ...asetTujuan, jumlah: 0, modalTotal: 0, hargaSekarang: 0 }
  const hasil = tukarInvestasi(aset, tujuanAwal, {
    jumlahSatuan: jumlah, hargaPerSatuan: harga, jumlahTujuan, hargaTujuan,
    fee, rekeningId: akunId, tanggal,
  })
  const t = { ...hasil.transaksi, id: investasiId, asetId: aset.id, asetTujuanId: asetTujuan.id, jam }
  const untung = hasil.transaksi.untungRugiTerealisasi
  const baris = [
    barisAsetInv({ ...aset, ...hasil.aset }, aset),
    barisAsetInv({ ...asetTujuan, ...hasil.asetTujuan, id: asetTujuan.id }, lamaTujuan),
    barisInvTransaksi(t, {
      txPokokId: hasil.transaksi.modalTerlepas > 0 ? txPokokId : null,
      txPokokTujuanId,
      txFeeId: hasil.transaksi.fee > 0 ? txFeeId : null,
      txHasilId: untung !== 0 ? txHasilId : null,
    }),
  ]
  if (hasil.transaksi.modalTerlepas > 0) {
    baris.push(barisTxInv({
      id: txPokokId, jenis: 'pemasukan', jumlah: hasil.transaksi.modalTerlepas,
      akunId, kategoriId: kategoriPokokId, tanggal, jam,
      catatan: `${aset.nama} · ${fmtJumlahInv(jumlah)} ${aset.satuan} → ${asetTujuan.nama} (modal kembali)`,
      investasiId, tipe: 'tukar', peran: 'pokok',
    }))
  }
  baris.push(barisTxInv({
    id: txPokokTujuanId, jenis: 'pengeluaran', jumlah: hasil.transaksi.nilaiTujuan,
    akunId, kategoriId: kategoriTujuanId, tanggal, jam,
    catatan: `${aset.nama} → ${asetTujuan.nama} · ${fmtJumlahInv(jumlahTujuan)} ${asetTujuan.satuan}`,
    investasiId, tipe: 'tukar', peran: 'pokok_tujuan',
  }))
  if (untung !== 0) {
    baris.push(barisTxInv({
      id: txHasilId, jenis: untung > 0 ? 'pemasukan' : 'pengeluaran',
      jumlah: Math.abs(untung), akunId, kategoriId: kategoriHasilId, tanggal, jam,
      catatan: `${untung > 0 ? 'Untung' : 'Rugi'} tukar ${aset.nama}`,
      investasiId, tipe: 'tukar', peran: 'hasil',
    }))
  }
  if (hasil.transaksi.fee > 0) {
    baris.push(barisTxInv({
      id: txFeeId, jenis: 'pengeluaran', jumlah: hasil.transaksi.fee,
      akunId, kategoriId: kategoriFeeId, tanggal, jam,
      catatan: `Fee tukar ${aset.nama}`,
      investasiId, tipe: 'tukar', peran: 'fee',
    }))
  }
  return {
    op: {
      tipe: 'investasi_tukar',
      data: {
        asetId: wajibUuid(aset.id), asetTujuanId: wajibUuid(asetTujuan.id),
        investasiId: wajibUuid(investasiId),
        txPokokId: wajibUuid(txPokokId), txPokokTujuanId: wajibUuid(txPokokTujuanId),
        txFeeId: wajibUuid(txFeeId), txHasilId: wajibUuid(txHasilId),
        namaTujuan: asetTujuan.nama, jenisTujuan: asetTujuan.jenis, satuanTujuan: asetTujuan.satuan,
        jumlah, harga: Math.round(harga), jumlahTujuan, hargaTujuan: Math.round(hargaTujuan),
        fee: Math.round(fee || 0), akunId: wajibUuid(akunId),
        kategoriPokokId: kategoriPokokId || null, kategoriTujuanId: kategoriTujuanId || null,
        kategoriFeeId: kategoriFeeId || null, kategoriHasilId: kategoriHasilId || null,
        tanggal, jam: jam || '00:00',
        baseVersion: aset.version ?? null, baseVersionTujuan: lamaTujuan?.version ?? null,
      },
    },
    baris,
    penyesuaianAkun: hasil.tunaiDelta ? [{ akunId, delta: hasil.tunaiDelta }] : [],
  }
}

export function rencanaInvestasiHarga({ aset, harga }) {
  if (!(Number(harga) > 0)) throw new Error('harga-tidak-valid')
  return {
    op: {
      tipe: 'investasi_harga',
      data: { asetId: wajibUuid(aset.id), harga: Math.round(harga), baseVersion: aset.version ?? null },
    },
    baris: [barisAsetInv({ ...aset, hargaSekarang: Math.round(harga) }, aset)],
    penyesuaianAkun: [],
  }
}
