/**
 * kandidatNominal.js — Mengumpulkan SEMUA angka uang pada dokumen, memberi skor,
 * dan mengurutkannya. Keluaran dipakai dua kali:
 *   1. kandidat[0] mengisi field Nominal secara otomatis.
 *   2. seluruh daftar ditampilkan sebagai chip agar koreksi cukup satu ketukan.
 *
 * Perbedaan dari rancangan audit: labelKandidat() mengembalikan "Harga barang"
 * untuk baris yang hanya berisi harga ("Rp21.780 Rp19.602") — tanpa ini,
 * chip-nya berlabel angka itu sendiri dan membingungkan.
 */

import { parseAngkaID } from './ocrStruk.js'
import { t as tr } from './i18n.js'

// OCR sering salah baca titik pemisah ribuan sebagai "-": "Rp21-780".
// "-" diizinkan di dalam tangkapan angka — parseAngkaID sudah membuang
// semua karakter non-digit/non-pemisah, jadi "21-780" -> 21780.
const POLA_UANG = /rp\.?\s*([\d][\d.,\s-]{2,})/gi

const KUNCI_POSITIF = [
  { re: /total bayar/i, nilai: 65 },
  { re: /total pesanan/i, nilai: 60 },
  { re: /total pembayaran/i, nilai: 60 },
  { re: /total tagihan/i, nilai: 55 },
  { re: /total belanja/i, nilai: 55 },
  { re: /grand total/i, nilai: 55 },
  { re: /jumlah (yang )?dibayar/i, nilai: 50 },
  { re: /nominal/i, nilai: 40 },
  { re: /\btotal\b/i, nilai: 35 },
  { re: /\bbayar\b/i, nilai: 25 },
]

const KUNCI_NEGATIF = [
  { re: /hemat/i, nilai: -90 },
  { re: /\bvip\b/i, nilai: -40 },
  { re: /diskon|potongan/i, nilai: -70 },
  { re: /voucher|kupon/i, nilai: -70 },
  { re: /cashback|koin|poin/i, nilai: -70 },
  { re: /subtotal/i, nilai: -45 },
  { re: /ongkos kirim|ongkir/i, nilai: -40 },
  { re: /biaya (layanan|admin|penanganan|jasa)/i, nilai: -40 },
  { re: /asuransi/i, nilai: -40 },
  { re: /saldo/i, nilai: -50 },
  { re: /kembali(an)?/i, nilai: -30 },
]

// `kunci` = kunci kamus (chip tampil ke pengguna, ikut bahasa aktif);
// `label` teks tetap hanya untuk istilah yang sama di ID & EN.
const LABEL_SINGKAT = [
  { re: /hemat/i, kunci: 'ocr_label_hemat' },
  { re: /diskon|potongan/i, kunci: 'ocr_label_diskon' },
  { re: /voucher|kupon/i, label: 'Voucher' },
  { re: /cashback|koin|poin/i, label: 'Cashback' },
  { re: /subtotal/i, label: 'Subtotal' },
  { re: /ongkos kirim|ongkir/i, kunci: 'ocr_label_ongkir' },
  { re: /biaya (layanan|admin|penanganan|jasa)/i, kunci: 'ocr_label_biaya' },
  { re: /asuransi/i, kunci: 'ocr_label_asuransi' },
  { re: /saldo/i, kunci: 'saldo' },
  { re: /kembali(an)?/i, kunci: 'ocr_label_kembalian' },
  { re: /total bayar/i, kunci: 'ocr_label_total_bayar' },
  { re: /total pesanan/i, kunci: 'ocr_label_total_pesanan' },
  { re: /total pembayaran/i, kunci: 'ocr_label_total_pembayaran' },
  { re: /total tagihan/i, kunci: 'ocr_label_total_tagihan' },
  { re: /total belanja/i, kunci: 'ocr_label_total_belanja' },
  { re: /grand total/i, label: 'Grand Total' },
  { re: /jumlah (yang )?dibayar/i, kunci: 'ocr_label_dibayar' },
  { re: /nominal/i, kunci: 'nominal' },
  { re: /\btotal\b/i, kunci: 'total' },
  { re: /\bbayar\b/i, kunci: 'bayar' },
]

function labelKandidat(baris) {
  const m = baris.match(/^([^:]{2,40}):/)
  if (m) return m[1].trim()
  // Baris yang hanya berisi harga (tanpa label) -> "Harga barang".
  // Awalan sampah OCR di baris harga ("TA", "Nek") ikut dibuang dari
  // hitungan: sisa <= 3 huruf dianggap bukan label.
  const sisaHuruf = baris.replace(/rp\.?\s*[\d][\d.,\s-]*/gi, '').replace(/[^A-Za-z]/g, '')
  if (sisaHuruf.length <= 3) return tr('ocr_label_harga_barang')
  // Label singkat dari kata kunci — bukan seluruh baris (chip jadi panjang).
  for (const k of LABEL_SINGKAT) {
    if (k.re.test(baris)) return k.kunci ? tr(k.kunci) : k.label
  }
  return baris.slice(0, 40).trim()
}

/**
 * @param {string} teks teks struk yang SUDAH dibersihkan
 * @param {object|null} profil hasil kenaliProfil()
 * @returns {Array<{nilai:number,label:string,baris:string,skor:number,coret:boolean}>}
 */
export function kumpulkanKandidatNominal(teks, profil = null) {
  const baris = String(teks || '').split('\n')
  const keluar = []

  baris.forEach((b, idx) => {
    const cocok = [...b.matchAll(POLA_UANG)]
    if (!cocok.length) return

    // Dua harga pada satu baris -> yang KIRI dan lebih besar adalah harga coret.
    const nilaiBaris = cocok.map((m) => parseAngkaID(m[1]))
    const adaCoret = nilaiBaris.length >= 2 && nilaiBaris[0] > nilaiBaris[nilaiBaris.length - 1]

    cocok.forEach((m, i) => {
      const nilai = parseAngkaID(m[1])
      if (!Number.isFinite(nilai) || nilai < 100) return

      let skor = 0
      const konteks = `${baris[idx - 1] || ''} ${b}`

      for (const k of KUNCI_POSITIF) if (k.re.test(konteks)) skor += k.nilai
      for (const k of KUNCI_NEGATIF) if (k.re.test(b)) skor += k.nilai

      if (profil) {
        if (profil.kunciTotal.some((re) => re.test(konteks))) skor += 40
        if (profil.frasaBukanTotal.some((re) => re.test(b))) skor -= 60
      }

      if (nilai < 1000) skor -= 50 // nominal terpotong crop, mis. Rp323.42
      const coret = adaCoret && i < cocok.length - 1
      if (coret) skor -= 80

      // Angka di bagian bawah dokumen sedikit lebih mungkin menjadi total.
      skor += Math.round((idx / Math.max(1, baris.length)) * 8)

      keluar.push({ nilai, label: labelKandidat(b), baris: b, skor, coret })
    })
  })

  // Buang duplikat nilai, simpan skor tertinggi.
  const peta = new Map()
  for (const k of keluar) {
    const lama = peta.get(k.nilai)
    if (!lama || k.skor > lama.skor) peta.set(k.nilai, k)
  }

  return [...peta.values()].sort((a, b) => b.skor - a.skor || b.nilai - a.nilai)
}

export function pilihTotal(teks, profil = null) {
  const kandidat = kumpulkanKandidatNominal(teks, profil)
  return {
    nilai: kandidat[0]?.nilai ?? 0,
    keyakinan: kandidat.length
      ? Math.max(0, Math.min(1, (kandidat[0].skor + 60) / 140))
      : 0,
    kandidat: kandidat.slice(0, 5),
  }
}
