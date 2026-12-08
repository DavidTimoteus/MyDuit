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
import { petakanKategori } from './strukMeta.js'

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

  const ref = cariReferensi(teksMentah, profil)
  if (ref) keluar.nomorReferensi = ref

  if (!profil) return keluar

  const toko = cariTokoEcommerce(bersih, profil)
  if (toko) keluar.merchant = toko

  const barangEco = cariBarangEcommerce(bersih, profil)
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

  const total = pilihTotal(bersih, profil)
  if (total.nilai > 0) {
    keluar.total = total.nilai
    keluar.totalSumber = kandidat[0]?.baris ?? hasil.totalSumber
    keluar.keyakinanTotal = total.keyakinan
  }

  return keluar
}
