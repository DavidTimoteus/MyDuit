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

// Rencana lanjutan dari satu utang: {tujuanId|null, utang} siap simpanUtang,
// atau null bila tidak ada item yang berlanjut / semua sudah ada (anti-dobel).
export function rencanaLanjutan(utang, semuaUtang) {
  const lanjutan = normalisasiRincian(utang?.rincian).map(itemLanjutan).filter(Boolean)
  const tglDepan = jatuhTempoBulanDepan(utang?.tglJatuhTempo)
  if (!lanjutan.length || !tglDepan) return null
  const pihak = String(utang.namaPihak || '').trim().toLowerCase()
  const tujuan = (semuaUtang || []).find((u) =>
    u && !u.deleted && u.id !== utang.id
    && String(u.namaPihak || '').trim().toLowerCase() === pihak
    && (u.arah || 'utang') === (utang.arah || 'utang')
    && u.tglJatuhTempo === tglDepan)
  if (tujuan) {
    const sudah = new Set(normalisasiRincian(tujuan.rincian).map(kunciItem))
    const baru = lanjutan.filter((r) => !sudah.has(kunciItem(r)))
    if (!baru.length) return null
    const rincian = [...normalisasiRincian(tujuan.rincian), ...baru]
    const tambah = baru.reduce((s, r) => s + r.nominal, 0)
    return {
      tujuanId: tujuan.id,
      utang: {
        ...tujuan, rincian,
        total: (Number(tujuan.total) || 0) + tambah,
        sisaLama: tujuan.sisa, totalLama: tujuan.total,
      },
    }
  }
  const total = lanjutan.reduce((s, r) => s + r.nominal, 0)
  return {
    tujuanId: null,
    utang: {
      namaPihak: utang.namaPihak, deskripsi: '', rincian: lanjutan,
      total, tipe: utang.tipe || 'Utang', arah: utang.arah || 'utang',
      cicilanPerBulan: 0, tglJatuhTempo: tglDepan, tglDiberikan: null,
    },
  }
}
