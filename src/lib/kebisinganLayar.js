/**
 * kebisinganLayar.js — Membuang baris yang berasal dari antarmuka sistem/aplikasi,
 * bukan dari isi struk. Dijalankan SEBELUM parser nominal.
 *
 * Konteks: tangkapan layar pesanan e-commerce (mis. Shopee "Rincian Pesanan")
 * memuat status bar ponsel, tombol UI, alamat penerima, dan nama kurir — semua
 * itu bukan isi struk dan mencemari cariBarang/cariMerchant (terbukti di
 * fixture Shopee: "Yozep Bakti" jadi barang pertama, nomor HP kebaca jadi
 * qty 62 / harga 3.184).
 *
 * Berbeda dari rancangan audit: baris yang memuat nomor telepon dibuang
 * SELURUHNYA (bukan cuma nomornya), karena nama penerima yang tersisa
 * ("Yozep Bakti") tetap mencemari daftar barang. Baris kurir dan alamat
 * juga dibuang — keduanya bukan barang. Semua fungsi murni, diuji di Node.
 */

const POLA_STATUS_BAR = [
  /^\s*\d{1,2}[:.]\d{2}\s*(am|pm)?\b.*\b\d{1,3}\s*%/i, // "23:45 ... 84%"
  /\b\d+([.,]\d+)?\s*(kb|mb|gb)\/s\b/i, // "42.3 KB/s"
  /^\s*\d{1,3}\s*%\s*$/, // baterai sendirian
  /\b(lte|4g|5g|volte|wifi|wi-fi)\b/i,
]

// Label/tombol UI yang berdiri sendiri (satu baris penuh).
const POLA_TOMBOL_UI = [
  /^(salin|lihat|lihat semua|lihat lebih sedikit|selengkapnya|kembali|tutup|bagikan|chat)$/i,
  /^(hubungi penjual|customer service.*|butuh bantuan\??|pusat bantuan)$/i,
  /^(batalkan pesanan|ajukan pengembalian|beli lagi|nilai|ulas sekarang)$/i,
  /^(info pengiriman|alamat pengiriman|rincian pesanan|detail pesanan)$/i,
  /^(lacak|lacak paket|atur pengiriman)$/i,
]

// Awal bagian rekomendasi ("Kamu Mungkin Juga Suka") — semua yang di
// bawahnya BUKAN pesanan (produk lain + harga lain) dan harus dibuang.
const POLA_REKOMENDASI = /kamu mungkin juga suka/i

// Frasa aksi yang boleh muncul di tengah baris ("Batalkan Pesanan Hubungi
// Penjual") — bukan cuma sebagai baris penuh.
const POLA_AKSI_UI = [
  /batalkan pesanan/i,
  /ajukan pengembalian/i,
  /hubungi penjual/i,
  /customer service/i,
  /butuh bantuan/i,
  /lihat semua/i,
]

// Nama kurir/ekspedisi — tidak pernah jadi nama barang.
const POLA_KURIR = [
  /\bspx\b/i,
  /\bjne\b/i,
  /\bj&t\b/i,
  /anteraja/i,
  /sicepat/i,
  /ninja\s*(xpress|express)?/i,
  /gosend/i,
  /grabexpress/i,
  /pos indonesia/i,
  /\bpaxel\b/i,
  /\brpx\b/i,
  /sap\s*express/i,
  /\bwahana\b/i,
]

// Penanda baris alamat penerima (bukan nama toko/barang).
const POLA_ALAMAT = [
  /\bRT\.?\s*\d/i,
  /\bRW\.?\s*\d/i,
  /\bBlok\b/i,
  /perumahan/i,
  /\bJl\.?\s/i,
  /\bJalan\b/i,
  /\bKel\.?\s/i,
  /\bKec\.?\s/i,
]

/** Nomor telepon Indonesia dalam berbagai format. */
const POLA_TELEPON = /(\(\+62\)|\+62|\b08)\s?\d{2,4}[- ]?\d{3,4}[- ]?\d{3,4}/

export function bersihkanKebisinganLayar(teks) {
  const baris = String(teks || '').split('\n')
  const bersih = []
  const dibuang = []

  for (const b of baris) {
    const t = b.trim()
    if (!t) continue
    // Rekomendasi produk: berhenti di sini, sisanya bukan pesanan.
    if (POLA_REKOMENDASI.test(t)) { dibuang.push(t); break }
    if (POLA_STATUS_BAR.some((p) => p.test(t))) { dibuang.push(t); continue }
    if (POLA_TOMBOL_UI.some((p) => p.test(t))) { dibuang.push(t); continue }
    if (POLA_AKSI_UI.some((p) => p.test(t))) { dibuang.push(t); continue }
    if (POLA_KURIR.some((p) => p.test(t))) { dibuang.push(t); continue }
    if (POLA_ALAMAT.some((p) => p.test(t))) { dibuang.push(t); continue }
    // Baris alamat/telepon: buang SELURUH baris. Nama penerima yang tersisa
    // ("Yozep Bakti") tetap akan dibaca cariBarang sebagai barang.
    // Kode negara (+62) saja sudah cukup menandai baris telepon — OCR
    // sering salah baca digit ekornya ("0050" -> "UU5U") sehingga pola
    // digit murni gagal, tapi "+62"-nya hampir selalu terbaca.
    if (/\(\+62\)|\+62/.test(t)) { dibuang.push(t); continue }
    if (POLA_TELEPON.test(t)) { dibuang.push(t); continue }
    bersih.push(t)
  }

  return { teks: bersih.join('\n'), dibuang }
}
