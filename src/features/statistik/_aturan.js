// ============================================================================
// INSIGHT DESKRIPTIF DETERMINISTIK
// ----------------------------------------------------------------------------
// Kartu Analisis hanya melaporkan apa yang tercatat: angka, perubahan, dan
// definisinya. Tidak ada vonis sehat/boros, patokan bertabrakan, skor, atau
// saran aset/produk. Edukasi, bukan nasihat keuangan personal.
// Semua teks lewat kamus i18n (argument `tr`).
// ============================================================================
import { parseTanggalIsoAman, tanggalTampil } from '../../lib/format.js'

// Hitung persen perubahan periode dengan penyebut absolut agar perbaikan
// dari nilai negatif (mis. saldo -1jt -> +500rb) tampil positif (+150%).
export function hitungPersenPerubahan(baru, lama, ada = true) {
  if (!ada) return null
  const b = Number(baru) || 0
  const l = Number(lama) || 0
  if (l === 0) return b === 0 ? 0 : null
  return Math.round(((b - l) / Math.abs(l)) * 100)
}

export function aturanAnalitik({ mode, ringkas, tren, jumlahHariBulan, bulan, tahun, tr = (k) => k }) {
  const saran = []
  const periode =
    mode === 'bulanan'
      ? tr('analisis_periode_bulan', {
          bulan: tr(`bulan_${String(bulan + 1).padStart(2, '0')}`),
          tahun,
        })
      : tr('analisis_periode_tahun', { tahun })

  const R = (level, judul, detail) => saran.push({ level, judul, detail })
  const rp = (n) => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`
  const arus = ringkas.arus || null

  if (!ringkas.jmlTransaksi) {
    R('info', tr('analisis_belum_transaksi', { periode }), tr('analisis_belum_transaksi_detail'))
    return saran
  }

  // 1) Selisih tercatat periode ini, apa adanya.
  if (ringkas.saldo < 0) {
    R('info', tr('analisis_saldo_minus', { periode, nominal: rp(Math.abs(ringkas.saldo)) }),
      tr('analisis_saldo_minus_detail', { masuk: rp(ringkas.in_), keluar: rp(ringkas.out) }))
  } else if (ringkas.saldo === 0 && ringkas.out > 0) {
    R('info', tr('analisis_impas', { periode }), tr('analisis_impas_detail'))
  } else if (ringkas.saldo > 0) {
    R('info', tr('analisis_saldo_positif', { periode, nominal: rp(ringkas.saldo) }),
      tr('analisis_saldo_positif_detail', { masuk: rp(ringkas.in_), keluar: rp(ringkas.out) }))
  }

  // 2) Savings rate dengan definisi kelas arus (neraca di luar hitungan).
  if (arus && arus.pemasukan > 0) {
    const rasio = Math.round(((arus.pemasukan - arus.konsumsi - arus.biaya) / arus.pemasukan) * 100)
    R('info', tr('analisis_rasio_tercatat', { rasio }),
      tr('analisis_rasio_tercatat_detail', {
        pemasukan: rp(arus.pemasukan), konsumsi: rp(arus.konsumsi), biaya: rp(arus.biaya),
      }))
  }

  // 3) Pengeluaran dibanding periode sebelumnya.
  if (tren.ada && tren.out > 0) {
    const delta = Math.round(((ringkas.out - tren.out) / tren.out) * 100)
    if (delta !== 0) {
      R('info',
        tr(delta > 0 ? 'analisis_pengeluaran_naik' : 'analisis_pengeluaran_turun', { delta: Math.abs(delta) }),
        tr('analisis_pengeluaran_banding_detail', { sekarang: rp(ringkas.out), sebelumnya: rp(tren.out) }))
    }
  }

  // 4) Kategori pengeluaran terbesar dan porsinya.
  if (ringkas.out > 0 && ringkas.pengeluaran[0]) {
    const [top] = ringkas.pengeluaran
    const porsi = Math.round((top.total / ringkas.out) * 100)
    R('info', tr('analisis_kategori_terbesar', { kategori: top.nama, porsi }),
      tr('analisis_kategori_terbesar_detail', { nominal: rp(top.total), total: rp(ringkas.out) }))
  }

  // 5) Bulan berjalan: rata-rata harian hari berlalu + proyeksi aritmetik
  // berlabel perkiraan (laju yang sama sampai akhir bulan), bukan kepastian.
  const kini = new Date()
  const isBulanBerjalan = kini.getFullYear() === tahun && kini.getMonth() === bulan
  if (mode === 'bulanan' && jumlahHariBulan > 0 && ringkas.out > 0) {
    const hariBerlalu = isBulanBerjalan
      ? Math.max(1, Math.min(kini.getDate(), jumlahHariBulan))
      : jumlahHariBulan
    const rata = ringkas.out / hariBerlalu
    R('info', tr('analisis_rata_harian', { nominal: rp(rata), hari: hariBerlalu }),
      tr('analisis_rata_harian_detail', { total: rp(ringkas.out), hari: hariBerlalu }))
    if (isBulanBerjalan && hariBerlalu < jumlahHariBulan) {
      R('info', tr('analisis_proyeksi', { nominal: rp(rata * jumlahHariBulan) }),
        tr('analisis_proyeksi_detail', { laju: rp(rata), hari: hariBerlalu }))
    }
  }

  // 6) Hari pengeluaran tertinggi yang tercatat.
  const perHari = Object.entries(ringkas.harian || {}).filter(([, v]) => v.out > 0)
  if (perHari.length >= 3) {
    const puncak = perHari.reduce((a, b) => (b[1].out > a[1].out ? b : a))
    const tglPuncak = parseTanggalIsoAman(puncak[0])
    if (tglPuncak) {
      R('info', tr('analisis_puncak', { tanggal: tanggalTampil(puncak[0]) }),
        tr('analisis_puncak_detail', { nominal: rp(puncak[1].out) }))
    }
  }

  if (!saran.length) {
    R('info', tr('analisis_tanpa_pola'), tr('analisis_tanpa_pola_detail'))
  }
  return saran
}
