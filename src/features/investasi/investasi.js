// Hitungan investasi (murni, produksi 12 Des 2026).
//
// Prinsip: beli investasi = pindah kantong, bukan belanja. Tunai turun,
// nilai aset naik sebesar modal; harta bersih tetap (kecuali fee, yang
// memang uang hilang). Harga naik/turun yang belum dijual hanya mengubah
// nilai aset + untung/rugi belum terealisasi — bukan pemasukan/pengeluaran,
// tidak masuk Arus Kas, Ketahanan, atau Sisa Aman tunai. Saat jual, modal
// yang kembali bukan pemasukan; hanya untung/rugi terealisasi dan fee yang
// masuk arus. Harga sekarang diisi manual pengguna, tanpa rekomendasi.

export const JENIS_INVESTASI = ['emas', 'reksadana', 'saham', 'kripto', 'lainnya']
export const SATUAN_INVESTASI = ['gram', 'unit', 'lembar']

const angka = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const rupiah = (v) => Math.round(angka(v))

// Aset saldo rupiah (mis. "IDR Triv"): 1 unit = Rp1 selamanya. Harga
// tersimpan yang menyimpang (kasus 19 Des 2026: harga USDT 18.528 masuk
// ke aset IDR, nilai jadi Rp1,05 miliar) diabaikan di semua hitungan.
export function asetRupiah(aset) {
  return /\b(idr|rupiah)\b/i.test(String(aset?.nama || ''))
}
export function hargaEfektif(aset) {
  return asetRupiah(aset) ? 1 : angka(aset?.hargaSekarang)
}

export function nilaiAset(aset) {
  return rupiah(angka(aset?.jumlah) * hargaEfektif(aset))
}

export function ringkasAset(aset) {
  const jumlah = angka(aset?.jumlah)
  const modalTotal = rupiah(aset?.modalTotal)
  const nilaiSekarang = nilaiAset(aset)
  return {
    jumlah,
    modalTotal,
    nilaiSekarang,
    rataRataModal: jumlah > 0 ? modalTotal / jumlah : 0,
    untungRugiBelumTerealisasi: nilaiSekarang - modalTotal,
  }
}

export function ringkasInvestasi(asetList) {
  let totalNilai = 0
  let totalModal = 0
  for (const a of asetList || []) {
    if (!a || a.deleted) continue
    const r = ringkasAset(a)
    totalNilai += r.nilaiSekarang
    totalModal += r.modalTotal
  }
  return { totalNilai, totalModal, untungRugiBelumTerealisasi: totalNilai - totalModal }
}

function validasiDasar({ jumlahSatuan, hargaPerSatuan, fee, rekeningId }) {
  if (!(angka(jumlahSatuan) > 0)) throw new Error('jumlah-tidak-valid')
  if (!(angka(hargaPerSatuan) > 0)) throw new Error('harga-tidak-valid')
  if (angka(fee) < 0) throw new Error('fee-tidak-valid')
  if (!rekeningId) throw new Error('rekening-kosong')
}

// Beli: rekening sumber turun nilai+fee; aset naik jumlah+modal sebesar
// nilai saja (fee terpisah dari modal, dicatat pengeluaran sendiri).
export function beliInvestasi(aset, { jumlahSatuan, hargaPerSatuan, fee = 0, rekeningId, tanggal }) {
  if (asetRupiah(aset)) hargaPerSatuan = 1
  validasiDasar({ jumlahSatuan, hargaPerSatuan, fee, rekeningId })
  const nilaiTransaksi = rupiah(angka(jumlahSatuan) * angka(hargaPerSatuan))
  const feeRp = rupiah(fee)
  const asetBaru = {
    ...aset,
    jumlah: angka(aset?.jumlah) + angka(jumlahSatuan),
    modalTotal: rupiah(aset?.modalTotal) + nilaiTransaksi,
    // Aset baru: harga sekarang mulai dari harga beli. Beli berikutnya
    // tidak memaksa harga sekarang berubah.
    hargaSekarang: angka(aset?.jumlah) > 0 ? angka(aset.hargaSekarang) : angka(hargaPerSatuan),
  }
  return {
    aset: asetBaru,
    transaksi: {
      tipe: 'beli', tanggal, jumlahSatuan: angka(jumlahSatuan),
      hargaPerSatuan: angka(hargaPerSatuan), nilaiTransaksi, fee: feeRp, rekeningId,
    },
    // Dampak tunai/arus: nilai = pindah kantong, fee = pengeluaran nyata.
    tunaiDelta: -(nilaiTransaksi + feeRp),
    pengeluaranArus: feeRp,
    pemasukanArus: 0,
  }
}

// Jual sebagian/seluruhnya: modal terlepas proporsional rata-rata modal.
export function jualInvestasi(aset, { jumlahSatuan, hargaPerSatuan, fee = 0, rekeningId, tanggal }) {
  if (asetRupiah(aset)) hargaPerSatuan = 1
  validasiDasar({ jumlahSatuan, hargaPerSatuan, fee, rekeningId })
  const jumlahSebelum = angka(aset?.jumlah)
  const jumlahJual = angka(jumlahSatuan)
  if (jumlahJual > jumlahSebelum) throw new Error('jual-melebihi-milik')
  const nilaiTransaksi = rupiah(jumlahJual * angka(hargaPerSatuan))
  const feeRp = rupiah(fee)
  if (feeRp > nilaiTransaksi) throw new Error('fee-melebihi-hasil')
  const modalSebelum = rupiah(aset?.modalTotal)
  const jualSemua = jumlahJual >= jumlahSebelum
  const modalTerlepas = jualSemua ? modalSebelum : rupiah((modalSebelum * jumlahJual) / jumlahSebelum)
  const untungRugiTerealisasi = nilaiTransaksi - modalTerlepas
  const asetBaru = {
    ...aset,
    jumlah: jualSemua ? 0 : jumlahSebelum - jumlahJual,
    modalTotal: jualSemua ? 0 : modalSebelum - modalTerlepas,
    hargaSekarang: angka(hargaPerSatuan),
  }
  return {
    aset: asetBaru,
    transaksi: {
      tipe: 'jual', tanggal, jumlahSatuan: jumlahJual,
      hargaPerSatuan: angka(hargaPerSatuan), nilaiTransaksi, fee: feeRp, rekeningId,
      modalTerlepas, untungRugiTerealisasi,
    },
    // Modal kembali bukan pemasukan; untung masuk pemasukan, rugi+fee pengeluaran.
    tunaiDelta: nilaiTransaksi - feeRp,
    pemasukanArus: Math.max(0, untungRugiTerealisasi),
    pengeluaranArus: Math.max(0, -untungRugiTerealisasi) + feeRp,
  }
}

export function perbaruiHarga(aset, hargaSekarang) {
  if (asetRupiah(aset)) return { ...aset, hargaSekarang: 1 }
  if (!(angka(hargaSekarang) > 0)) throw new Error('harga-tidak-valid')
  return { ...aset, hargaSekarang: angka(hargaSekarang) }
}

// Pratinjau tukar sederhana: cukup jumlah asal; harga dua sisi dari
// harga sekarang masing-masing aset (IDR terkunci Rp1).
export function pratinjauTukar(aset, asetTujuan, jumlahSatuan) {
  const hargaAsal = hargaEfektif(aset)
  const hargaTujuan = hargaEfektif(asetTujuan)
  const nilai = rupiah(angka(jumlahSatuan) * hargaAsal)
  return {
    hargaAsal, hargaTujuan, nilai,
    jumlahTujuan: hargaTujuan > 0 ? nilai / hargaTujuan : 0,
  }
}

// Tukar antar-investasi: aset asal dianggap dijual pada harga tukar
// (untung/rugi terealisasi, modal proporsional), aset tujuan dibeli
// senilai nilai tujuan (modal tujuan = nilai tujuan). Tunai hanya
// bergerak sebesar selisih nilai asal-tujuan dikurangi fee.
export function tukarInvestasi(aset, asetTujuan, {
  jumlahSatuan, hargaPerSatuan, jumlahTujuan, hargaTujuan, fee = 0, rekeningId, tanggal,
}) {
  if (asetRupiah(aset)) hargaPerSatuan = 1
  if (asetRupiah(asetTujuan)) hargaTujuan = 1
  validasiDasar({ jumlahSatuan, hargaPerSatuan, fee, rekeningId })
  if (!(angka(jumlahTujuan) > 0)) throw new Error('jumlah-tidak-valid')
  if (!(angka(hargaTujuan) > 0)) throw new Error('harga-tidak-valid')
  if (!asetTujuan || asetTujuan.id === aset?.id) throw new Error('tujuan-sama')
  const jual = jualInvestasi(aset, { jumlahSatuan, hargaPerSatuan, fee: 0, rekeningId, tanggal })
  const beli = beliInvestasi(asetTujuan, {
    jumlahSatuan: jumlahTujuan, hargaPerSatuan: hargaTujuan, fee: 0, rekeningId, tanggal,
  })
  const feeRp = rupiah(fee)
  return {
    aset: jual.aset,
    asetTujuan: beli.aset,
    transaksi: {
      tipe: 'tukar', tanggal, jumlahSatuan: angka(jumlahSatuan),
      hargaPerSatuan: angka(hargaPerSatuan), nilaiTransaksi: jual.transaksi.nilaiTransaksi,
      jumlahTujuan: angka(jumlahTujuan), hargaTujuan: angka(hargaTujuan),
      nilaiTujuan: beli.transaksi.nilaiTransaksi, fee: feeRp, rekeningId,
      modalTerlepas: jual.transaksi.modalTerlepas,
      untungRugiTerealisasi: jual.transaksi.untungRugiTerealisasi,
    },
    tunaiDelta: jual.transaksi.nilaiTransaksi - beli.transaksi.nilaiTransaksi - feeRp,
    pemasukanArus: jual.pemasukanArus,
    pengeluaranArus: jual.pengeluaranArus + feeRp,
  }
}

// --- Koreksi edit/hapus (0044): REPLAY riwayat aset terdampak secara
// kronologis (tanggal, jam, created_at, id), bukan delta naif. Mengedit
// harga beli lama mengubah modal rata-rata sehingga modal_terlepas +
// untung/rugi jual/tukar sesudahnya ikut dihitung ulang; baris tunai
// pokok/hasil mengikuti (termasuk flip pemasukan/pengeluaran dan
// muncul/hilang saat nominal 0). Saldo rekening hanya bergerak sebesar
// perubahan dampak tunai transaksi target itu sendiri, karena pokok+
// hasil transaksi sesudahnya selalu berjumlah nilai yang sama.
// harga_sekarang tidak disentuh koreksi. Cermin persis RPC
// investasi_koreksi di migrasi 0044 — ubah satu, ubah keduanya.

const bulat8 = (n) => Math.round(angka(n) * 1e8) / 1e8
const EPS_JUMLAH = 1e-9

export function urutInvestasiTransaksi(a, b) {
  const kunci = (t) => [
    t?.tanggal || '', String(t?.jam || '00:00').slice(0, 8).padEnd(8, ':00').slice(0, 8),
    t?.createdAt || t?.created_at || '', t?.id || '',
  ].join('|')
  return kunci(a).localeCompare(kunci(b))
}

export function tunaiDeltaInvestasi(t) {
  const nilai = rupiah(t?.nilaiTransaksi)
  const fee = rupiah(t?.fee)
  if (t?.tipe === 'beli') return -(nilai + fee)
  if (t?.tipe === 'jual') return nilai - fee
  if (t?.tipe === 'tukar') return nilai - rupiah(t?.nilaiTujuan) - fee
  return 0
}

// Sama trim_scale Postgres: tanpa notasi eksponen untuk jumlah kecil.
const fmtJumlahCatatan = (n) => Number(n).toFixed(8).replace(/\.?0+$/, '').replace('.', ',')

// Catatan baris tunai: formula sama persis dengan RPC 0043/0044.
export function catatanTunaiInvestasi(t, aset, asetTujuan, peran) {
  const nama = aset?.nama || ''
  if (peran === 'fee') return `Fee ${t.tipe} ${nama}`
  if (peran === 'hasil') {
    return `${angka(t.untungRugiTerealisasi) > 0 ? 'Untung' : 'Rugi'} ${t.tipe} ${nama}`
  }
  if (peran === 'pokok_tujuan') {
    return `${nama} → ${asetTujuan?.nama || ''} · ${fmtJumlahCatatan(t.jumlahTujuan)} ${asetTujuan?.satuan || ''}`
  }
  if (t.tipe === 'beli') return `${nama} · ${fmtJumlahCatatan(t.jumlahSatuan)} ${aset?.satuan || ''}`
  if (t.tipe === 'tukar') {
    return `${nama} · ${fmtJumlahCatatan(t.jumlahSatuan)} ${aset?.satuan || ''} → ${asetTujuan?.nama || ''} (modal kembali)`
  }
  return `${nama} · ${fmtJumlahCatatan(t.jumlahSatuan)} ${aset?.satuan || ''} (modal kembali)`
}

// Baris tunai yang SEHARUSNYA ada untuk satu transaksi investasi aktif.
export function barisTunaiInvestasi(t, aset, asetTujuan) {
  const dasar = {
    investasiId: t.id, tipe: t.tipe, akunId: t.akunId, tanggal: t.tanggal,
    jam: t.jam || '00:00',
  }
  const buat = (peran, jenis, jumlah) => ({
    ...dasar, peran, jenis, jumlah: rupiah(jumlah),
    catatan: catatanTunaiInvestasi(t, aset, asetTujuan, peran),
  })
  const baris = []
  if (t.tipe === 'beli') {
    baris.push(buat('pokok', 'pengeluaran', t.nilaiTransaksi))
  } else {
    if (rupiah(t.modalTerlepas) > 0) baris.push(buat('pokok', 'pemasukan', t.modalTerlepas))
    if (t.tipe === 'tukar') baris.push(buat('pokok_tujuan', 'pengeluaran', t.nilaiTujuan))
    if (rupiah(t.untungRugiTerealisasi) !== 0) {
      baris.push(buat('hasil',
        t.untungRugiTerealisasi > 0 ? 'pemasukan' : 'pengeluaran',
        Math.abs(t.untungRugiTerealisasi)))
    }
  }
  if (rupiah(t.fee) > 0) baris.push(buat('fee', 'pengeluaran', t.fee))
  return baris
}

const PERAN_ID = {
  pokok: 'transaksiPokokId', pokok_tujuan: 'transaksiPokokTujuanId',
  fee: 'transaksiFeeId', hasil: 'transaksiHasilId',
}
export const peranKeIdTunai = (peran) => PERAN_ID[peran]

function tanggalSah(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

// Replay satu koreksi. asetList/transaksiList = baris aktif (camelCase).
// aksi 'edit' memakai perubahan {jumlahSatuan,hargaPerSatuan,fee,akunId,
// tanggal,jumlahTujuan,hargaTujuan}; tipe + aset tujuan tukar terkunci,
// jam lama dipertahankan. Melempar Error berkode: 'tidak-ditemukan',
// 'transaksi-terhapus', validasi dasar, atau 'koreksi-merusak-riwayat'
// bila replay tidak sah di titik mana pun (tanpa hasil sebagian).
export function koreksiInvestasi({ asetList, transaksiList, targetId, aksi, perubahan = {} }) {
  const asetPeta = new Map((asetList || []).filter((a) => a && !a.deleted).map((a) => [a.id, a]))
  const targetLama = (transaksiList || []).find((t) => t.id === targetId)
  if (!targetLama) throw new Error('tidak-ditemukan')
  if (targetLama.deleted) throw new Error(aksi === 'hapus' ? 'sudah-terhapus' : 'transaksi-terhapus')
  const aset = asetPeta.get(targetLama.asetId)
  if (!aset) throw new Error('tidak-ditemukan')
  const asetTujuan = targetLama.asetTujuanId ? asetPeta.get(targetLama.asetTujuanId) : null
  if (targetLama.tipe === 'tukar' && !asetTujuan) throw new Error('tidak-ditemukan')

  let target = { ...targetLama }
  if (aksi === 'edit') {
    const gabung = {
      jumlahSatuan: perubahan.jumlahSatuan ?? target.jumlahSatuan,
      hargaPerSatuan: perubahan.hargaPerSatuan ?? target.hargaPerSatuan,
      fee: perubahan.fee ?? target.fee ?? 0,
      rekeningId: perubahan.akunId ?? target.akunId,
    }
    validasiDasar(gabung)
    const tanggal = perubahan.tanggal ?? target.tanggal
    if (!tanggalSah(tanggal)) throw new Error('tanggal-tidak-valid')
    target = {
      ...target,
      jumlahSatuan: angka(gabung.jumlahSatuan),
      hargaPerSatuan: angka(gabung.hargaPerSatuan),
      fee: rupiah(gabung.fee), akunId: gabung.rekeningId, tanggal,
      // jam lama dipertahankan: hanya tanggal yang boleh geser.
      jam: target.jam || '00:00',
    }
    if (target.tipe === 'tukar') {
      const jumlahTujuan = perubahan.jumlahTujuan ?? target.jumlahTujuan
      const hargaTujuan = perubahan.hargaTujuan ?? target.hargaTujuan
      if (!(angka(jumlahTujuan) > 0)) throw new Error('jumlah-tidak-valid')
      if (!(angka(hargaTujuan) > 0)) throw new Error('harga-tidak-valid')
      target.jumlahTujuan = angka(jumlahTujuan)
      target.hargaTujuan = angka(hargaTujuan)
    }
  } else if (aksi !== 'hapus') {
    throw new Error('aksi-tidak-valid')
  }

  const terdampak = new Set([target.asetId, ...(target.asetTujuanId ? [target.asetTujuanId] : [])])
  const riwayat = (transaksiList || [])
    .filter((t) => t && !t.deleted && (terdampak.has(t.asetId) || terdampak.has(t.asetTujuanId)))
    .map((t) => (t.id === targetId ? target : { ...t }))
    .filter((t) => !(aksi === 'hapus' && t.id === targetId))
    .sort(urutInvestasiTransaksi)

  const keadaan = new Map([...terdampak].map((id) => [id, { jumlah: 0, modalTotal: 0 }]))
  const rusak = () => { throw new Error('koreksi-merusak-riwayat') }
  const hasilTx = []
  for (const t of riwayat) {
    const jumlah = angka(t.jumlahSatuan)
    const harga = angka(t.hargaPerSatuan)
    const fee = rupiah(t.fee)
    if (!(jumlah > 0) || !(harga > 0) || fee < 0) rusak()
    t.nilaiTransaksi = rupiah(jumlah * harga)
    if (t.nilaiTransaksi <= 0) rusak()
    if (t.tipe === 'beli') {
      const k = keadaan.get(t.asetId)
      if (k) { k.jumlah = bulat8(k.jumlah + jumlah); k.modalTotal += t.nilaiTransaksi }
      t.modalTerlepas = null; t.untungRugiTerealisasi = null
    } else if (t.tipe === 'jual' || t.tipe === 'tukar') {
      if (t.tipe === 'jual' && fee > t.nilaiTransaksi) rusak()
      const k = keadaan.get(t.asetId)
      if (k) {
        if (jumlah > k.jumlah + EPS_JUMLAH) rusak()
        const semua = jumlah >= k.jumlah - EPS_JUMLAH
        t.modalTerlepas = semua ? k.modalTotal
          : rupiah((k.modalTotal * jumlah) / k.jumlah)
        t.untungRugiTerealisasi = t.nilaiTransaksi - t.modalTerlepas
        k.jumlah = semua ? 0 : bulat8(k.jumlah - jumlah)
        k.modalTotal = semua ? 0 : k.modalTotal - t.modalTerlepas
      }
      // Kaki asal bukan aset terdampak (tukar masuk): modal/untung
      // tersimpan tetap, hanya kaki tujuan yang di-replay di bawah.
      if (t.tipe === 'tukar') {
        if (!(angka(t.jumlahTujuan) > 0) || !(angka(t.hargaTujuan) > 0)) rusak()
        t.nilaiTujuan = rupiah(angka(t.jumlahTujuan) * angka(t.hargaTujuan))
        if (t.nilaiTujuan <= 0) rusak()
        const kt = keadaan.get(t.asetTujuanId)
        if (kt) {
          kt.jumlah = bulat8(kt.jumlah + angka(t.jumlahTujuan))
          kt.modalTotal += t.nilaiTujuan
        }
      }
    } else {
      rusak()
    }
    hasilTx.push(t)
  }

  const asetHasil = [...terdampak].map((id) => {
    const lama = asetPeta.get(id)
    const k = keadaan.get(id)
    return {
      ...lama, jumlah: k.jumlah, modalTotal: k.jumlah > 0 ? k.modalTotal : 0,
      hargaSekarang: lama.hargaSekarang, version: (lama.version || 0) + 1,
    }
  })
  const samaTx = (a, b) => [
    'jumlahSatuan', 'hargaPerSatuan', 'nilaiTransaksi', 'jumlahTujuan',
    'hargaTujuan', 'nilaiTujuan', 'fee', 'modalTerlepas',
    'untungRugiTerealisasi', 'akunId', 'tanggal',
  ].every((f) => (a[f] ?? null) === (b[f] ?? null))
  const lamaPeta = new Map((transaksiList || []).map((t) => [t.id, t]))
  const transaksiBerubah = hasilTx.filter((t) =>
    t.id === targetId || !samaTx(t, lamaPeta.get(t.id) || {}))

  const tunai = []
  for (const t of hasilTx) {
    tunai.push(...barisTunaiInvestasi(
      t, asetPeta.get(t.asetId) || aset, asetPeta.get(t.asetTujuanId) || asetTujuan))
  }

  // Saldo hanya bergerak perubahan dampak tunai target (lihat kepala).
  const deltaLama = tunaiDeltaInvestasi(targetLama)
  const deltaBaru = aksi === 'hapus' ? 0 : tunaiDeltaInvestasi(target)
  const penyesuaian = new Map()
  const tambahDelta = (akunId, delta) => {
    if (akunId && delta) penyesuaian.set(akunId, (penyesuaian.get(akunId) || 0) + delta)
  }
  tambahDelta(targetLama.akunId, -deltaLama)
  if (aksi === 'edit') tambahDelta(target.akunId, deltaBaru)

  return {
    aksi, targetLama, target: aksi === 'edit' ? target : null,
    asetTerdampak: asetHasil,
    transaksiReplay: hasilTx,
    transaksiBerubah,
    transaksiDihapus: aksi === 'hapus' ? targetLama : null,
    tunai,
    penyesuaianAkun: [...penyesuaian].filter(([, d]) => d)
      .map(([akunId, delta]) => ({ akunId, delta })),
  }
}

// Edit metadata aset (nama/jenis/satuan) / hapus aset. Hapus hanya bila
// tidak ada transaksi aktif yang menyentuh aset (sebagai asal/tujuan).
export function koreksiAsetInvestasi({ asetList, transaksiList, asetId, aksi, perubahan = {} }) {
  const aset = (asetList || []).find((a) => a.id === asetId && !a.deleted)
  if (!aset) throw new Error('tidak-ditemukan')
  if (aksi === 'hapus') {
    const ada = (transaksiList || []).some((t) =>
      t && !t.deleted && (t.asetId === asetId || t.asetTujuanId === asetId))
    if (ada) throw new Error('aset-masih-punya-transaksi')
    return { aksi, asetLama: aset, aset: null }
  }
  if (aksi !== 'edit') throw new Error('aksi-tidak-valid')
  const nama = String(perubahan.nama ?? aset.nama).trim()
  const jenis = perubahan.jenis ?? aset.jenis
  const satuan = perubahan.satuan ?? aset.satuan
  if (nama.length < 1 || nama.length > 60) throw new Error('nama-tidak-valid')
  if (!JENIS_INVESTASI.includes(jenis)) throw new Error('jenis-tidak-valid')
  if (!SATUAN_INVESTASI.includes(satuan)) throw new Error('satuan-tidak-valid')
  return {
    aksi, asetLama: aset,
    aset: { ...aset, nama, jenis, satuan, version: (aset.version || 0) + 1 },
  }
}
