/**
 * perkayaStruk.js — Pengayaan hasil scan apa pun tier-nya (Puter / Gemini /
 * Tesseract) dengan pemahaman profil penerbit.
 *
 * Dipanggil sekali di ujung scanDokumenKeuangan, jadi berlaku untuk semua
 * tier tanpa mengubah parser tiap tier. Prinsipnya:
 *  - Profil dikenali dari teks MENTAH (sinyal hidup di baris yang nanti
 *    dibuang pembersih: "Rincian Pesanan", "SPX Standard").
 *  - Kandidat nominal + nomor referensi dilampirkan untuk SEMUA hasil
 *    (dipakai chip UI + anti-duplikat), walau tanpa profil.
 *  - Override merchant / barang / keterangan / total HANYA bila profil
 *    dikenali — struk kertas (tanpa profil) tidak berubah sama sekali,
 *    jadi tidak ada risiko regresi pada uji CORD.
 *  - Pada teks sintetis tier Gemini ("Merchant: ... Total: ...") tidak ada
 *    sinyal profil dan tidak ada "Rp", jadi pengayaan ini no-op.
 */

import { bersihkanKebisinganLayar } from './kebisinganLayar.js'
import { kenaliProfil, cariTokoEcommerce, cariReferensi, cariBarangEcommerce } from './profilStruk.js'
import { kumpulkanKandidatNominal, pilihTotal } from './kandidatNominal.js'
import { cariBarang, petakanKategori } from './strukMeta.js'
import { cariJamStruk } from './ocrStruk.js'
import { validasiMatematikaStruk } from './validasiStruk.js'

// Validasi matematika ditempel di ujung pengayaan: total + barang final
// dicocokkan terhadap penyesuaian tercetak. Hanya menilai, tidak mengubah
// nominal/keterangan; form yang menyorot field ragu saat selisih/kurang.
function denganValidasi(keluar, teks) {
  keluar.validasiMatematika = validasiMatematikaStruk({
    teks, barang: keluar.barang || [], total: keluar.total,
  })
  return keluar
}

export function perkayaHasilStruk(hasil) {
  if (!hasil || typeof hasil.teks !== 'string' || !hasil.teks.trim()) return hasil
  const teksMentah = hasil.teks

  const { profil } = kenaliProfil(teksMentah)
  const { teks: bersih } = bersihkanKebisinganLayar(teksMentah)
  const kandidat = kumpulkanKandidatNominal(bersih, profil)

  const keluar = {
    ...hasil,
    kandidat: kandidat.slice(0, 5),
    profilId: profil?.id ?? null,
  }

  const jam = cariJamStruk(teksMentah)
  if (jam) keluar.jam = jam

  const ref = cariReferensi(teksMentah, profil)
  if (ref) keluar.nomorReferensi = ref

  if (!profil) {
    // Tanpa profil pun keterangan/kategori tetap diisi dari barang umum
    // (mis. statement paylater TikTok Shop).
    const barangUmum = cariBarang(bersih)
    if (barangUmum.length) {
      const peta = petakanKategori({ barang: barangUmum, merchant: hasil.merchant || '', jenis: hasil.jenis || 'pengeluaran' })
      keluar.barang = barangUmum
      keluar.keterangan = peta.keterangan
      keluar.kategoriNama = peta.kategoriNama
      keluar.kategoriDari = peta.kategoriDari
      keluar.kategoriYakin = peta.yakin
    }
    return denganValidasi(keluar, bersih)
  }

  const toko = cariTokoEcommerce(bersih, profil)
  if (toko) keluar.merchant = toko

  // Dua ekstraktor, pilih yang lebih masuk akal: profil e-commerce kadang
  // mengambil baris garansi/varian sebagai nama, cariBarang umum kadang
  // melewatkan layout blok. Skor: nama bersih berhuruf banyak menang,
  // sampah (garansi, %, token pendek) kalah.
  const skorBarang = (daftar) =>
    daftar.reduce((s, b) => {
      const nama = String(b.nama || '')
      let nilai = Math.min(nama.replace(/[^A-Za-z]/g, '').length, 30)
      if (/garansi|%|rp\b/i.test(nama)) nilai -= 40
      if (b.qty) nilai += 5
      return s + nilai
    }, 0)
  const dariProfil = cariBarangEcommerce(bersih, profil, toko || hasil.merchant || '')
  const dariUmum = cariBarang(bersih)
  const barangEco = skorBarang(dariUmum) > skorBarang(dariProfil) ? dariUmum : dariProfil
  if (barangEco.length) {
    const peta = petakanKategori({
      barang: barangEco,
      merchant: toko || hasil.merchant || '',
      jenis: hasil.jenis || 'pengeluaran',
    })
    keluar.barang = barangEco
    keluar.keterangan = peta.keterangan
    keluar.kategoriDari = peta.kategoriDari
    keluar.kategoriYakin = peta.yakin
    // Kategori dari isi barang bila yakin (mis. "kopi" -> Makanan); kalau
    // tidak yakin, pakai bawaan profil (mis. Shopee -> Belanja Online).
    keluar.kategoriNama = peta.yakin ? peta.kategoriNama : (profil.kategoriDefault || peta.kategoriNama)
  }

  if (!barangEco.length) {
    const peta = petakanKategori({ barang: [], merchant: keluar.merchant || '', jenis: hasil.jenis || 'pengeluaran' })
    keluar.keterangan = keluar.keterangan || peta.keterangan
    keluar.kategoriNama = keluar.kategoriNama || (peta.yakin ? peta.kategoriNama : profil.kategoriDefault)
  }

  const total = pilihTotal(bersih, profil)
  if (total.nilai > 0) {
    keluar.total = total.nilai
    keluar.totalSumber = kandidat[0]?.baris ?? hasil.totalSumber
    keluar.keyakinanTotal = total.keyakinan
  }

  return denganValidasi(keluar, bersih)
}
