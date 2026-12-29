// Logika jatuh tempo cicilan bulanan (murni, tanpa Firestore/React).
//
// Masalah lama: status tempo hanya melihat `terakhirBayar` (satu tanggal).
// Bayar 2× di bulan yang sama tidak bisa dibedakan dari bayar 1×, jadi bulan
// depan tetap ditagih padahal sudah dibayar di muka.
//
// Perbaikan: alokasikan riwayat pembayaran (`pembayaranUtang`) ke periode
// bulanan secara berurutan mulai bulan pembayaran pertama. Total terbayar
// dibagi cicilanPerBulan = jumlah periode yang sudah lunas; tempo berikutnya
// adalah periode pertama yang belum lunas. Contoh: bayar 2× cicilan di
// Desember -> Desember + Januari lunas -> tempo berikutnya Februari.
// Pembayaran parsial terakumulasi sebagai kredit menuju periode berikutnya,
// tunggakan tetap terdeteksi karena tempo berikutnya tidak melompat ke
// bulan berjalan, dan menghapus pembayaran otomatis memundurkan tempo
// (riwayat yang terhapus tidak dihitung).
//
// Tanpa riwayat pembayaran (data lama/demo), perilaku lama berbasis
// `terakhirBayar` dipertahankan persis.

function ymDariTanggal(d) {
  return d.getFullYear() * 12 + d.getMonth()
}

function tanggalDariYm(ym, hariTgl) {
  const year = Math.floor(ym / 12)
  const month = ((ym % 12) + 12) % 12
  let target = new Date(year, month, hariTgl)
  if (target.getMonth() !== month) {
    target = new Date(year, month + 1, 0)
  }
  return target
}

function isoDariYm(ym) {
  const year = Math.floor(ym / 12)
  const month = ((ym % 12) + 12) % 12
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

function pembayaranValid(pembayaran) {
  if (!Array.isArray(pembayaran)) return []
  return pembayaran
    .filter((p) => p && !p.deleted && Number(p.kredit ?? p.jumlah) > 0 && p.tanggal)
    .map((p) => ({ jumlah: Number(p.kredit ?? p.jumlah), tgl: new Date(`${p.tanggal}T00:00:00`) }))
    .filter((p) => !isNaN(p.tgl.getTime()))
    .sort((a, b) => a.tgl - b.tgl)
}

/** Opsi tempo dari dokumen utang (+ riwayat pembayaran bila sudah dimuat). */
export function opsiDariUtang(t) {
  if (!t) return {}
  return {
    cicilanPerBulan: Number(t.cicilanPerBulan) || 0,
    pembayaran: t._pembayaran || t.pembayaran || [],
  }
}

export function hitungJatuhTempoBulanan(iso, terakhirBayar, nowRef = new Date(), opsi = {}) {
  if (!iso) return null
  const tglRef = new Date(`${iso}T00:00:00`)
  if (isNaN(tglRef.getTime())) return null
  const hariTgl = tglRef.getDate()
  const now = new Date(nowRef)
  now.setHours(0, 0, 0, 0)
  const currentYm = ymDariTanggal(now)

  const cicilanPerBulan = Number(opsi?.cicilanPerBulan) || 0
  const pembayaran = pembayaranValid(opsi?.pembayaran)
  if (cicilanPerBulan > 0 && pembayaran.length > 0) {
    const totalBayar = pembayaran.reduce((s, p) => s + p.jumlah, 0)
    const periodeLunas = Math.floor(totalBayar / cicilanPerBulan)
    const kredit = totalBayar - periodeLunas * cicilanPerBulan
    const ymAwal = ymDariTanggal(pembayaran[0].tgl)
    // Periode pertama yang belum lunas. Bila belum ada satu periode penuh
    // yang terbayar, periode itu adalah bulan pembayaran pertama.
    const targetYm = ymAwal + periodeLunas
    return {
      target: tanggalDariYm(targetYm, hariTgl),
      sudahBayarBulanIni: targetYm > currentYm,
      periodeLunas,
      kredit,
      lunasSampai: periodeLunas > 0 ? isoDariYm(targetYm - 1) : null,
    }
  }

  let sudahBayarBulanIni = false
  let targetYear = now.getFullYear()
  let targetMonth = now.getMonth()

  if (terakhirBayar) {
    const tglBayar = new Date(`${terakhirBayar}T00:00:00`)
    if (!isNaN(tglBayar.getTime())) {
      sudahBayarBulanIni =
        tglBayar.getFullYear() === now.getFullYear() && tglBayar.getMonth() === now.getMonth()
      if (sudahBayarBulanIni) {
        targetMonth = now.getMonth() + 1
      } else {
        const nextAfterBayar = tglBayar.getFullYear() * 12 + tglBayar.getMonth() + 1
        if (nextAfterBayar < currentYm) {
          targetYear = Math.floor(nextAfterBayar / 12)
          targetMonth = nextAfterBayar % 12
        }
      }
    }
  } else {
    const refYm = ymDariTanggal(tglRef)
    if (refYm < currentYm) {
      targetYear = tglRef.getFullYear()
      targetMonth = tglRef.getMonth()
    }
  }

  const targetYm = targetYear * 12 + targetMonth
  return {
    target: tanggalDariYm(targetYm, hariTgl),
    sudahBayarBulanIni,
    periodeLunas: null,
    kredit: 0,
    lunasSampai: sudahBayarBulanIni ? isoDariYm(currentYm) : null,
  }
}

export function selisihHari(iso, tipe, terakhirBayar, nowRef = new Date(), opsi = {}) {
  if (!iso) return null
  const now = new Date(nowRef)
  now.setHours(0, 0, 0, 0)

  if (tipe === 'Cicilan') {
    const info = hitungJatuhTempoBulanan(iso, terakhirBayar, now, opsi)
    if (!info?.target) return null
    return Math.round((info.target - now) / 86400000)
  }

  const target = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(target.getTime())) return null
  return Math.round((target - now) / 86400000)
}

// Jenis satu baris daftar Utang untuk label yang jelas: arah piutang menang
// (uang akan kembali), lalu cicilan, sisanya utang biasa. Piutang yang
// dicicil tetap 'piutang' — komponen label menambahkan penanda cicilannya.
// Umur piutang dalam hari dari tanggal diberikan (ISO) ke hari ini.
// null bila tanggal kosong/rusak/masa depan — tampilan tidak mengarang umur.
export function umurPiutangHari(iso, nowRef = new Date()) {
  if (!iso || typeof iso !== 'string') return null
  const tgl = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(tgl.getTime())) return null
  const kini = new Date(nowRef.getFullYear(), nowRef.getMonth(), nowRef.getDate())
  const hari = Math.round((kini - tgl) / 86400000)
  return hari < 0 ? null : hari
}

export function jenisUtang(t) {
  if (t?.arah === 'piutang') return 'piutang'
  return t?.tipe === 'Cicilan' ? 'cicilan' : 'utang'
}

// Nominal yang jatuh tempo pada grup bulan itu: utang/piutang = sisa penuh,
// cicilan = pembayaran bulanan tempo itu (dibatasi sisa, cicilan terakhir
// bisa lebih kecil). Menjumlah sisa penuh cicilan menggelembungkan total grup.
export function nominalTempoGrup(t) {
  const sisa = Math.max(0, Number(t?.sisa) || 0)
  const perBulan = Number(t?.cicilanPerBulan) || 0
  return t?.tipe === 'Cicilan' && perBulan > 0 ? Math.min(perBulan, sisa) : sisa
}
