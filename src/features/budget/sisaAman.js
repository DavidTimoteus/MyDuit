// Sisa aman belanja + jatah aman harian + tagihan terdekat (murni, tanpa
// Firestore/React) untuk layar Rekening.
//
// Definisi (satu kalimat, sama dengan teks di UI): sisa aman bulan ini =
// total saldo semua rekening aktif dikurangi kewajiban utang/cicilan yang
// jatuh tempo sampai akhir bulan ini (termasuk yang sudah lewat tempo dan
// yang tanpa tanggal tempo) dan dikurangi cadangan anggaran bulan ini
// yang belum terpakai di luar kewajiban itu (termasuk rollover dari bulan
// lalu, anggaranZero.js); piutang tidak dihitung sebagai uang. Jatah
// harian adalah tambahan di luar anggaran menurut definisi ini.
//
// Anti dobel-hitung: anggaran manual (mis. "Tagihan") bisa berisi cicilan
// yang sama dengan kewajiban di atas. Tumpang tindih HANYA diakui untuk
// kategori anggaran yang namanya memang kewajiban (tagihan/cicilan/utang/
// sewa/pinjaman/dll), sebesar min(sisa kategori itu, kewajiban bulan ini).
// Anggaran lain (mis. Makanan) dicadangkan penuh: contoh saldo 1jt,
// kewajiban 400rb, sisa anggaran Makanan 400rb -> sisa aman 200rb, bukan
// 600rb seperti asumsi tumpang tindih maksimum lama (audit 12 Des 2026).
// Jatah harian = sisa aman / sisa hari, di LUAR anggaran dan kewajiban
// (keduanya sudah dikurangi), jadi belanja jatah + belanja anggaran
// tidak dobel selama anggaran dipakai untuk kategorinya.
//
// Forecast hanya dari jadwal yang sudah ada: kewajiban bulan ini dan
// bulan depan dari cicilan/utang terjadwal. Pemasukan masa depan dan
// piutang tidak pernah dikarang masuk hitungan.

import { hitungJatuhTempoBulanan, jenisUtang, opsiDariUtang } from '../utang/cicilan.js'

function angka(v) {
  const n = Math.round(Number(v) || 0)
  return Number.isFinite(n) ? n : 0
}

function awalHari(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function isoDariTanggal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Tambah bulan dengan hari yang sama, dijepit ke akhir bulan tujuan
// (tempo tgl 31 -> 28/29 Feb), pola sama dengan cicilan.js.
function tambahBulan(d, n) {
  const ym = d.getFullYear() * 12 + d.getMonth() + n
  const year = Math.floor(ym / 12)
  const month = ((ym % 12) + 12) % 12
  const target = new Date(year, month, d.getDate())
  if (target.getMonth() !== month) return new Date(year, month + 1, 0)
  return target
}

const NAMA_KATEGORI_KEWAJIBAN = /(tagihan|cicilan|utang|sewa|pinjaman|paylater|kredit|bills?|installments?|debts?|rent|loans?)/

// Kategori anggaran yang isinya wajar berupa kewajiban terjadwal yang sama
// dengan utang/cicilan tercatat. Nama lain tidak pernah dianggap tumpang
// tindih, betapa pun besar sisa anggarannya.
export function namaKategoriKewajiban(nama) {
  return NAMA_KATEGORI_KEWAJIBAN.test(String(nama || '').trim().toLowerCase())
}

function lunas(t) {
  return String(t?.status || '').trim().toLowerCase() === 'lunas' || angka(t?.sisa) <= 0
}

// Jadwal bayaran berikutnya satu utang/cicilan/piutang aktif, berurutan,
// sampai akhir bulan depan (cukup untuk kewajiban bulan ini + forecast).
// Setiap entri: { tanggal: Date, nominal, tanpaTempo }.
// Diekspor agar Beban Utang (analisisKeuangan.js) memakai jadwal yang
// sama persis, bukan salinan logika kedua.
export function jadwalBayaran(t, now, akhirBulanDepan) {
  const sisa = Math.max(0, angka(t.sisa))
  const perBulan = Math.max(0, angka(t.cicilanPerBulan))
  const cicilan = t.tipe === 'Cicilan'
  const iso = typeof t.tglJatuhTempo === 'string' ? t.tglJatuhTempo : ''
  const tglRef = iso ? new Date(`${iso}T00:00:00`) : null
  const adaTempo = tglRef && !isNaN(tglRef.getTime())

  if (!adaTempo) {
    // Tanpa tanggal tempo kewajiban tetap nyata: dihitung jatuh tempo
    // sekarang (konservatif), ditandai tanpaTempo agar UI jujur.
    return [{ tanggal: now, nominal: cicilan && perBulan > 0 ? Math.min(perBulan, sisa) : sisa, tanpaTempo: true }]
  }
  if (!cicilan) {
    return [{ tanggal: awalHari(tglRef), nominal: sisa, tanpaTempo: false }]
  }

  const info = hitungJatuhTempoBulanan(iso, t.terakhirBayar, now, opsiDariUtang(t))
  const pertama = info?.target ? awalHari(info.target) : awalHari(tglRef)
  if (perBulan <= 0) {
    // Cicilan tanpa nominal per bulan: seluruh sisa dianggap bayaran
    // berikutnya pada tanggal tempo (konservatif, tidak mengarang jadwal).
    return [{ tanggal: pertama, nominal: sisa, tanpaTempo: false }]
  }
  const kredit = Math.max(0, angka(info?.kredit))
  const jadwal = []
  let sisaJadwal = sisa
  let bayaran = Math.min(sisaJadwal, Math.max(0, perBulan - kredit))
  // Kredit parsial bisa membuat bayaran pertama 0 hanya bila perBulan
  // sudah tertutup penuh — saat itu tempo memang sudah maju sebulan,
  // jadi bayaran 0 tidak diterbitkan. Tanggal tiap periode dihitung dari
  // tempo pertama agar hari tempo tidak bergeser (31 Jan -> 28 Feb -> 31 Mar).
  for (let i = 0; sisaJadwal > 0 && i < 24; i++) {
    const tanggal = tambahBulan(pertama, i)
    if (tanggal > akhirBulanDepan) break
    if (bayaran > 0) {
      jadwal.push({ tanggal, nominal: bayaran, tanpaTempo: false })
      sisaJadwal -= bayaran
    }
    bayaran = Math.min(sisaJadwal, perBulan)
  }
  if (jadwal.length === 0) {
    jadwal.push({ tanggal: pertama, nominal: Math.min(perBulan, sisa), tanpaTempo: false })
  }
  return jadwal
}

export function hitungSisaAman({
  akunList = [],
  utangList = [],
  budgets = [],
  rolloverPerKategori = {},
  transaksiBulan = [],
  kategoriList = [],
  now: nowRef = new Date(),
} = {}) {
  const now = awalHari(nowRef)
  const akhirBulanIni = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  const akhirBulanDepan = new Date(now.getFullYear(), now.getMonth() + 2, 0)
  const sisaHari = akhirBulanIni.getDate() - now.getDate() + 1

  const totalSaldo = (akunList || [])
    .filter((a) => a && !a.deleted)
    .reduce((s, a) => s + angka(a.saldo), 0)

  // --- Kewajiban + strip tagihan/piutang terdekat ---
  let kewajibanBulanIni = 0
  let kewajibanBulanDepan = 0
  const tagihanTerdekat = []
  const piutangTerdekat = []
  for (const t of utangList || []) {
    if (!t || t.deleted || lunas(t)) continue
    const jadwal = jadwalBayaran(t, now, akhirBulanDepan)
    const jenis = jenisUtang(t)
    const pertama = jadwal[0]
    const hari = pertama.tanpaTempo
      ? null
      : Math.round((pertama.tanggal - now) / 86400000)
    const entri = {
      id: t.id,
      nama: t.namaPihak || '',
      jenis,
      tipe: t.tipe,
      arah: t.arah,
      tanggal: pertama.tanpaTempo ? null : isoDariTanggal(pertama.tanggal),
      hari,
      nominal: pertama.nominal,
      sisa: Math.max(0, angka(t.sisa)),
      lewatTempo: hari !== null && hari < 0,
      tanpaTempo: pertama.tanpaTempo,
    }
    if (jenis === 'piutang') {
      // Piutang tampil terpisah, tidak pernah mengurangi/menambah sisa aman.
      piutangTerdekat.push(entri)
      continue
    }
    tagihanTerdekat.push(entri)
    for (const j of jadwal) {
      if (j.tanggal <= akhirBulanIni) kewajibanBulanIni += j.nominal
      else if (j.tanggal <= akhirBulanDepan) kewajibanBulanDepan += j.nominal
    }
  }
  const urutTempo = (a, b) => {
    if (a.hari === null && b.hari === null) return b.nominal - a.nominal
    if (a.hari === null) return 1
    if (b.hari === null) return -1
    return a.hari - b.hari || b.nominal - a.nominal
  }
  tagihanTerdekat.sort(urutTempo)
  piutangTerdekat.sort(urutTempo)

  // --- Sisa anggaran bulan ini yang belum terpakai ---
  const terpakaiPerKategori = {}
  for (const t of transaksiBulan || []) {
    if (!t || t.deleted || t.jenis !== 'pengeluaran' || !t.kategoriId) continue
    terpakaiPerKategori[t.kategoriId] =
      (terpakaiPerKategori[t.kategoriId] || 0) + Math.max(0, angka(t.jumlah))
  }
  let sisaAnggaranMentah = 0
  let sisaAnggaranKewajiban = 0
  let totalRollover = 0
  const namaKategori = new Map((kategoriList || []).filter(Boolean).map((k) => [k.id, k.nama || '']))
  const seenKat = new Set()
  const budgetsUnik = []
  for (const b of budgets || []) {
    if (!b || b.deleted) continue
    const key = b.kategoriId || b.id
    if (seenKat.has(key)) continue
    seenKat.add(key)
    budgetsUnik.push(b)
  }
  for (const b of budgetsUnik) {
    const limit = Math.max(0, angka(b.limitNominal))
    const rollover = angka(rolloverPerKategori?.[b.kategoriId])
    const terpakai = terpakaiPerKategori[b.kategoriId] || 0
    // Cadangan = tersedia kategori (batas + rollover - terpakai), sama
    // dengan kartu Anggaran: rollover positif adalah uang yang sudah
    // dialokasikan, jadi tidak boleh ikut terhitung aman dibelanjakan;
    // overspend bulan lalu (rollover negatif) mengurangi cadangan.
    // Kategori yang sudah lewat tidak menyisakan cadangan negatif:
    // kelebihan belanjanya sudah memotong saldo rekening.
    const sisa = Math.max(0, limit + rollover - terpakai)
    sisaAnggaranMentah += sisa
    if (namaKategoriKewajiban(namaKategori.get(b.kategoriId) || b.kategoriNama || '')) {
      sisaAnggaranKewajiban += sisa
    }
    totalRollover += rollover
  }
  const anggaranTumpangTindih = Math.min(sisaAnggaranKewajiban, kewajibanBulanIni)
  const sisaAnggaran = Math.max(0, sisaAnggaranMentah - anggaranTumpangTindih)

  const sisaAman = totalSaldo - kewajibanBulanIni - sisaAnggaran
  return {
    totalSaldo,
    kewajibanBulanIni,
    kewajibanBulanDepan,
    sisaAnggaran,
    sisaAnggaranMentah,
    totalRollover,
    anggaranTumpangTindih,
    sisaAnggaranKewajiban,
    anggaranDikecualikan: anggaranTumpangTindih,
    adaAnggaran: budgetsUnik.length > 0,
    sisaAman,
    kekurangan: Math.max(0, -sisaAman),
    sisaHari,
    // Dibulatkan ke bawah: jatah harian tidak pernah menjanjikan lebih
    // dari sisa aman; minus tampil jujur sebagai 0 + kekurangan.
    jatahHarian: sisaAman > 0 ? Math.floor(sisaAman / sisaHari) : 0,
    tagihanTerdekat,
    piutangTerdekat,
  }
}
