// Rincian item utang/piutang/cicilan: daftar item penyusun total
// (mis. tagihan Spaylater: BNPL + Installment). Disimpan sebagai array
// JSON di baris utang; total rincian dicek terhadap total utang.
export function normalisasiRincian(rincian) {
  if (!Array.isArray(rincian)) return []
  return rincian.slice(0, 50).map((r) => {
    const item = {
      nama: String(r?.nama || '').trim().slice(0, 150),
      nominal: Math.max(0, Math.round(Number(r?.nominal) || 0)),
      kelompok: String(r?.kelompok || '').trim().slice(0, 50),
      tenor: String(r?.tenor || '').trim().slice(0, 20),
      status: String(r?.status || '').trim().slice(0, 50),
    }
    // Installment: total harga produk + tenor, nominal per cicilan turunan.
    const totalInstallment = Math.max(0, Math.round(Number(r?.totalInstallment) || 0))
    const t = parseTenor(item.tenor)
    if (totalInstallment > 0 && t) {
      item.totalInstallment = totalInstallment
      item.nominal = nominalCicilan(totalInstallment, t.total, t.ke)
    }
    return item
  }).filter((r) => r.nama && r.nominal > 0)
}

export const totalRincian = (rincian) =>
  normalisasiRincian(rincian).reduce((s, r) => s + r.nominal, 0)

// Kelompok berurutan kemunculan pertama, item di dalam kelompok urut simpan.
export function kelompokRincian(rincian) {
  const grup = []
  for (const r of normalisasiRincian(rincian)) {
    const nama = r.kelompok || ''
    let g = grup.find((x) => x.nama === nama)
    if (!g) { g = { nama, items: [], subtotal: 0 }; grup.push(g) }
    g.items.push(r)
    g.subtotal += r.nominal
  }
  return grup
}

// --- Lanjutan Installment otomatis (Boss 28 Des 2026) ---
// Item Installment 2/3 bulan depan jadi 3/3 sampai full lalu berhenti.
// BNPL tanpa tenor tidak ada lanjutan. Jatuh tempo = identitas tagihan:
// lanjutan masuk utang pihak sama yang jatuh temponya persis bulan depan;
// beda jatuh tempo = tagihan beda, buat utang baru. Anti-dobel per
// nama+tenor di utang tujuan.

export function parseTenor(tenor) {
  const m = String(tenor || '').match(/(\d+)\s*\/\s*(\d+)/)
  if (!m) return null
  const ke = Number(m[1]); const total = Number(m[2])
  return ke >= 1 && total >= 1 && ke <= total ? { ke, total } : null
}

// Bagi total installment: cicilan awal floor, terakhir sisa pembulatan.
// Contoh Boss: 153.200 / 6 = 25.533 x5, terakhir 25.535.
export function nominalCicilan(totalInstallment, tenorTotal, ke) {
  const total = Math.max(0, Math.round(Number(totalInstallment) || 0))
  const n = Math.max(1, Math.round(Number(tenorTotal) || 1))
  const dasar = Math.floor(total / n)
  return ke >= n ? total - dasar * (n - 1) : dasar
}

export const isInstallment = (r) =>
  /install|cicilan/i.test(r?.kelompok || '') && Boolean(parseTenor(r?.tenor))

export function itemLanjutan(r) {
  if (!isInstallment(r)) return null
  const { ke, total } = parseTenor(r.tenor)
  if (ke >= total) return null
  const next = { ...r, tenor: `${ke + 1}/${total}`, status: '' }
  next.nominal = r.totalInstallment
    ? nominalCicilan(r.totalInstallment, total, ke + 1)
    : r.nominal
  return next
}

// Tanggal sama bulan depan, hari dijepit ke akhir bulan (31 Jan -> 28 Feb).
export function jatuhTempoBulanDepan(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  const tahun = Number(m[1]); const bulan = Number(m[2]); const hari = Number(m[3])
  const t2 = bulan === 12 ? tahun + 1 : tahun
  const b2 = bulan === 12 ? 1 : bulan + 1
  const hariMaks = new Date(Date.UTC(t2, b2, 0)).getUTCDate()
  const pad = (n) => String(n).padStart(2, '0')
  return `${t2}-${pad(b2)}-${pad(Math.min(hari, hariMaks))}`
}

const kunciItem = (r) => `${r.nama.trim().toLowerCase()}|${parseTenor(r.tenor)?.ke}/${parseTenor(r.tenor)?.total}`

// Rencana rantai lanjutan sampai semua tenor full (Boss 29 Des 2026:
// bug fatal Feb naik dobel 51.066 + rantai berhenti di 3/6).
// Tiap bulan: cek tagihan existing jatuh tempo sama dulu.
// - Item masuk rincian existing TANPA menambah total bila total existing
//   sudah mencakupnya; total hanya naik sebesar kekurangan rincian
//   terhadap total existing: totalBaru = max(totalExisting, totalRincian).
// - Penyembuhan data rusak: item lanjutan sudah ada tapi selisih
//   total-rincian persis sebesar nominal item itu (tanda total pernah
//   ditambah dobel) -> total diturunkan ke total rincian. Idempoten:
//   simpan ulang berikutnya selisih 0, tidak berubah lagi.
// - Rantai jalan terus Feb 3/6 -> Mar 4/6 -> ... -> full, walau bulan
//   tertentu sudah ada/tidak berubah. Anti-dobel nama+tenor per bulan.
// Hasil: array {tujuanId|null, utang} siap simpanUtang berurutan.
export function rencanaRantai(utang, semuaUtang) {
  const pihak = String(utang?.namaPihak || '').trim().toLowerCase()
  const sim = (semuaUtang || []).filter(Boolean).map((u) => ({ ...u }))
  const rencana = []
  let kini = utang
  for (let langkah = 0; langkah < 60; langkah++) {
    const lanjutan = normalisasiRincian(kini?.rincian).map(itemLanjutan).filter(Boolean)
    const tglDepan = jatuhTempoBulanDepan(kini?.tglJatuhTempo)
    if (!lanjutan.length || !tglDepan) break
    const tujuan = sim.find((u) =>
      !u.deleted && u.id !== kini.id
      && String(u.namaPihak || '').trim().toLowerCase() === pihak
      && (u.arah || 'utang') === (utang.arah || 'utang')
      && u.tglJatuhTempo === tglDepan)
    if (!tujuan) {
      const total = lanjutan.reduce((s, r) => s + r.nominal, 0)
      const baru = {
        namaPihak: utang.namaPihak, deskripsi: '', rincian: lanjutan,
        total, tipe: utang.tipe || 'Utang', arah: utang.arah || 'utang',
        cicilanPerBulan: 0, tglJatuhTempo: tglDepan, tglDiberikan: null,
      }
      rencana.push({ tujuanId: null, utang: baru })
      kini = { ...baru, id: `rantai-${tglDepan}`, sisa: total }
      sim.push(kini)
      continue
    }
    // Item existing diperkaya totalInstallment dari lanjutan bila belum
    // ada, supaya cicilan terakhir tetap nominal sisa pembulatan.
    const rincianLama = normalisasiRincian(tujuan.rincian)
    let berubah = false
    const rincian = rincianLama.map((r) => {
      const cocok = lanjutan.find((x) => kunciItem(x) === kunciItem(r))
      if (cocok?.totalInstallment && !r.totalInstallment) {
        berubah = true
        return { ...r, totalInstallment: cocok.totalInstallment }
      }
      return r
    })
    const sudah = new Set(rincian.map(kunciItem))
    const baru = lanjutan.filter((r) => !sudah.has(kunciItem(r)))
    const hadir = lanjutan.filter((r) => sudah.has(kunciItem(r)))
    const rincianAkhir = [...rincian, ...baru]
    const totalRincianAkhir = rincianAkhir.reduce((s, r) => s + r.nominal, 0)
    let totalExisting = Number(tujuan.total) || 0
    const selisih = totalExisting - rincianLama.reduce((s, r) => s + r.nominal, 0)
    const nominalHadir = hadir.reduce((s, r) => s + r.nominal, 0)
    if (nominalHadir > 0 && selisih === nominalHadir) totalExisting -= selisih
    const totalBaru = Math.max(totalExisting, totalRincianAkhir)
    if (baru.length || berubah || totalBaru !== (Number(tujuan.total) || 0)) {
      const hasil = {
        ...tujuan, rincian: rincianAkhir, total: totalBaru,
        sisaLama: tujuan.sisa, totalLama: tujuan.total,
      }
      rencana.push({ tujuanId: tujuan.id, utang: hasil })
      Object.assign(tujuan, hasil)
    }
    kini = tujuan
  }
  return rencana
}

// Satu bulan pertama saja (kompatibilitas pemanggil lama/tes).
export function rencanaLanjutan(utang, semuaUtang) {
  return rencanaRantai(utang, semuaUtang)[0] || null
}
