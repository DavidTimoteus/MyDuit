import assert from 'node:assert/strict'
import { buatFacadeSupabase } from './supabaseFacade.js'

const AKUN = '11111111-1111-4111-8111-111111111111'
const AKUN2 = '22222222-2222-4222-8222-222222222222'
const KAT = '33333333-3333-4333-8333-333333333333'
const TX = '44444444-4444-4444-8444-444444444444'
const UTANG = '55555555-5555-4555-8555-555555555555'
const BAYAR = '66666666-6666-4666-8666-666666666666'
let urut = 0
const idBaru = () => `77777777-7777-4777-8777-${String(++urut).padStart(12, '0')}`

function buatFacade(baris = {}) {
  const rencana = []
  const facade = buatFacadeSupabase({
    daftar: async (tabel) => baris[tabel] || [],
    jalankan: async (uid, r) => { rencana.push(r); return r.op },
    buatId: idBaru,
  })
  return { facade, rencana }
}

// Tambah akun: saldo awal ikut op insert.
{
  const { facade, rencana } = buatFacade()
  const id = await facade.tambahAkun('u1', { nama: 'BCA', saldoAwal: 50000, tipe: 'Bank' })
  assert.equal(rencana[0].op.tabel, 'akun')
  assert.equal(rencana[0].op.data.saldo_cache, 50000)
  assert.equal(rencana[0].baris[0].data.id, id)
}

// Koreksi saldo: op khusus, bukan op umum yang menolak saldo_cache.
{
  const { facade, rencana } = buatFacade({
    akun: [{ id: AKUN, nama: 'BCA', tipe: 'Bank', saldo_cache: 50000, version: 3 }],
  })
  await facade.updateAkun('u1', AKUN, { nama: 'BCA', tipe: 'Bank', saldo: 45000 })
  assert.equal(rencana[0].op.tipe, 'koreksi_saldo')
  assert.equal(rencana[0].op.data.saldoBaru, 45000)
  assert.equal(rencana[0].op.data.baseVersion, 3)
  assert.equal(rencana[0].baris[0].data.saldo_cache, 45000)
  assert.deepEqual(rencana[0].logKoreksi, { akun_id: AKUN, aksi: 'koreksi saldo', delta: -5000 })
  // Saldo sama: cukup op umum nama/tipe.
  await facade.updateAkun('u1', AKUN, { nama: 'BCA Baru', tipe: 'Bank', saldo: 50000 })
  assert.equal(rencana[1].op.tipe, 'umum')
  assert.equal(rencana[1].op.data.saldo_cache, undefined)
}

// Simpan transaksi retry id sama: tidak ada op kedua (delta tidak dobel).
{
  const { facade, rencana } = buatFacade({
    transaksi: [{
      id: TX, jenis: 'pengeluaran', jumlah: 5000, akun_id: AKUN, kategori_id: KAT,
      tanggal: '2026-12-09', jam: '10:00', catatan: '', version: 1,
    }],
  })
  const id = await facade.simpanTransaksi('u1', {
    id: TX, jenis: 'pengeluaran', jumlah: 5000, akunId: AKUN, kategoriId: KAT, tanggal: '2026-12-09',
  })
  assert.equal(id, TX)
  assert.equal(rencana.length, 0)
}

// Hapus pindah saldo: op khusus + penyesuaian dua akun berlawanan.
{
  const { facade, rencana } = buatFacade({
    transaksi: [{
      id: TX, jenis: 'pindah', jumlah: 20000, akun_id: null, dari_id: AKUN, ke_id: AKUN2,
      kategori_id: null, tanggal: '2026-12-09', jam: '10:00', catatan: '', version: 2,
    }],
  })
  await facade.hapusTransaksi('u1', { id: TX, jenis: 'pindah' })
  assert.equal(rencana[0].op.tipe, 'hapus_pindah_saldo')
  assert.deepEqual(rencana[0].penyesuaianAkun, [
    { akunId: AKUN, delta: 20000 }, { akunId: AKUN2, delta: -20000 },
  ])
  assert.ok(rencana[0].baris[0].data.deleted_at)
}

// Hapus pembayaran utang: sisa pulih sebesar kredit (termasuk potongan).
{
  const { facade, rencana } = buatFacade({
    transaksi: [{
      id: TX, jenis: 'pengeluaran', jumlah: 97500, akun_id: AKUN, kategori_id: KAT,
      utang_id: UTANG, pembayaran_utang_id: BAYAR,
      tanggal: '2026-12-09', jam: '10:00', catatan: '', version: 1,
    }],
    pembayaran_utang: [{
      id: BAYAR, utang_id: UTANG, transaksi_id: TX, akun_id: AKUN,
      jumlah: 97500, kredit: 100000, potongan: 2500, tanggal: '2026-12-09', version: 1,
    }],
    utang: [{
      id: UTANG, nama_pihak: 'Spinjam', arah: 'utang', tipe: 'Cicilan', total: 100000,
      sisa_cache: 0, status: 'Lunas', version: 4,
    }],
  })
  await facade.hapusTransaksi('u1', { id: TX })
  assert.equal(rencana[0].op.tipe, 'hapus_pembayaran_utang')
  const barisUtang = rencana[0].baris.find((b) => b.tabel === 'utang')
  assert.equal(barisUtang.data.sisa_cache, 100000)
  assert.equal(barisUtang.data.status, 'Belum Lunas')
  assert.deepEqual(rencana[0].penyesuaianAkun, [{ akunId: AKUN, delta: 97500 }])
}

// Kategori: yang sudah ada dipakai ulang, tidak dibuat dobel.
{
  const { facade, rencana } = buatFacade({
    kategori: [{ id: KAT, nama: 'Makan', jenis: 'pengeluaran', version: 1 }],
  })
  assert.equal(await facade.ambilAtauBuatKategori('u1', ' makan ', 'pengeluaran'), KAT)
  assert.equal(rencana.length, 0)
  const id = await facade.ambilAtauBuatKategori('u1', 'Transport', 'pengeluaran')
  assert.ok(id)
  assert.equal(rencana[0].op.tabel, 'kategori')
}

// Cek pemakaian kategori dari baris lokal.
{
  const { facade } = buatFacade({
    transaksi: [{ id: TX, kategori_id: KAT }],
    budget: [],
  })
  const pakai = await facade.cekPemakaianKategori('u1', KAT)
  assert.deepEqual(pakai.transaksi, { dipakai: true, jumlah: 1 })
  assert.deepEqual(pakai.budget, { dipakai: false, jumlah: 0 })
}

// Seed kategori: hanya yang belum ada dibuat; panggil ulang tidak dobel.
{
  const { facade, rencana } = buatFacade({
    kategori: [{ id: KAT, nama: 'Gaji', jenis: 'pemasukan', version: 1 }],
  })
  const dibuat = await facade.seedKategori('u1', {
    pemasukan: ['Gaji', 'Bonus'], pengeluaran: ['Makanan'],
  })
  assert.equal(dibuat, true)
  assert.equal(rencana.length, 2)
  assert.ok(rencana.every((r) => r.op.tabel === 'kategori'))
  const { facade: f2, rencana: r2 } = buatFacade({
    kategori: [
      { id: KAT, nama: 'gaji', jenis: 'pemasukan', version: 1 },
      { id: AKUN, nama: 'Bonus', jenis: 'pemasukan', version: 1 },
      { id: AKUN2, nama: 'Makanan', jenis: 'pengeluaran', version: 1 },
    ],
  })
  assert.equal(await f2.seedKategori('u1', {
    pemasukan: ['Gaji', 'Bonus'], pengeluaran: ['Makanan'],
  }), false)
  assert.equal(r2.length, 0)
}

// Anti-duplikat refStruk mode Supabase: baca baris lokal per-UID, abaikan
// yang terhapus dan transaksi yang sedang diedit (excludeId).
{
  const { facade, rencana } = buatFacade({
    transaksi: [
      { id: TX, jenis: 'pengeluaran', jumlah: 5000, akun_id: AKUN, tanggal: '2026-12-09', jam: '10:00', catatan: 'Galon', ref_struk: 'INV-123', version: 1 },
      { id: AKUN2, jenis: 'pengeluaran', jumlah: 7000, akun_id: AKUN, tanggal: '2026-12-08', jam: '09:00', catatan: '', ref_struk: 'INV-HAPUS', deleted_at: '2026-12-09T00:00:00Z', version: 2 },
    ],
  })
  assert.deepEqual(await facade.cariTransaksiByRefStruk('u1', ' INV-123 '),
    { id: TX, tanggal: '2026-12-09', jumlah: 5000, catatan: 'Galon' })
  assert.equal(await facade.cariTransaksiByRefStruk('u1', 'INV-123', TX), null)
  assert.equal(await facade.cariTransaksiByRefStruk('u1', 'INV-HAPUS'), null)
  assert.equal(await facade.cariTransaksiByRefStruk('u1', '  '), null)
  await facade.simpanTransaksi('u1', {
    jenis: 'pengeluaran', jumlah: 9000, akunId: AKUN, tanggal: '2026-12-09', refStruk: 'INV-999',
  })
  assert.equal(rencana[0].baris[0].data.ref_struk, 'INV-999')
}

// F-07: edit transaksi pembayaran utang / pindah saldo lewat jalur umum
// dilarang di klien juga (server menolak konflik) supaya baris optimistis
// tidak merusak sisa/saldo lokal sebelum pop-up konflik muncul.
{
  const { facade, rencana } = buatFacade({
    transaksi: [
      { id: TX, jenis: 'pengeluaran', jumlah: 40000, akun_id: AKUN, utang_id: UTANG, pembayaran_utang_id: BAYAR, tanggal: '2026-12-09', jam: '10:00', catatan: 'Bayar utang', version: 1 },
      { id: AKUN2, jenis: 'pindah', jumlah: 50000, akun_id: null, dari_id: AKUN, ke_id: KAT, tanggal: '2026-12-09', jam: '10:00', catatan: '', version: 1 },
    ],
  })
  await assert.rejects(
    facade.updateTransaksi('u1', { id: TX }, { jenis: 'pengeluaran', jumlah: 1, akunId: AKUN, tanggal: '2026-12-09' }),
    /pembayaran utang/)
  await assert.rejects(
    facade.updateTransaksi('u1', { id: AKUN2 }, { jenis: 'pengeluaran', jumlah: 1, akunId: AKUN, tanggal: '2026-12-09' }),
    /pindah saldo/)
  assert.equal(rencana.length, 0)
}


// Saldo tidak boleh minus: pengeluaran/pindah/bayar ditolak, piutang lolos,
// edit memperhitungkan nominal lama.
{
  const akun=[{id:AKUN,nama:'Go-Pay',tipe:'E-Wallet',saldo_cache:0,version:1},{id:AKUN2,nama:'Dompet',tipe:'Cash',saldo_cache:100000,version:1}]
  const {facade,rencana}=buatFacade({akun,utang:[{id:UTANG,nama_pihak:'Spinjam',arah:'utang',tipe:'Cicilan',total:100000,sisa_cache:100000,version:1}],kategori:[{id:KAT,nama:'Cicilan',jenis:'pengeluaran',version:1}]})
  await assert.rejects(facade.simpanTransaksi('u1',{jenis:'pengeluaran',jumlah:1,akunId:AKUN,tanggal:'2026-12-09'}),/tidak mencukupi/)
  await assert.rejects(facade.pindahSaldo('u1',{dariId:AKUN,keId:AKUN2,jumlah:1,tanggal:'2026-12-09'}),/tidak mencukupi/)
  await assert.rejects(facade.bayarUtang('u1',{utang:{id:UTANG},jumlah:1,tanggal:'2026-12-09',akun:{id:AKUN}}),/tidak mencukupi/)
  assert.equal(rencana.length,0)
}
{
  const {facade}=buatFacade({akun:[{id:AKUN,nama:'Go-Pay',saldo_cache:50000,version:1}],transaksi:[{id:TX,jenis:'pengeluaran',jumlah:40000,akun_id:AKUN,tanggal:'2026-12-09',version:1}]})
  await facade.updateTransaksi('u1',{id:TX},{jenis:'pengeluaran',jumlah:90000,akunId:AKUN,tanggal:'2026-12-09'})
  await assert.rejects(facade.updateTransaksi('u1',{id:TX},{jenis:'pengeluaran',jumlah:90001,akunId:AKUN,tanggal:'2026-12-09'}),/tidak mencukupi/)
}
// Piutang baru memotong saldo sumber dana tepat sekali lewat transaksi
// pengeluaran kategori Piutang; edit piutang lama tidak memotong lagi.
{
  const baris = {
    akun: [{ id: AKUN, nama: 'Dompet', tipe: 'Cash', saldo_cache: 100000, version: 1 }],
    kategori: [{ id: KAT, nama: 'Piutang', jenis: 'pengeluaran', version: 1 }],
  }
  const { facade, rencana } = buatFacade(baris)
  await assert.rejects(
    facade.simpanUtang('u1', { namaPihak: 'Mas Dani', total: 32000, tipe: 'Utang', arah: 'piutang', tglJatuhTempo: null }),
    /sumber dana/i)
  await assert.rejects(
    facade.simpanUtang('u1', { namaPihak: 'Mas Dani', total: 100001, tipe: 'Utang', arah: 'piutang', sumberDanaId: AKUN }),
    /tidak mencukupi/)
  assert.equal(rencana.length, 0)
  await assert.rejects(
    facade.simpanUtang('u1', { namaPihak: 'Mas Dani', total: 1000, tipe: 'Utang', arah: 'piutang', sumberDanaId: AKUN, tglDiberikan: '2999-01-01' }),
    /masa depan/i)
  assert.equal(rencana.length, 0)
  const utangId = await facade.simpanUtang('u1', {
    namaPihak: 'Mas Dani', total: 32000, tipe: 'Utang', arah: 'piutang',
    tglJatuhTempo: null, tglDiberikan: '2026-12-05', sumberDanaId: AKUN,
  })
  assert.equal(rencana.length, 2)
  assert.equal(rencana[0].op.tabel, 'utang')
  assert.equal(rencana[0].baris[0].data.id, utangId)
  assert.equal(rencana[0].baris[0].data.tgl_jatuh_tempo, null)
  assert.equal(rencana[0].baris[0].data.tgl_diberikan, '2026-12-05')
  assert.equal(rencana[0].op.data.tgl_diberikan, '2026-12-05')
  assert.equal(rencana[1].op.tipe, 'transaksi')
  assert.equal(rencana[1].op.data.jenis, 'pengeluaran')
  assert.equal(rencana[1].op.data.jumlah, 32000)
  assert.equal(rencana[1].op.data.akun_id, AKUN)
  assert.equal(rencana[1].op.data.kategori_id, KAT)
  assert.equal(rencana[1].op.data.catatan, 'Beri piutang Mas Dani')
  assert.equal(rencana[1].op.data.tanggal, '2026-12-05')
  assert.equal(rencana[1].op.data.jam, '00:00')
  assert.deepEqual(rencana[1].penyesuaianAkun, [{ akunId: AKUN, delta: -32000 }])
}
{
  const { facade, rencana } = buatFacade({
    akun: [{ id: AKUN, nama: 'Dompet', tipe: 'Cash', saldo_cache: 100000, version: 1 }],
    utang: [{ id: UTANG, nama_pihak: 'Mas Dani', arah: 'piutang', tipe: 'Utang', total: 32000, sisa_cache: 32000, version: 1 }],
  })
  await facade.simpanUtang('u1', {
    id: UTANG, namaPihak: 'Mas Dani', total: 32000, tipe: 'Utang', arah: 'piutang',
    tglJatuhTempo: null, sumberDanaId: AKUN,
  })
  assert.equal(rencana.length, 1)
  assert.equal(rencana[0].op.tabel, 'utang')
  assert.equal(rencana[0].baris[0].data.tgl_jatuh_tempo, null)
}
// Koreksi tanggal diberikan: transaksi beri yang cocok unik ikut bergeser,
// saldo tidak dipotong lagi; ambigu = transaksi tidak disentuh.
{
  const { facade, rencana } = buatFacade({
    akun: [{ id: AKUN, nama: 'Dompet', tipe: 'Cash', saldo_cache: 100000, version: 1 }],
    utang: [{ id: UTANG, nama_pihak: 'Mas Dani', arah: 'piutang', tipe: 'Utang', total: 32000, sisa_cache: 32000, tgl_diberikan: '2026-12-05', version: 1 }],
    transaksi: [{ id: TX, jenis: 'pengeluaran', jumlah: 32000, akun_id: AKUN, kategori_id: KAT, tanggal: '2026-12-05', jam: '00:00', catatan: 'Beri piutang Mas Dani', version: 1 }],
  })
  await facade.simpanUtang('u1', {
    id: UTANG, namaPihak: 'Mas Dani', total: 32000, tipe: 'Utang', arah: 'piutang',
    tglJatuhTempo: null, tglDiberikan: '2026-12-01',
  })
  assert.equal(rencana.length, 2)
  assert.equal(rencana[0].baris[0].data.tgl_diberikan, '2026-12-01')
  assert.equal(rencana[1].op.tipe, 'transaksi')
  assert.equal(rencana[1].op.data.tanggal, '2026-12-01')
  assert.deepEqual(rencana[1].penyesuaianAkun, [])
}
{
  const txSama = { jenis: 'pengeluaran', jumlah: 32000, akun_id: AKUN, kategori_id: KAT, tanggal: '2026-12-05', jam: '00:00', catatan: 'Beri piutang Mas Dani', version: 1 }
  const { facade, rencana } = buatFacade({
    akun: [{ id: AKUN, nama: 'Dompet', tipe: 'Cash', saldo_cache: 100000, version: 1 }],
    utang: [{ id: UTANG, nama_pihak: 'Mas Dani', arah: 'piutang', tipe: 'Utang', total: 32000, sisa_cache: 32000, tgl_diberikan: '2026-12-05', version: 1 }],
    transaksi: [{ id: TX, ...txSama }, { id: AKUN2, ...txSama }],
  })
  await facade.simpanUtang('u1', {
    id: UTANG, namaPihak: 'Mas Dani', total: 32000, tipe: 'Utang', arah: 'piutang',
    tglJatuhTempo: null, tglDiberikan: '2026-12-01',
  })
  assert.equal(rencana.length, 1)
}
console.log('supabaseFacade: semua tes lulus')
