/**
 * profilStruk.js — Registry profil penerbit dokumen keuangan.
 *
 * Pola mengikuti invoice2data: satu profil per penerbit, banyak regex per field,
 * ditambah daftar frasa yang HARUS diabaikan saat mencari nominal.
 * Semua fungsi murni → diuji di Node tanpa canvas.
 *
 * Catatan penerapan (menyimpang dari rancangan audit di dua titik):
 *  1. kenaliProfil() dipanggil pada teks MENTAH (sebelum dibersihkan) —
 *     sinyal profil justru hidup di baris yang dibuang pembersih
 *     ("Rincian Pesanan", "SPX Standard"). Pada teks bersih, Shopee hanya
 *     tersisa skor 1 ("No. Pesanan") dan seri dengan m-banking (SeaBank).
 *  2. cariBarangEcommerce() adalah tambahan di luar audit: cariBarang umum
 *     melewatkan nama produk Shopee (nama ada 2 baris di atas harga, dan
 *     baris harga sendiri jadi barang "Rp Rp"). Ekstraktor ini membaca
 *     nama+varian dari baris di atas baris harga.
 */

import { parseAngkaID } from './strukMeta.js'

export const PROFIL = [
  {
    id: 'shopee',
    nama: 'Shopee',
    jenis: 'ecommerce',
    deteksi: [/rincian pesanan/i, /no\.?\s*pesanan/i, /spx\s*standard/i, /shopee/i, /spaylater/i],
    kunciTotal: [
      /total pesanan/i,
      /total pembayaran/i,
      /total yang dibayar/i,
      /jumlah yang dibayar/i,
    ],
    frasaBukanTotal: [
      /hemat/i, /dengan vip/i, /voucher/i, /diskon/i, /cashback/i, /koin/i,
      /gratis ongkir/i, /subtotal/i, /ongkos kirim/i, /biaya layanan/i,
      /biaya penanganan/i, /asuransi/i, /total harga \(\d+ barang\)/i,
    ],
    polaReferensi: /no\.?\s*pesanan\s*[:-]?\s*([A-Z0-9]{10,})/i,
    polaMetodeBayar: /metode pembayaran\s*[:-]?\s*(.+)/i,
    polaBadgeToko: /^(star\+?|mall|premium|preferred|power ?shop)\s+(.{2,40})$/i,
    kategoriDefault: 'Belanja Online',
  },
  {
    id: 'tokopedia',
    nama: 'Tokopedia',
    jenis: 'ecommerce',
    deteksi: [/tokopedia/i, /invoice:\s*inv\//i, /gosend/i, /tokocabang/i],
    kunciTotal: [/total bayar/i, /total belanja/i, /total tagihan/i, /total pembayaran/i],
    frasaBukanTotal: [/subtotal/i, /diskon/i, /cashback/i, /ongkos kirim/i, /biaya layanan/i, /hemat/i],
    polaReferensi: /invoice\s*[:-]?\s*([A-Z0-9/.-]{10,})/i,
    polaMetodeBayar: /metode pembayaran\s*[:-]?\s*(.+)/i,
    kategoriDefault: 'Belanja Online',
  },
  {
    id: 'tiktokshop',
    nama: 'TikTok Shop',
    jenis: 'ecommerce',
    deteksi: [/tiktok shop/i, /pesanan saya/i, /id pesanan/i],
    kunciTotal: [/total pesanan/i, /total pembayaran/i, /dibayar/i],
    frasaBukanTotal: [/subtotal/i, /diskon/i, /voucher/i, /hemat/i, /ongkir/i],
    polaReferensi: /id pesanan\s*[:-]?\s*([A-Z0-9]{10,})/i,
    polaMetodeBayar: /(metode pembayaran|dibayar dengan)\s*[:-]?\s*(.+)/i,
    kategoriDefault: 'Belanja Online',
  },
  {
    id: 'ojol',
    nama: 'Gojek / Grab',
    jenis: 'transport',
    deteksi: [/gojek/i, /gocar|goride|gofood|gosend/i, /grab(car|bike|food|express)?/i],
    kunciTotal: [/total pembayaran/i, /total biaya/i, /total/i],
    frasaBukanTotal: [/diskon/i, /promo/i, /voucher/i, /biaya jasa aplikasi/i, /hemat/i],
    polaReferensi: /(no\.?\s*(pesanan|order)|order id)\s*[:-]?\s*([A-Z0-9-]{8,})/i,
    polaMetodeBayar: /(gopay|ovo|dana|grabpay|tunai|cash)/i,
    kategoriDefault: 'Transportasi',
  },
  {
    id: 'mbanking',
    nama: 'Mobile Banking / E-Wallet',
    jenis: 'transfer',
    deteksi: [
      /transaksi berhasil/i, /transfer berhasil/i, /pembayaran berhasil/i,
      /bca|mandiri|bri|bni|permata|seabank|jago|blu|jenius|livin|brimo/i,
      /gopay|ovo|dana|shopeepay|linkaja|qris/i,
    ],
    kunciTotal: [/nominal/i, /jumlah transfer/i, /total/i, /jumlah/i],
    frasaBukanTotal: [/biaya admin/i, /saldo/i, /sisa saldo/i, /biaya transaksi/i],
    polaReferensi: /(no\.?\s*(ref(erensi)?|transaksi)|ref)\s*[:-]?\s*([A-Z0-9]{6,})/i,
    polaMetodeBayar: null,
    kategoriDefault: 'Transfer',
  },
]

/** @returns {{profil:object|null, skor:number}} */
export function kenaliProfil(teks) {
  const t = String(teks || '')
  let terbaik = null
  let skorTerbaik = 0
  for (const p of PROFIL) {
    const skor = p.deteksi.reduce((n, re) => n + (re.test(t) ? 1 : 0), 0)
    if (skor > skorTerbaik) { skorTerbaik = skor; terbaik = p }
  }
  return { profil: skorTerbaik >= 1 ? terbaik : null, skor: skorTerbaik }
}

/**
 * Bersihkan awalan sampah OCR dari sebuah baris nama produk/varian/toko.
 * Tesseract di layar e-commerce sering menyeret teks ikon/thumbnail ke
 * baris nama: 'Rs: "Kopi Venesia...' (teks thumbnail), '=  Giling Halus'
 * (tanda panah/pemisah), '"= 2  Giling Halus' (artefak kolom). Dua putaran:
 * buang awalan non-alfanumerik, lalu token pendek berakhir ':' ('Rs:').
 * Nama asli yang diawali angka ('7 Up') TIDAK disentuh — strip hanya
 * menyentuh awalan non-alfanumerik dan token huruf pendek + ':'.
 */
export function bersihkanNamaBaris(teks) {
  let n = String(teks || '')
  for (let k = 0; k < 2; k++) {
    n = n.replace(/^[^A-Za-z0-9]+/, '').replace(/^[A-Za-z]{1,3}:\s+/, '')
  }
  return n.replace(/[^A-Za-z0-9]+$/, '').trim()
}

/** Baris layak dipakai sebagai nama/varian: cukup huruf, atau angka+huruf. */
function barisLayakNama(t) {
  const huruf = (t.match(/[A-Za-z]/g) || []).length
  const angka = (t.match(/\d/g) || []).length
  return huruf >= 4 || (huruf >= 2 && angka > 0)
}

/** Nama toko pada layar e-commerce, mis. "Star Mulih Kopi" -> "Mulih Kopi". */
export function cariTokoEcommerce(teks, profil) {
  const baris = String(teks || '').split('\n').map((b) => b.trim())
  // Nota/invoice marketplace: label penjual eksplisit adalah sinyal terkuat,
  // dan sering sebaris dengan nama pembeli di kolom kiri.
  for (const b of baris) {
    const m = b.match(/nama\s+(?:penjual|toko)\s*[:-]\s*(.+)$/i) || b.match(/^(?:penjual|toko|merchant|seller)\s*[:-]\s*(.+)$/i)
    if (m) {
      const nama = bersihkanNamaBaris(m[1])
      if (nama.replace(/[^A-Za-z]/g, '').length >= 3) return nama
    }
  }
  const pola = profil?.polaBadgeToko || /^(star\+?|mall|premium|preferred|power ?shop)\s+(.{2,40})$/i
  for (const b of baris) {
    const m = b.replace(/^[^A-Za-z]+/, '').match(pola)
    if (m) return bersihkanNamaBaris(m[2].replace(/\s*live\s*sekarang.*$/i, '').replace(/\s*[›>→]\s*$/, ''))
  }
  // Cadangan (badge "Star" sering TIDAK terbaca OCR karena teks putih di
  // atas lencana merah): toko adalah baris teks bersih PERTAMA sebelum
  // baris harga pertama. Di layar Shopee urutannya selalu toko -> produk ->
  // varian -> harga. Baris sampah OCR ("117 m var ONE sill all 672",
  // "wee", "TA") gugur di aturan huruf/angka; baris alamat/telepon dan
  // judul "Rincian Pesanan" sudah dibuang kebisinganLayar sebelumnya.
  const idxHarga = baris.findIndex((b) => /rp\s*\d/i.test(b))
  if (idxHarga > 0) {
    for (let i = 0; i < idxHarga; i++) {
      const b = baris[i]
      if (b.length < 2 || b.length > 40) continue
      if (/rp/i.test(b) || /total|pesanan|pengiriman|alamat|metode|bantuan|hubungi|lihat|tokopedia|shopee|tiktok|invoice|diterbitkan|merupakan|bukti|partner|nomor|tanggal|status|waktu|^nama/i.test(b)) continue
      const huruf = (b.match(/[A-Za-z]/g) || []).length
      const angka = (b.match(/\d/g) || []).length
      if (huruf >= 4 && angka <= 2) return bersihkanNamaBaris(b)
    }
  }
  return ''
}

/**
 * Nomor referensi dokumen (No. Pesanan / Invoice / No. Ref) untuk anti-duplikat.
 * Mengambil grup tangkap TERAKHIR — pola ojol/m-banking punya grup alternatif
 * di depan (mis. "(pesanan|order)") sehingga grup 1 bukan nomornya.
 */
export function cariReferensi(teks, profil) {
  if (!profil?.polaReferensi) return ''
  const m = String(teks || '').match(profil.polaReferensi)
  if (!m) return ''
  return String(m[m.length - 1] || '').trim()
}

const BARIS_BUKAN_PRODUK =
  /total|hemat|diskon|voucher|cashback|koin|subtotal|ongkir|ongkos kirim|biaya|saldo|pesanan|pengiriman|alamat|metode|pembayaran|batalkan|hubungi|butuh bantuan|lihat semua|garansi|100\s*%|\+\d{2,}|\b08\d{7,}/i

/**
 * Barang pada layar pesanan e-commerce: nama produk ada di 1-2 baris di atas
 * baris harga ("Kopi Venesia ... / Giling Halus x1 / Rp21.780 Rp19.602").
 * Mengembalikan item { nama, varian, qty, harga } — harga = angka TERAKHIR
 * pada baris harga (angka pertama yang lebih besar adalah harga coret).
 * Baris total/hemat/diskon dilewati; baris harga itu sendiri tidak pernah
 * jadi barang (cariBarang umum salah di sini: "Rp Rp").
 */
export function cariBarangEcommerce(teks, profil, toko = '') {
  const baris = String(teks || '')
    .split('\n')
    .map((b) => b.trim())
    .filter(Boolean)
  const hasil = []
  const polaBadge = profil?.polaBadgeToko || /^(star\+?|mall|premium|preferred)\s+/i

  // Tabel nota/invoice: header "No. Produk Variasi Harga Produk Kuantitas
  // Subtotal", nama produk di kolom kiri dan terpotong dua baris, kolom
  // harga/qty di kanan sering garbled. Ambil kolom kiri sebelum jeda besar.
  const idxHeader = baris.findIndex((b) => /produk/i.test(b) && /variasi|kuantitas|qty/i.test(b) && /harga|subtotal/i.test(b))
  if (idxHeader >= 0) {
    const bagianNama = []
    for (let i = idxHeader + 1; i < baris.length && bagianNama.length < 3; i++) {
      const b = baris[i]
      if (/^subtotal|^total/i.test(b)) break
      const kiri = (b.split(/\s{2,}/).map((x) => x.replace(/^[^A-Za-z0-9]+/, '').replace(/^\d{1,2}\s+/, '').trim()).find((x) => barisLayakNama(x)) || '')
      if (barisLayakNama(kiri) && !BARIS_BUKAN_PRODUK.test(kiri)) bagianNama.push(kiri)
    }
    if (bagianNama.length) {
      let nama = bagianNama.join(' ')
      // Kata terpotong di akhir baris tabel: "... Lama A" + "roma Natural".
      nama = nama.replace(/\b([A-Z]) ([a-z]{2,})\b/, '$1$2')
      nama = bersihkanNamaBaris(nama.replace(/\b30mi\b/i, '30ml'))
      const qtyTotal = String(teks || '').match(/total kuantitas[^\d]*(\d{1,2})\s*produk/i)
      if (nama.length >= 4) return [{ nama, varian: '', qty: qtyTotal ? Number(qtyTotal[1]) : 1, harga: null }]
    }
  }

  for (let i = 0; i < baris.length; i++) {
    const b = baris[i]
    if (!/rp\s*[\d]/i.test(b)) continue
    const angka = [...b.matchAll(/(\d[\d.,]{2,})/g)]
      .map((m) => parseAngkaID(m[1]))
      .filter((n) => Number.isFinite(n) && n >= 1000)
    if (!angka.length) continue
    if (BARIS_BUKAN_PRODUK.test(b)) continue

    // Nama bisa menempel di baris harga yang sama ("Kopi ... Rp19.602").
    // Syarat ketat: minimal 6 huruf + ada spasi — awalan sampah OCR di
    // baris harga ("Nek", "TA") tidak boleh jadi nama produk.
    const sebelumRp = bersihkanNamaBaris(b.split(/rp\s*[\d]/i)[0])
    let nama = ''
    let varian = ''
    if (sebelumRp.length >= 6 && /\s/.test(sebelumRp) && !BARIS_BUKAN_PRODUK.test(sebelumRp) && !polaBadge.test(sebelumRp)) {
      nama = sebelumRp
    } else {
      // Kumpulkan maks. 2 baris LAYAK di atas (paling atas = nama, bawahnya
      // = varian). Baris sampah OCR satu kata ("wee", "Nek", "TA") dilewati
      // tanpa memakan jatah — jadi jendela pandang sampai 4 baris ke atas.
      const atas = []
      for (let j = i - 1; j >= Math.max(0, i - 4) && atas.length < 2; j--) {
        const t = baris[j]
        if (/rp\s*\d/i.test(t)) break
        if (BARIS_BUKAN_PRODUK.test(t)) continue
        if (polaBadge.test(t)) continue
        // Baris nama toko (tanpa badge terbaca) bukan nama produk:
        // tanpa ini toko jadi "nama" dan produk turun jadi varian.
        if (toko && bersihkanNamaBaris(t).toLowerCase() === toko.trim().toLowerCase()) continue
        if (!barisLayakNama(t)) continue
        atas.unshift(bersihkanNamaBaris(t))
      }
      if (atas.length >= 2) {
        nama = atas[0]
        varian = atas[1]
      } else if (atas.length === 1) {
        nama = atas[0]
      }
    }
    if (!nama || nama.length < 2 || nama.length > 60) continue

    const qtyCocok = `${varian} ${nama}`.match(/\bx\s*(\d{1,2})\b/i)
    const qty = qtyCocok ? Number(qtyCocok[1]) : null
    // Varian sering diawali angka sampah OCR ("2  Giling Halus") — buang
    // angka berdiri sendiri di depannya. Nama TIDAK diperlakukan sama
    // ("7 Up" adalah nama sah).
    const varianBersih = varian.replace(/^\d{1,2}\s+/, '').replace(/\s*x\s*\d{1,2}\s*$/i, '').trim()
    const namaBersih = nama.replace(/\s*\.{3,}\s*$/, '').replace(/\s+\S+$/, (m) => (/\.{3,}/.test(nama) ? '' : m)).trim()
    const namaTampil = varianBersih ? `${namaBersih} (${varianBersih})` : namaBersih
    hasil.push({ nama: namaTampil, varian: varianBersih, qty, harga: angka[angka.length - 1] })
    if (hasil.length >= 12) break
  }
  return hasil
}
