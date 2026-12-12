// Normalisasi data backup sebelum restore/export.
//
// Masalah nyata (backup Boss, 8 Des 2026): satu file berisi dokumen dua
// skema untuk entitas yang sama — skema lama GAS (field Kapital: Nama,
// Nominal, UtangID, ID) dan skema baru (nama, jumlah, utangId). Restore
// lama menulis semuanya apa adanya; allowlist membuang field Kapital
// sehingga dokumen lama jadi dokumen hantu serba kosong (duplikat + null).
//
// Di sini: field lama dipetakan ke skema baru, dokumen didedupe per ID
// kanonis (field `ID` lama menunjuk ID dokumen baru), dan pembayaran
// utang ditautkan ke transaksinya lewat utangId/pembayaranUtangId/
// transaksiId — bukan pola catatan.

const PETA_LEGACY = {
  akun: { Nama: 'nama', Tipe: 'tipe', Saldo: 'saldo', CreatedAt: 'createdAt', UpdatedAt: 'updatedAt' },
  kategori: { Nama: 'nama', Jenis: 'jenis' },
  transaksi: {
    Nominal: 'jumlah', Jenis: 'jenis', KategoriID: 'kategoriId', AkunID: 'akunId',
    AkunTujuanID: 'keId', Tanggal: 'tanggal', Keterangan: 'catatan', UtangID: 'utangId',
  },
  utang: {
    NamaPihak: 'namaPihak', Deskripsi: 'deskripsi', Total: 'total', Tipe: 'tipe',
    Status: 'status', TglJatuhTempo: 'tglJatuhTempo', TglDiberikan: 'tglDiberikan', CicilanPerBulan: 'cicilanPerBulan',
  },
  budget: {},
  pembayaranUtang: {},
  mutasiLog: {},
}

function petakanLegacy(koleksi, item) {
  const peta = PETA_LEGACY[koleksi] || {}
  const out = { ...item }
  for (const [lama, baru] of Object.entries(peta)) {
    if (out[baru] === undefined && out[lama] !== undefined) out[baru] = out[lama]
    delete out[lama]
  }
  delete out.ID
  delete out.SaldoAwal
  if (koleksi === 'kategori' && item.Aktif !== undefined) {
    if (out.deleted === undefined) out.deleted = !item.Aktif
    delete out.Aktif
  }
  if (koleksi === 'transaksi' && typeof out.jenis === 'string') {
    out.jenis = out.jenis.trim().toLowerCase()
  }
  if (koleksi === 'utang' && out.sisa === undefined) {
    out.sisa = out.status === 'Lunas' ? 0 : out.total
  }
  // Nilai null/kosong pada tautan = tidak tertaut; buang supaya tidak
  // menimpa tautan yang benar saat merge.
  for (const k of ['utangId', 'pembayaranUtangId', 'transaksiId']) {
    if (out[k] === null || out[k] === '') delete out[k]
  }
  return out
}

export function normalisasiDataBackup(data) {
  const hasil = {}
  for (const [koleksi, arr] of Object.entries(data || {})) {
    if (!Array.isArray(arr)) {
      hasil[koleksi] = arr
      continue
    }
    const perId = new Map()
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue
      const idKanonis = String(item.ID || item.id || '').trim()
      if (!idKanonis) continue
      const bersih = { ...petakanLegacy(koleksi, item), id: idKanonis }
      const lama = perId.get(idKanonis)
      if (!lama) {
        perId.set(idKanonis, bersih)
      } else if (lama.__legacy && !item.ID) {
        // Versi skema baru menang atas versi lama untuk entitas yang sama.
        perId.set(idKanonis, bersih)
      }
      if (item.ID) {
        const tersimpan = perId.get(idKanonis)
        if (tersimpan === bersih) tersimpan.__legacy = true
      }
    }
    hasil[koleksi] = [...perId.values()].map(({ __legacy, ...rest }) => rest)
  }

  // Tautkan pembayaran utang ke transaksinya lewat ID.
  const transaksi = hasil.transaksi || []
  const pembayaran = hasil.pembayaranUtang || []
  const utangById = new Map((hasil.utang || []).map((u) => [u.id, u]))
  const kategoriBayarUntuk = (pihak) => {
    const nama = pihak?.arah === 'piutang' ? 'Piutang' : pihak?.tipe === 'Cicilan' ? 'Cicilan' : 'Utang'
    return (hasil.kategori || []).find((k) => !k.deleted && (k.nama || '').toLowerCase() === nama.toLowerCase())
      || (hasil.kategori || []).find((k) => !k.deleted && /^pembayaran$/i.test(k.nama || ''))
  }
  const terpakai = new Set(transaksi.filter((t) => t.pembayaranUtangId).map((t) => t.id))

  for (const bayar of pembayaran) {
    if (bayar.deleted) continue
    let tx = transaksi.find((t) => t.id === bayar.transaksiId)
    if (!tx) {
      const pihak = (utangById.get(bayar.utangId)?.namaPihak || '').toLowerCase()
      const kandidat = transaksi.filter(
        (t) => !t.deleted && !terpakai.has(t.id) && t.tanggal === bayar.tanggal && Number(t.jumlah) === Number(bayar.jumlah),
      )
      tx =
        kandidat.find((t) => pihak && (t.catatan || '').toLowerCase().includes(pihak)) ||
        kandidat.find((t) => /^(bayar (utang|cicilan)|terima piutang)\b/i.test(t.catatan || '')) ||
        (kandidat.length === 1 ? kandidat[0] : null)
    }
    if (!tx) {
      // Pembayaran tanpa transaksi: buat transaksinya supaya pembayaran
      // tampil di riwayat. ID deterministik agar restore ulang tidak dobel.
      const pihak = utangById.get(bayar.utangId)
      tx = {
        id: `bayar-${bayar.id}`,
        jumlah: bayar.jumlah,
        jenis: pihak?.arah === 'piutang' ? 'pemasukan' : 'pengeluaran',
        kategoriId: kategoriBayarUntuk(pihak)?.id,
        akunId: bayar.akunId || undefined,
        tanggal: bayar.tanggal,
        jam: bayar.jam || '00:00',
        catatan: pihak?.arah === 'piutang' ? `Terima piutang ${pihak?.namaPihak || ''}`.trim() : `Bayar ${pihak?.tipe === 'Cicilan' ? 'cicilan' : 'utang'} ${pihak?.namaPihak || ''}`.trim(),
        deleted: false,
        createdAt: bayar.createdAt,
      }
      transaksi.push(tx)
    }
    tx.utangId = bayar.utangId
    tx.pembayaranUtangId = bayar.id
    if (!tx.jam) tx.jam = bayar.jam || '00:00'
    if (!bayar.jam) bayar.jam = tx.jam
    bayar.transaksiId = tx.id
    terpakai.add(tx.id)
  }
  // Transaksi manual pembayaran cicilan berpotongan: catatan menyebut pihak,
  // nominal 90-100% cicilan per bulan, belum tertaut. Tautkan sebagai
  // pembayaran dengan kredit penuh; kas tetap nominal transaksi.
  for (const tx of transaksi) {
    if (tx.deleted || tx.utangId || tx.jenis !== 'pengeluaran') continue
    const catatan = (tx.catatan || '').toLowerCase()
    const utang = (hasil.utang || []).find(
      (u) => !u.deleted && u.tipe === 'Cicilan' && u.cicilanPerBulan > 0 &&
        catatan.includes((u.namaPihak || '').toLowerCase()) &&
        tx.jumlah < u.cicilanPerBulan && tx.jumlah >= u.cicilanPerBulan * 0.9,
    )
    if (!utang) continue
    const bayar = {
      id: `bayar-${tx.id}`,
      utangId: utang.id,
      transaksiId: tx.id,
      akunId: tx.akunId,
      jumlah: tx.jumlah,
      kredit: utang.cicilanPerBulan,
      potongan: utang.cicilanPerBulan - tx.jumlah,
      tanggal: tx.tanggal,
      jam: tx.jam || '00:00',
      deleted: false,
      createdAt: tx.createdAt,
    }
    pembayaran.push(bayar)
    tx.utangId = utang.id
    tx.pembayaranUtangId = bayar.id
    utang.sisa = Math.max(0, (utang.sisa ?? utang.total) - bayar.kredit)
  }
  hasil.pembayaranUtang = pembayaran

  // Log mutasi yatim (transaksi sudah tidak ada) dibuang.
  if (Array.isArray(hasil.mutasiLog)) {
    const txIds = new Set(transaksi.map((t) => t.id))
    hasil.mutasiLog = hasil.mutasiLog.filter((m) => !m.transaksiId || txIds.has(m.transaksiId))
  }
  hasil.transaksi = transaksi
  return hasil
}
