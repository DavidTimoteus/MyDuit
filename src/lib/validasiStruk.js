// validasiStruk.js — Validasi matematika struk hasil OCR.
//
// Sesudah OCR, jumlah item ber-harga ditambah pajak/layanan lalu dikurangi
// diskon/voucher dicocokkan terhadap total tercetak yang terbaca:
//   cocok        -> diam, tidak mengganggu.
//   selisih      -> hitungan melebihi total, atau aritmetika tercetak
//                   (subtotal ± penyesuaian) tidak menjumlah ke total:
//                   field ragu disorot, pengguna yang memutuskan simpan.
//   kurang       -> item terbaca belum menjumlah ke total; bisa jadi item
//                   tidak terbaca, jadi ini catatan jujur soal keterangan,
//                   BUKAN vonis bahwa totalnya salah.
//   tidak-bisa   -> data tidak cukup (total/item/penyesuaian tidak terbaca):
//                   diam, jangan mengarang vonis.
//
// Modul murni (tanpa canvas/Tesseract) supaya bisa diuji di Node.
// Nominal tidak pernah diubah di sini — fungsi ini hanya menilai.

import { barisStruk, parseAngkaID } from './strukMeta.js'

/** Toleransi pembulatan kasir (rupiah): selisih <= ini dianggap cocok. */
export const TOLERANSI_PEMBULATAN = 100

const KATA_POTONGAN = /[uvy]oucher|diskon|disc\b|promo|cashback|potongan|kupon|coupon|\bhemat\b/i
const KATA_PAJAK = /pajak|\bppn\b|\bpph\b|\btax\b/i
const KATA_BIAYA = /layanan|service|\bsvc\b|ongkir|ongkos kirim|biaya jasa|biaya admin/i
// Baris yang tidak pernah jadi penyesuaian: total akhir, uang tunai/kembali,
// dan rincian DPP/PPN (pajak yang sudah termasuk harga item — menambahkannya
// lagi akan menghitung pajak dua kali, mis. struk Indomaret).
const BARIS_ABAI = /\bdpp\b|grand ?total|total ?(bayar|belanja|tagihan|akhir|harga|transaksi|penjualan|netto)?\b|kembali|kembalian|change|tunai|cash\b|bayar|payment/i

/** Nominal terbesar yang wajar pada satu baris (>= Rp50), atau null. */
function nominalBaris(baris) {
  const angka = [...baris.matchAll(/-?\d[\d.,]*/g)]
    .map((m) => Math.abs(parseAngkaID(m[0])))
    .filter((n) => Number.isFinite(n) && n >= 50 && n < 1_000_000_000)
  return angka.length ? Math.max(...angka) : null
}

/**
 * Ekstrak subtotal + penyesuaian tercetak dari teks struk.
 * Baris identik TIDAK didedup: voucher per item memang berulang persis
 * (mis. dua kali "VOUCHER -1.500"); pengulangan kandidat OCR sudah
 * dibersihkan dedupBarisNgram sebelum teks sampai ke sini.
 * Kata penyesuaian tanpa nominal ditandai: vonis tidak boleh dijatuhkan
 * atas angka yang mungkin hanya tidak terbaca.
 */
export function ekstrakPenyesuaian(teks) {
  let subtotal = null
  const potongan = []
  const pajak = []
  const biaya = []
  let potonganTanpaNominal = false
  let tambahanTanpaNominal = false
  let jumlahItemTercetak = null
  for (const baris of barisStruk(teks)) {
    const item = baris.match(/total\s*(?:item|qty|kuantitas|barang|produk)\D{0,4}(\d{1,3})\b/i)
    if (item) jumlahItemTercetak = Number(item[1])
    if (/sub\s*total/i.test(baris)) {
      const n = nominalBaris(baris)
      if (n !== null && subtotal === null) subtotal = n
      continue
    }
    if (BARIS_ABAI.test(baris)) continue
    if (KATA_POTONGAN.test(baris)) {
      const n = nominalBaris(baris)
      if (n !== null) potongan.push(n)
      else potonganTanpaNominal = true
    } else if (KATA_BIAYA.test(baris) || KATA_PAJAK.test(baris)) {
      const n = nominalBaris(baris)
      if (n !== null) (KATA_BIAYA.test(baris) ? biaya : pajak).push(n)
      else tambahanTanpaNominal = true
    }
  }
  return { subtotal, potongan, pajak, biaya, potonganTanpaNominal, tambahanTanpaNominal, jumlahItemTercetak }
}

const unik = (daftar) => [...new Set(daftar)]

/**
 * Nilai aritmetika struk.
 * @param {{teks?: string, barang?: Array, total?: number}} masukan
 *   barang: hasil cariBarang() ({nama, qty, harga}); harga = total baris.
 * @returns {{status: string, hitung: number|null, total: number|null,
 *   selisih: number|null, toleransi: number, dasar: string|null,
 *   jumlahItem: number, potongan: number, tambahan: number}}
 *   selisih = hitung - total (bertanda).
 */
export function validasiMatematikaStruk({ teks = '', barang = [], total = null } = {}) {
  const hasil = {
    status: 'tidak-bisa', hitung: null, total: total > 0 ? total : null,
    selisih: null, toleransi: TOLERANSI_PEMBULATAN, dasar: null,
    jumlahItem: 0, potongan: 0, tambahan: 0,
  }
  if (!hasil.total) return hasil

  // Item berharga melebihi total struk adalah garble kandidat OCR
  // (mis. nama toko terbaca sebagai item Rp91.226 pada total Rp70.000),
  // bukan item nyata — kecuali diskon sangat besar, dan saat itu diam
  // lebih aman daripada vonis dari angka garble.
  const semuaBerHarga = (barang || []).filter((b) => Number(b?.harga) >= 50)
  const wajar = semuaBerHarga.filter((b) => Number(b.harga) <= hasil.total)
  const berHarga = wajar.length >= 2 ? wajar : semuaBerHarga
  hasil.jumlahItem = berHarga.length
  const { subtotal, potongan, pajak, biaya, potonganTanpaNominal, tambahanTanpaNominal, jumlahItemTercetak } =
    ekstrakPenyesuaian(teks)

  // Dasar hitungan: subtotal tercetak dan/atau jumlah item. Harga item
  // dicoba sebagai total baris dan sebagai harga satuan (qty x harga),
  // karena kedua layout sama-sama lazim dan salah tafsir = peringatan palsu.
  const dasar = []
  if (subtotal !== null) dasar.push({ nama: 'subtotal', nilai: subtotal })
  if (berHarga.length) {
    dasar.push({ nama: 'item', nilai: berHarga.reduce((s, b) => s + Number(b.harga), 0) })
    const satuan = berHarga.reduce((s, b) => s + Number(b.harga) * (Number(b.qty) > 1 ? Number(b.qty) : 1), 0)
    if (satuan !== dasar[dasar.length - 1].nilai) dasar.push({ nama: 'item', nilai: satuan })
  }
  if (!dasar.length) return hasil

  // Varian penyesuaian: potongan bisa per item (dijumlah), ringkasan
  // "hemat" yang mengulang jumlah voucher (ambil terbesar), atau sudah
  // tercermin di harga item (nol). Pajak bisa ditambah di kasir atau sudah
  // termasuk harga (nol); biaya layanan/ongkir selalu menambah.
  const jumlahPotongan = potongan.reduce((s, n) => s + n, 0)
  const jumlahBiaya = biaya.reduce((s, n) => s + n, 0)
  const jumlahPajak = pajak.reduce((s, n) => s + n, 0)
  // Teks gabungan kandidat OCR bisa mengulang baris voucher dengan garble
  // berbeda sehingga dedup baris lolos; jumlah subset potongan mencakup
  // tafsir "sebagian baris adalah pengulangan" tanpa mengarang angka baru.
  const subsetPotongan = [0]
  for (const n of potongan.slice(0, 10)) {
    for (let i = subsetPotongan.length - 1; i >= 0; i--) subsetPotongan.push(subsetPotongan[i] + n)
  }
  const varianPotongan = unik(subsetPotongan)
  const varianTambahan = unik([jumlahBiaya + jumlahPajak, jumlahBiaya])
  // Cocok bila ADA tafsir wajar yang menjumlah persis ke total.
  for (const d of dasar) {
    for (const p of varianPotongan) {
      for (const t of varianTambahan) {
        const hitung = d.nilai - p + t
        if (Math.abs(hitung - hasil.total) <= TOLERANSI_PEMBULATAN) {
          Object.assign(hasil, { status: 'cocok', hitung, selisih: hitung - hasil.total, dasar: d.nama, potongan: p, tambahan: t })
          return hasil
        }
      }
    }
  }
  // Tidak cocok: laporkan hitungan UTAMA (tafsir paling lengkap: subtotal
  // tercetak bila ada, semua potongan, biaya + pajak), bukan kombinasi
  // terdekat — kombinasi terdekat meremehkan selisih yang harus diperiksa.
  const utama = dasar[0]
  const terbaik = {
    hitung: utama.nilai - jumlahPotongan + jumlahBiaya + jumlahPajak,
    dasar: utama.nama, potongan: jumlahPotongan, tambahan: jumlahBiaya + jumlahPajak,
  }
  terbaik.selisih = terbaik.hitung - hasil.total
  Object.assign(hasil, terbaik)
  // Hitungan yang jauh dari total menandakan ekstraksi terlalu tidak
  // lengkap/garble untuk vonis apa pun (potongan dobel dari gabungan
  // kandidat, harga item garble, daftar item kena batas 12): diam.
  // Kurang hanya bermakna bila item terbaca menjelaskan sebagian besar
  // total; lebih hanya bermakna dalam orde yang sama dengan total.
  if (terbaik.hitung <= 0 || berHarga.length >= 12) return hasil
  if (terbaik.selisih < 0 && terbaik.hitung < hasil.total * 0.5) return hasil
  if (terbaik.selisih > 0 && terbaik.hitung > hasil.total * 3) return hasil

  // Penyesuaian yang kata-katanya terbaca tetapi nominalnya tidak bisa
  // menjelaskan selisih ke arahnya: jangan memvonis angka yang hilang.
  if (terbaik.selisih > 0 && potonganTanpaNominal) return hasil
  if (terbaik.selisih < 0 && tambahanTanpaNominal) return hasil

  if (terbaik.selisih > 0) {
    // Kelebihan tidak bisa dijelaskan item yang hilang.
    hasil.status = 'selisih'
  } else if (subtotal !== null) {
    // Ada subtotal tercetak tetapi tidak ada kombinasi yang menjumlah ke
    // total: aritmetika tercetak sendiri tidak klop (atau salah baca).
    hasil.status = 'selisih'
  } else if (jumlahItemTercetak !== null && jumlahItemTercetak <= berHarga.length) {
    // Semua item tercetak terbaca, tetapi jumlahnya tetap kurang.
    hasil.status = 'selisih'
  } else {
    hasil.status = 'kurang'
  }
  return hasil
}
