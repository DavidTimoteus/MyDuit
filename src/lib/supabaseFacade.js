// Facade mutasi Supabase dengan tanda tangan sama seperti db.js Firestore,
// supaya UI tidak berubah saat VITE_BACKEND=supabase. Baris lama (versi +
// nilai untuk delta saldo) dibaca dari IndexedDB lokal; tulisan menjadi op
// outbox idempoten + baris optimistis lewat supabaseMutasi.
import {
  jalankanRencana, namaKategoriBayar, rencanaBayarUtang, rencanaInvestasiAsetKoreksi,
  rencanaInvestasiBeli, rencanaInvestasiHarga, rencanaInvestasiJual,
  rencanaInvestasiKoreksi, rencanaInvestasiTukar,
  rencanaPindahSaldo, rencanaTransaksi, rencanaUmum,
} from './supabaseMutasi.js'
import {
  barisKeAkun, barisKeBudget, barisKeInvestasiAset, barisKeInvestasiTransaksi,
  barisKeKategori, barisKePembayaran, barisKeTransaksi, barisKeUtang,
} from './supabaseDb.js'
import { daftarBarisLokal } from './supabaseSync.js'
import { cariDuplikatKategori, normalisasiNamaKategori } from './kategori.js'
import { wajibSaldoCukup } from './saldoAkun.js'
import { isoHariIni, jamSekarang } from './format.js'
import { t as tr } from './i18n.js'
import { koreksiAsetInvestasi, koreksiInvestasi } from '../features/investasi/investasi.js'

const PETA = {
  akun: barisKeAkun, kategori: barisKeKategori, transaksi: barisKeTransaksi,
  utang: barisKeUtang, pembayaran_utang: barisKePembayaran, budget: barisKeBudget,
  investasi_aset: barisKeInvestasiAset, investasi_transaksi: barisKeInvestasiTransaksi,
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
    if (!hasil) throw new Error(tr('err_tidak_ditemukan_lokal', { label }))
    return hasil
  }

  async function tambahAkun(uid, { nama, saldoAwal = 0, tipe = 'Rekening Utama' }) {
    if (Math.round(saldoAwal || 0) < 0) throw new Error(tr('err_saldo_awal_minus'))
    const id = buatId()
    await jalankan(uid, rencanaUmum('akun', null, {
      id, nama, tipe, saldo: Math.round(saldoAwal || 0),
    }))
    return id
  }

  async function updateAkun(uid, id, { nama, tipe, saldo }) {
    const lama = await wajibLokal('akun', uid, id, tr('rekening_satu'))
    if (saldo !== undefined && saldo !== null && Math.round(saldo) < 0) throw new Error(tr('err_saldo_rekening_minus'))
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
    const lama = await wajibLokal('akun', uid, id, tr('rekening_satu'))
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
      throw new Error(tr('err_bayar_utang_tidak_bisa_edit_langsung'))
    }
    if (lama?.jenis === 'pindah' || lama?.jenis === 'pindah saldo') {
      throw new Error(tr('err_pindah_tidak_bisa_edit_langsung'))
    }
    if (lama?.investasiTransaksiId) {
      throw new Error(tr('err_investasi_tidak_bisa_edit_langsung'))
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
    if (lama.investasiTransaksiId) {
      throw new Error(tr('err_investasi_tidak_bisa_edit_langsung'))
    }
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
            tgl_jatuh_tempo: utang.tglJatuhTempo ?? null, tgl_diberikan: utang.tglDiberikan ?? null, rincian: utang.rincian || [],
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
    // Pra-validasi semua target dulu: baris investasi di tengah daftar
    // tidak boleh menghentikan hapus sesudah sebagian terlanjur terhapus.
    for (const t of targets || []) {
      const lama = (await cariLokal('transaksi', uid, t?.id)) || t
      if (lama?.investasiTransaksiId) {
        throw new Error(tr('err_investasi_tidak_bisa_edit_langsung'))
      }
    }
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
    // Tanggal diberikan hanya untuk piutang; utang/cicilan tidak memakainya.
    const tglDiberikan = data.arah === 'piutang' ? (data.tglDiberikan || lama?.tglDiberikan || isoHariIni()) : null
    if (tglDiberikan && !/^\d{4}-\d{2}-\d{2}$/.test(tglDiberikan)) throw new Error(tr('tanggal_tidak_valid'))
    if (tglDiberikan && tglDiberikan > isoHariIni()) throw new Error(tr('err_tanggal_diberikan_masa_depan'))
    let akunSumber = null
    if (beriPiutang) {
      if (!data.sumberDanaId) throw new Error(tr('err_pilih_sumber_dana_piutang'))
      akunSumber = await wajibLokal('akun', uid, data.sumberDanaId, tr('sumber_dana_label'))
      wajibSaldoCukup(akunSumber, Math.round(data.total))
    }
    await jalankan(uid, rencanaUmum('utang', lama, { ...data, id: utangId, tglDiberikan }))
    if (beriPiutang) {
      const kategori = await ambilAtauBuatKategori(uid, 'Piutang', 'pengeluaran').catch(() => null)
      await jalankan(uid, rencanaTransaksi(null, {
        id: buatId(), jenis: 'pengeluaran', jumlah: Math.round(data.total),
        akunId: akunSumber.id, kategoriId: kategori,
        // Uang keluar pada tanggal diberikan, bukan tanggal dicatat.
        // Jam hanya bermakna bila diberikan hari ini.
        tanggal: tglDiberikan, jam: tglDiberikan === isoHariIni() ? jamSekarang() : '00:00',
        catatan: `Beri piutang ${data.namaPihak || ''}`.trim(),
      }))
    } else if (lama && data.arah === 'piutang' && tglDiberikan && tglDiberikan !== lama.tglDiberikan) {
      // Koreksi tanggal diberikan: geser tanggal transaksi "Beri piutang"
      // HANYA bila cocok unik (catatan+nominal+tanggal lama). Ambigu/tidak
      // ketemu = transaksi tidak disentuh, saldo tidak pernah dipotong lagi.
      const ketLama = `Beri piutang ${lama.namaPihak || ''}`.trim()
      const kandidat = (await daftar('transaksi', uid)).map(barisKeTransaksi).filter((t) =>
        t.jenis === 'pengeluaran' && t.catatan === ketLama
        && Math.round(t.jumlah) === Math.round(lama.total)
        && (!lama.tglDiberikan || t.tanggal === lama.tglDiberikan))
      if (kandidat.length === 1) {
        const tx = kandidat[0]
        await jalankan(uid, rencanaTransaksi(tx, {
          ...tx, tanggal: tglDiberikan,
          jam: tglDiberikan === isoHariIni() ? tx.jam : '00:00',
          catatan: `Beri piutang ${data.namaPihak || ''}`.trim(),
        }))
      }
    }
    return utangId
  }

  async function hapusUtang(uid, id) {
    const lama = await cariLokal('utang', uid, id)
    if (lama) await jalankan(uid, rencanaUmum('utang', lama, null))
  }

  async function ambilAtauBuatKategori(uid, nama, jenis = 'pengeluaran') {
    const namaBersih = normalisasiNamaKategori(nama)
    if (!namaBersih) throw new Error(tr('nama_kategori_wajib'))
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
    if (!namaBersih) throw new Error(tr('nama_kategori_wajib'))
    const lama = await wajibLokal('kategori', uid, id, tr('kategori'))
    if (lama.nama === namaBersih) return
    const semua = (await daftar('kategori', uid)).map(barisKeKategori)
    if (cariDuplikatKategori(semua, namaBersih, lama.jenis, id)) {
      throw new Error(tr('nama_kategori_duplikat'))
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

  // --- Investasi: kategori pokok/fee/hasil dibuat sekali pola bayar
  // utang; pokok kategori Investasi, fee Biaya investasi, hasil Hasil
  // investasi. Kelas arus ditentukan investasi_peran, bukan nama ini.
  async function kategoriInvestasi(uid, jenisPokok, jenisHasil) {
    const [pokok, fee, hasil] = await Promise.all([
      ambilAtauBuatKategori(uid, 'Investasi', jenisPokok).catch(() => null),
      ambilAtauBuatKategori(uid, 'Biaya investasi', 'pengeluaran').catch(() => null),
      jenisHasil
        ? ambilAtauBuatKategori(uid, 'Hasil investasi', jenisHasil).catch(() => null)
        : Promise.resolve(null),
    ])
    return { pokok, fee, hasil }
  }

  async function beliInvestasi(uid, { asetId, nama, jenis, satuan, jumlah, harga, fee = 0, akunId, tanggal, jam }) {
    const lama = asetId ? await cariLokal('investasi_aset', uid, asetId) : null
    const aset = lama || { id: asetId || buatId(), nama, jenis, satuan }
    const akun = await wajibLokal('akun', uid, akunId, tr('rekening_satu'))
    // Saldo cukup dicek sebelum op optimistis (aturan Boss + guard server
    // 0043): beli tidak boleh membuat tunai minus lalu jadi konflik.
    if ((akun.saldo || 0) < Math.round(jumlah * harga) + Math.round(fee || 0)) {
      throw new Error(tr('investasi_saldo_kurang'))
    }
    const kat = await kategoriInvestasi(uid, 'pengeluaran', null)
    const investasiId = buatId()
    await jalankan(uid, rencanaInvestasiBeli({
      aset, lama, investasiId, txPokokId: buatId(), txFeeId: buatId(),
      jumlah, harga, fee, akunId: akun.id,
      kategoriPokokId: kat.pokok, kategoriFeeId: kat.fee,
      tanggal: tanggal || isoHariIni(), jam: jam || jamSekarang(),
    }))
    return aset.id
  }

  async function jualInvestasi(uid, { asetId, jumlah, harga, fee = 0, akunId, tanggal, jam }) {
    const aset = await wajibLokal('investasi_aset', uid, asetId, tr('investasi_judul'))
    const akun = await wajibLokal('akun', uid, akunId, tr('rekening_satu'))
    // Jenis kategori hasil mengikuti tanda untung/rugi terealisasi.
    const nilai = Math.round(jumlah * harga)
    const modal = jumlah >= aset.jumlah ? aset.modalTotal
      : Math.round((aset.modalTotal * jumlah) / aset.jumlah)
    const kat = await kategoriInvestasi(uid, 'pemasukan', nilai - modal >= 0 ? 'pemasukan' : 'pengeluaran')
    await jalankan(uid, rencanaInvestasiJual({
      aset, investasiId: buatId(), txPokokId: buatId(), txFeeId: buatId(), txHasilId: buatId(),
      jumlah, harga, fee, akunId: akun.id,
      kategoriPokokId: kat.pokok, kategoriFeeId: kat.fee, kategoriHasilId: kat.hasil,
      tanggal: tanggal || isoHariIni(), jam: jam || jamSekarang(),
    }))
    return aset.id
  }

  async function tukarInvestasi(uid, {
    asetId, asetTujuanId, namaTujuan, jenisTujuan, satuanTujuan,
    jumlah, harga, jumlahTujuan, hargaTujuan, fee = 0, akunId, tanggal, jam,
  }) {
    const aset = await wajibLokal('investasi_aset', uid, asetId, tr('investasi_judul'))
    const lamaTujuan = asetTujuanId ? await cariLokal('investasi_aset', uid, asetTujuanId) : null
    const asetTujuan = lamaTujuan || {
      id: asetTujuanId || buatId(), nama: namaTujuan, jenis: jenisTujuan, satuan: satuanTujuan,
    }
    const akun = await wajibLokal('akun', uid, akunId, tr('rekening_satu'))
    const nilai = Math.round(jumlah * harga)
    const keluarBersih = Math.round(jumlahTujuan * hargaTujuan) + Math.round(fee || 0) - nilai
    if (keluarBersih > 0 && (akun.saldo || 0) < keluarBersih) {
      throw new Error(tr('investasi_saldo_kurang'))
    }
    const modal = jumlah >= aset.jumlah ? aset.modalTotal
      : Math.round((aset.modalTotal * jumlah) / aset.jumlah)
    const [katPokok, katTujuan] = await Promise.all([
      kategoriInvestasi(uid, 'pemasukan', nilai - modal >= 0 ? 'pemasukan' : 'pengeluaran'),
      ambilAtauBuatKategori(uid, 'Investasi', 'pengeluaran').catch(() => null),
    ])
    await jalankan(uid, rencanaInvestasiTukar({
      aset, asetTujuan, lamaTujuan, investasiId: buatId(),
      txPokokId: buatId(), txPokokTujuanId: buatId(), txFeeId: buatId(), txHasilId: buatId(),
      jumlah, harga, jumlahTujuan, hargaTujuan, fee, akunId: akun.id,
      kategoriPokokId: katPokok.pokok, kategoriTujuanId: katTujuan,
      kategoriFeeId: katPokok.fee, kategoriHasilId: katPokok.hasil,
      tanggal: tanggal || isoHariIni(), jam: jam || jamSekarang(),
    }))
    return asetTujuan.id
  }

  async function perbaruiHargaInvestasi(uid, { asetId, harga }) {
    const aset = await wajibLokal('investasi_aset', uid, asetId, tr('investasi_judul'))
    await jalankan(uid, rencanaInvestasiHarga({ aset, harga }))
    return aset.id
  }

  // --- Koreksi investasi (0044): replay riwayat aset terdampak.
  async function konteksInvestasi(uid) {
    const [aset, transaksi, tunai] = await Promise.all([
      daftar('investasi_aset', uid), daftar('investasi_transaksi', uid),
      daftar('transaksi', uid),
    ])
    return {
      asetList: aset.map(barisKeInvestasiAset),
      transaksiList: transaksi.map(barisKeInvestasiTransaksi),
      tunaiList: tunai.map(barisKeTransaksi).filter((t) => t.investasiTransaksiId),
    }
  }
  function galatKoreksiInvestasi(err) {
    const pesan = String(err?.message || '')
    if (pesan === 'koreksi-merusak-riwayat') return new Error(tr('investasi_koreksi_merusak'))
    if (pesan === 'aset-masih-punya-transaksi') return new Error(tr('investasi_aset_masih_riwayat'))
    if (pesan === 'tidak-ditemukan') {
      return new Error(tr('err_tidak_ditemukan_lokal', { label: tr('investasi_judul') }))
    }
    if (pesan === 'transaksi-terhapus' || pesan === 'sudah-terhapus') {
      return new Error(tr('konflik_alasan_investasi_sudah_terhapus'))
    }
    return err
  }
  async function koreksiTransaksiInvestasi(uid, aksi, { investasiId, ...perubahan }) {
    const konteks = await konteksInvestasi(uid)
    const perubahanPenuh = aksi === 'edit' ? {
      jumlahSatuan: perubahan.jumlah, hargaPerSatuan: perubahan.harga,
      fee: perubahan.fee ?? 0, akunId: perubahan.akunId,
      tanggal: perubahan.tanggal,
      jumlahTujuan: perubahan.jumlahTujuan, hargaTujuan: perubahan.hargaTujuan,
    } : {}
    // Validasi replay DULU: koreksi yang merusak riwayat ditolak lokal
    // sebelum kategori/op apa pun dibuat.
    try {
      koreksiInvestasi({ ...konteks, targetId: investasiId, aksi, perubahan: perubahanPenuh })
    } catch (err) { throw galatKoreksiInvestasi(err) }
    if (aksi === 'edit') {
      await wajibLokal('akun', uid, perubahan.akunId, tr('rekening_satu'))
    }
    const [pokokMasuk, pokokKeluar, fee, hasilMasuk, hasilKeluar] = await Promise.all([
      ambilAtauBuatKategori(uid, 'Investasi', 'pemasukan').catch(() => null),
      ambilAtauBuatKategori(uid, 'Investasi', 'pengeluaran').catch(() => null),
      ambilAtauBuatKategori(uid, 'Biaya investasi', 'pengeluaran').catch(() => null),
      ambilAtauBuatKategori(uid, 'Hasil investasi', 'pemasukan').catch(() => null),
      ambilAtauBuatKategori(uid, 'Hasil investasi', 'pengeluaran').catch(() => null),
    ])
    let rencana
    try {
      rencana = rencanaInvestasiKoreksi({
        ...konteks, targetId: investasiId, aksi, perubahan: perubahanPenuh,
        kategori: {
          pokokMasuk, pokokKeluar, tujuan: pokokKeluar, fee, hasilMasuk, hasilKeluar,
        },
        buatId,
      })
    } catch (err) { throw galatKoreksiInvestasi(err) }
    // Guard saldo akhir tidak minus ada di jalankan() (delta negatif
    // per rekening) + RPC server; di sini cukup antre rencananya.
    await jalankan(uid, rencana)
    return investasiId
  }
  async function editInvestasiTransaksi(uid, data) {
    return koreksiTransaksiInvestasi(uid, 'edit', data)
  }
  async function hapusInvestasiTransaksi(uid, { investasiId }) {
    return koreksiTransaksiInvestasi(uid, 'hapus', { investasiId })
  }
  async function koreksiAset(uid, aksi, { asetId, nama, jenis, satuan }) {
    const konteks = await konteksInvestasi(uid)
    try {
      koreksiAsetInvestasi({
        ...konteks, asetId, aksi, perubahan: { nama, jenis, satuan },
      })
    } catch (err) { throw galatKoreksiInvestasi(err) }
    await jalankan(uid, rencanaInvestasiAsetKoreksi({
      ...konteks, asetId, aksi, perubahan: { nama, jenis, satuan },
    }))
    return asetId
  }
  async function editInvestasiAset(uid, data) {
    return koreksiAset(uid, 'edit', data)
  }
  async function hapusInvestasiAset(uid, { asetId }) {
    return koreksiAset(uid, 'hapus', { asetId })
  }

  return {
    tambahAkun, updateAkun, hapusAkun, simpanTransaksi, updateTransaksi, cariTransaksiByRefStruk,
    beliInvestasi, jualInvestasi, tukarInvestasi, perbaruiHargaInvestasi,
    editInvestasiTransaksi, hapusInvestasiTransaksi,
    editInvestasiAset, hapusInvestasiAset,
    hapusTransaksi, hapusTransaksiMassal, pindahSaldo, hapusPindahSaldo,
    simpanBudget, hapusBudget, simpanUtang, hapusUtang, ambilAtauBuatKategori,
    cekPemakaianKategori, updateKategori, hapusKategori, bayarUtang, seedKategori,
  }
}

export const facadeSupabase = buatFacadeSupabase()
