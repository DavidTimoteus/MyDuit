// Facade mutasi Supabase dengan tanda tangan sama seperti db.js Firestore,
// supaya UI tidak berubah saat VITE_BACKEND=supabase. Baris lama (versi +
// nilai untuk delta saldo) dibaca dari IndexedDB lokal; tulisan menjadi op
// outbox idempoten + baris optimistis lewat supabaseMutasi.
import {
  jalankanRencana, namaKategoriBayar, rencanaBayarUtang, rencanaPindahSaldo, rencanaTransaksi, rencanaUmum,
} from './supabaseMutasi.js'
import {
  barisKeAkun, barisKeBudget, barisKeKategori, barisKePembayaran, barisKeTransaksi, barisKeUtang,
} from './supabaseDb.js'
import { daftarBarisLokal } from './supabaseSync.js'
import { cariDuplikatKategori, normalisasiNamaKategori } from './kategori.js'
import { wajibSaldoCukup } from './saldoAkun.js'
import { isoHariIni, jamSekarang } from './format.js'

const PETA = {
  akun: barisKeAkun, kategori: barisKeKategori, transaksi: barisKeTransaksi,
  utang: barisKeUtang, pembayaran_utang: barisKePembayaran, budget: barisKeBudget,
}
const sekarang = () => new Date().toISOString()
const uuidBaru = () => globalThis.crypto.randomUUID()

export function buatFacadeSupabase(deps = {}) {
  const daftar = deps.daftar || ((tabel, uid) => daftarBarisLokal(tabel, uid))
  const jalankanMentah = deps.jalankan || jalankanRencana
  async function jalankan(uid, rencana) {
    // Guard saldo lokal: delta negatif tidak boleh membuat saldo minus.
    // Delta positif (pemasukan/piutang/perbaikan saldo historis) tetap lolos.
    for (const p of rencana.penyesuaianAkun || []) {
      if (p.delta >= 0) continue
      const akun = await cariLokal('akun', uid, p.akunId)
      if (akun) wajibSaldoCukup(akun, -p.delta)
    }
    return jalankanMentah(uid, rencana)
  }
  const buatId = deps.buatId || uuidBaru

  async function cariLokal(tabel, uid, id) {
    if (!id) return null
    const baris = (await daftar(tabel, uid)).find((r) => r.id === id)
    return baris ? PETA[tabel](baris) : null
  }
  async function wajibLokal(tabel, uid, id, label) {
    const hasil = await cariLokal(tabel, uid, id)
    if (!hasil) throw new Error(`${label} tidak ditemukan di data lokal.`)
    return hasil
  }

  async function tambahAkun(uid, { nama, saldoAwal = 0, tipe = 'Rekening Utama' }) {
    if (Math.round(saldoAwal || 0) < 0) throw new Error('Saldo awal tidak boleh minus.')
    const id = buatId()
    await jalankan(uid, rencanaUmum('akun', null, {
      id, nama, tipe, saldo: Math.round(saldoAwal || 0),
    }))
    return id
  }

  async function updateAkun(uid, id, { nama, tipe, saldo }) {
    const lama = await wajibLokal('akun', uid, id, 'Rekening')
    if (saldo !== undefined && saldo !== null && Math.round(saldo) < 0) throw new Error('Saldo rekening tidak boleh minus.')
    const adaSaldo = saldo !== undefined && saldo !== null && Number.isFinite(Number(saldo))
    if (adaSaldo && Math.round(saldo) !== Math.round(lama.saldo || 0)) {
      // Koreksi saldo lewat RPC khusus; op umum akun menolak saldo_cache.
      await jalankan(uid, {
        op: {
          tipe: 'koreksi_saldo',
          data: {
            akunId: id, saldoBaru: Math.round(saldo), nama, tipe,
            baseVersion: lama.version ?? null,
          },
        },
        baris: [{
          tabel: 'akun',
          data: {
            id, nama, tipe: tipe || lama.tipe, saldo_cache: Math.round(saldo),
            version: (lama.version || 0) + 1, updated_at: sekarang(), deleted_at: null,
          },
        }],
        penyesuaianAkun: [],
        // Riwayat koreksi optimistis; server menulis baris yang sama
        // dengan id = op_id (migrasi 0007), pull menimpanya tanpa dobel.
        logKoreksi: {
          akun_id: id, aksi: 'koreksi saldo',
          delta: Math.round(saldo) - Math.round(lama.saldo || 0),
        },
      })
      return
    }
    await jalankan(uid, rencanaUmum('akun', lama, { ...lama, nama, tipe }))
  }

  async function hapusAkun(uid, id) {
    const lama = await wajibLokal('akun', uid, id, 'Rekening')
    await jalankan(uid, rencanaUmum('akun', lama, null))
  }

  function normalTransaksi(data, id) {
    return {
      id, jenis: data.jenis, jumlah: Math.round(data.jumlah), akunId: data.akunId,
      kategoriId: data.kategoriId || null, tanggal: data.tanggal,
      jam: data.jam || '00:00', catatan: data.catatan || '', refStruk: data.refStruk || null,
    }
  }

  // Anti-duplikat struk dari baris lokal per-UID (pengganti query Firestore
  // refStruk); baris terhapus dan transaksi yang sedang diedit dikecualikan.
  async function cariTransaksiByRefStruk(uid, ref, excludeId = null) {
    const r = String(ref || '').trim()
    if (!r) return null
    const ketemu = (await daftar('transaksi', uid)).find((b) =>
      !b.deleted_at && b.ref_struk === r && b.id !== excludeId)
    return ketemu
      ? { id: ketemu.id, tanggal: ketemu.tanggal, jumlah: ketemu.jumlah, catatan: ketemu.catatan || '' }
      : null
  }

  async function simpanTransaksi(uid, data) {
    const id = data.id || buatId()
    const sudahAda = await cariLokal('transaksi', uid, id)
    if (sudahAda) return id // retry: jangan terapkan delta saldo dua kali
    await jalankan(uid, rencanaTransaksi(null, normalTransaksi(data, id)))
    return id
  }

  async function updateTransaksi(uid, lamaArg, data) {
    const lama = (await cariLokal('transaksi', uid, lamaArg?.id)) || lamaArg
    // Baris multi-tabel tidak diedit lewat jalur umum (server migrasi 0012
    // menolak konflik): pembayaran utang/pindah saldo dihapus lalu dibuat
    // ulang lewat menu Utang/pindah saldo agar cache tetap konsisten.
    if (lama?.pembayaranUtangId) {
      throw new Error('Transaksi pembayaran utang tidak bisa diedit langsung. Hapus pembayaran dari menu Utang lalu bayar ulang.')
    }
    if (lama?.jenis === 'pindah' || lama?.jenis === 'pindah saldo') {
      throw new Error('Transaksi pindah saldo tidak bisa diedit langsung. Hapus lalu buat pindah saldo baru.')
    }
    await jalankan(uid, rencanaTransaksi(lama, normalTransaksi(data, lama.id)))
  }

  async function hapusPindahSaldo(uid, trans) {
    const lama = (await cariLokal('transaksi', uid, trans?.id)) || trans
    if (!lama?.id) return
    await jalankan(uid, {
      op: {
        tipe: 'hapus_pindah_saldo',
        data: {
          transaksiId: lama.id, dariId: lama.dariId, keId: lama.keId,
          baseVersion: lama.version ?? null,
        },
      },
      baris: [{
        tabel: 'transaksi',
        data: {
          id: lama.id, jenis: 'pindah', jumlah: Math.round(lama.jumlah),
          akun_id: null, dari_id: lama.dariId, ke_id: lama.keId, kategori_id: null,
          utang_id: null, pembayaran_utang_id: null, tanggal: lama.tanggal,
          jam: lama.jam || '00:00', catatan: lama.catatan || '', ref_struk: lama.refStruk || null,
          version: (lama.version || 0) + 1, updated_at: sekarang(), deleted_at: sekarang(),
        },
      }],
      penyesuaianAkun: [
        { akunId: lama.dariId, delta: Math.round(lama.jumlah) },
        { akunId: lama.keId, delta: -Math.round(lama.jumlah) },
      ],
    })
  }

  async function hapusTransaksi(uid, trans) {
    if (!trans?.id) return
    const lama = (await cariLokal('transaksi', uid, trans.id)) || trans
    if (lama.jenis === 'pindah' || lama.jenis === 'pindah saldo') return hapusPindahSaldo(uid, lama)
    if (lama.pembayaranUtangId) {
      const bayar = await cariLokal('pembayaran_utang', uid, lama.pembayaranUtangId)
      const utang = lama.utangId ? await cariLokal('utang', uid, lama.utangId) : null
      const kredit = bayar?.kredit ?? lama.jumlah
      const baris = [{
        tabel: 'transaksi',
        data: {
          id: lama.id, jenis: lama.jenis, jumlah: Math.round(lama.jumlah),
          akun_id: lama.akunId, dari_id: null, ke_id: null,
          kategori_id: lama.kategoriId || null, utang_id: lama.utangId || null,
          pembayaran_utang_id: lama.pembayaranUtangId, tanggal: lama.tanggal,
          jam: lama.jam || '00:00', catatan: lama.catatan || '', ref_struk: lama.refStruk || null,
          version: (lama.version || 0) + 1, updated_at: sekarang(), deleted_at: sekarang(),
        },
      }]
      if (bayar) {
        baris.push({
          tabel: 'pembayaran_utang',
          data: {
            id: bayar.id, utang_id: bayar.utangId, transaksi_id: bayar.transaksiId,
            akun_id: bayar.akunId, jumlah: bayar.jumlah, kredit: bayar.kredit,
            potongan: bayar.potongan || 0, tanggal: bayar.tanggal,
            version: (bayar.version || 0) + 1, updated_at: sekarang(), deleted_at: sekarang(),
          },
        })
      }
      if (utang) {
        const sisa = Math.min(utang.total, (utang.sisa || 0) + kredit)
        baris.push({
          tabel: 'utang',
          data: {
            id: utang.id, nama_pihak: utang.namaPihak, deskripsi: utang.deskripsi || '',
            arah: utang.arah, tipe: utang.tipe || 'Utang', total: Math.round(utang.total),
            sisa_cache: sisa, cicilan_per_bulan: utang.cicilanPerBulan ?? null,
            tgl_jatuh_tempo: utang.tglJatuhTempo ?? null,
            status: sisa === 0 ? 'Lunas' : 'Belum Lunas',
            version: (utang.version || 0) + 1, updated_at: sekarang(), deleted_at: null,
          },
        })
      }
      await jalankan(uid, {
        op: {
          tipe: 'hapus_pembayaran_utang',
          data: {
          transaksiId: lama.id, pembayaranId: lama.pembayaranUtangId,
          utangId: lama.utangId, akunId: lama.akunId,
          baseVersion: lama.version ?? null,
        },
        },
        baris,
        penyesuaianAkun: [{
          akunId: lama.akunId,
          delta: lama.jenis === 'pemasukan' ? -Math.round(lama.jumlah) : Math.round(lama.jumlah),
        }],
      })
      return
    }
    await jalankan(uid, rencanaTransaksi(lama, null))
  }

  async function hapusTransaksiMassal(uid, targets) {
    for (const t of targets || []) await hapusTransaksi(uid, t)
  }

  async function pindahSaldo(uid, { id, dariId, keId, jumlah, tanggal, jam, catatan }) {
    const transId = id || buatId()
    if (await cariLokal('transaksi', uid, transId)) return transId
    await jalankan(uid, rencanaPindahSaldo({
      id: transId, dariId, keId, jumlah, tanggal, jam, catatan,
    }))
    return transId
  }

  async function simpanBudget(uid, { id, kategoriId, limitNominal, bulan, tahun }) {
    const lama = id ? await cariLokal('budget', uid, id) : null
    const budgetId = lama?.id || id || buatId()
    await jalankan(uid, rencanaUmum('budget', lama, {
      id: budgetId, kategoriId, limitNominal, bulan, tahun,
    }))
    return budgetId
  }

  async function hapusBudget(uid, id) {
    const lama = await cariLokal('budget', uid, id)
    if (lama) await jalankan(uid, rencanaUmum('budget', lama, null))
  }

  async function simpanUtang(uid, data) {
    const lama = data.id ? await cariLokal('utang', uid, data.id) : null
    const utangId = lama?.id || data.id || buatId()
    // Piutang BARU = memberi utang: saldo sumber dana dipotong tepat
    // sekali lewat transaksi pengeluaran kategori Piutang. Edit piutang
    // lama (lama ada) tidak pernah memotong lagi. Validasi saldo SEBELUM
    // op pertama diantre supaya tidak ada piutang tanpa potongan.
    const beriPiutang = !lama && data.arah === 'piutang'
    let akunSumber = null
    if (beriPiutang) {
      if (!data.sumberDanaId) throw new Error('Pilih rekening sumber dana untuk piutang baru.')
      akunSumber = await wajibLokal('akun', uid, data.sumberDanaId, 'Rekening sumber dana')
      wajibSaldoCukup(akunSumber, Math.round(data.total))
    }
    await jalankan(uid, rencanaUmum('utang', lama, { ...data, id: utangId }))
    if (beriPiutang) {
      const kategori = await ambilAtauBuatKategori(uid, 'Piutang', 'pengeluaran').catch(() => null)
      await jalankan(uid, rencanaTransaksi(null, {
        id: buatId(), jenis: 'pengeluaran', jumlah: Math.round(data.total),
        akunId: akunSumber.id, kategoriId: kategori,
        tanggal: isoHariIni(), jam: jamSekarang(),
        catatan: `Beri piutang ${data.namaPihak || ''}`.trim(),
      }))
    }
    return utangId
  }

  async function hapusUtang(uid, id) {
    const lama = await cariLokal('utang', uid, id)
    if (lama) await jalankan(uid, rencanaUmum('utang', lama, null))
  }

  async function ambilAtauBuatKategori(uid, nama, jenis = 'pengeluaran') {
    const namaBersih = normalisasiNamaKategori(nama)
    if (!namaBersih) throw new Error('Nama kategori wajib diisi.')
    const jn = (jenis || 'pengeluaran').toLowerCase() === 'pemasukan' ? 'pemasukan' : 'pengeluaran'
    const semua = (await daftar('kategori', uid)).map(barisKeKategori)
    const cocok = semua.find((k) => k.nama.trim().toLowerCase() === namaBersih.toLowerCase()
      && (k.jenis ?? '').toLowerCase() === jn)
    if (cocok) return cocok.id
    const id = buatId()
    await jalankan(uid, rencanaUmum('kategori', null, { id, nama: namaBersih, jenis: jn }))
    return id
  }

  // Seed kategori default: hanya nama+jenis yang belum ada di lokal dibuat
  // (op outbox per kategori). Aman dipanggil ulang dari banyak komponen.
  async function seedKategori(uid, defaults) {
    const ada = new Set((await daftar('kategori', uid)).map(barisKeKategori)
      .map((k) => `${(k.jenis ?? '').toLowerCase()}::${k.nama.trim().toLowerCase()}`))
    let dibuat = false
    for (const [jenis, daftarNama] of Object.entries(defaults || {})) {
      for (const nama of daftarNama || []) {
        const kunci = `${jenis.toLowerCase()}::${String(nama).trim().toLowerCase()}`
        if (ada.has(kunci)) continue
        ada.add(kunci)
        await jalankan(uid, rencanaUmum('kategori', null, {
          id: buatId(), nama: normalisasiNamaKategori(nama), jenis,
        }))
        dibuat = true
      }
    }
    return dibuat
  }

  async function cekPemakaianKategori(uid, kategoriId) {
    const kosong = {
      transaksi: { dipakai: false, jumlah: 0 },
      budget: { dipakai: false, jumlah: 0 },
    }
    if (!kategoriId) return kosong
    const [transaksi, budget] = await Promise.all([
      daftar('transaksi', uid), daftar('budget', uid),
    ])
    const nTx = transaksi.filter((t) => t.kategori_id === kategoriId).length
    const nBudget = budget.filter((b) => b.kategori_id === kategoriId).length
    return {
      transaksi: { dipakai: nTx > 0, jumlah: nTx },
      budget: { dipakai: nBudget > 0, jumlah: nBudget },
    }
  }

  async function updateKategori(uid, id, { nama }) {
    const namaBersih = normalisasiNamaKategori(nama)
    if (!namaBersih) throw new Error('Nama kategori wajib diisi.')
    const lama = await wajibLokal('kategori', uid, id, 'Kategori')
    if (lama.nama === namaBersih) return
    const semua = (await daftar('kategori', uid)).map(barisKeKategori)
    if (cariDuplikatKategori(semua, namaBersih, lama.jenis, id)) {
      throw new Error('Nama kategori sudah dipakai.')
    }
    await jalankan(uid, rencanaUmum('kategori', lama, { ...lama, nama: namaBersih }))
  }

  async function hapusKategori(uid, id) {
    const lama = await cariLokal('kategori', uid, id)
    if (lama) await jalankan(uid, rencanaUmum('kategori', lama, null))
  }

  async function bayarUtang(uid, { id, utang, jumlah, kredit, tanggal, jam, akun }) {
    const transaksiId = id || buatId()
    if (await cariLokal('transaksi', uid, transaksiId)) return transaksiId
    const utangLokal = (await cariLokal('utang', uid, utang?.id)) || utang
    const akunLokal = (await cariLokal('akun', uid, akun?.id)) || akun
    const kategori = await ambilAtauBuatKategori(uid, namaKategoriBayar(utangLokal), utangLokal.arah === 'piutang' ? 'pemasukan' : 'pengeluaran')
      .catch(() => null)
    await jalankan(uid, rencanaBayarUtang({
      pembayaranId: buatId(), transaksiId, tanggal, jam, jumlah, kredit,
      kategoriId: kategori, akun: akunLokal, utang: utangLokal,
    }))
    return transaksiId
  }

  return {
    tambahAkun, updateAkun, hapusAkun, simpanTransaksi, updateTransaksi, cariTransaksiByRefStruk,
    hapusTransaksi, hapusTransaksiMassal, pindahSaldo, hapusPindahSaldo,
    simpanBudget, hapusBudget, simpanUtang, hapusUtang, ambilAtauBuatKategori,
    cekPemakaianKategori, updateKategori, hapusKategori, bayarUtang, seedKategori,
  }
}

export const facadeSupabase = buatFacadeSupabase()
