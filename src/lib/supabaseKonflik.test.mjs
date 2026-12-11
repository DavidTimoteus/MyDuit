// F-06: buang konflik + pulihkan cache lokal dari server.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buangKonflikPulihkanServer, pakaiVersiSayaKonflik } from './supabaseSync.js'

const adaptor = { tarikPerubahan: async () => ({ baris: [] }), pastikanMigrasiLengkap: async () => {} }

// Urutan wajib: hapus konflik -> reset kursor akun/utang -> pull penuh.
{
  const urutan = []
  const hasil = await buangKonflikPulihkanServer(adaptor, 'uid-a', 'op-1', {
    hapusKonflik: async (uid, opId) => urutan.push(`hapus:${uid}:${opId}`),
    resetKursorCache: async (uid) => urutan.push(`reset:${uid}`),
    tarikSemua: async (_adaptor, uid) => { urutan.push(`tarik:${uid}`); return 7 },
    daftarKonflik: async () => [],
  })
  assert.deepEqual(urutan, ['hapus:uid-a:op-1', 'reset:uid-a', 'tarik:uid-a'])
  assert.deepEqual(hasil, { opId: 'op-1', ditarik: 7, konflikTersimpan: [] })
}

// Validasi fail-closed: tanpa opId/adaptor tidak ada yang dihapus.
{
  let dihapus = 0
  const deps = { hapusKonflik: async () => { dihapus++ } }
  await assert.rejects(() => buangKonflikPulihkanServer(adaptor, 'uid-a', '', deps), /opId/)
  await assert.rejects(() => buangKonflikPulihkanServer(null, 'uid-a', 'op-1', deps), /adaptor/)
  await assert.rejects(() => buangKonflikPulihkanServer(adaptor, '', 'op-1', deps), /PERLU_LOGIN|sesi/)
  assert.equal(dihapus, 0)
}

// Pull gagal: error diteruskan, tetapi konflik terbuang + kursor ter-reset
// sehingga pull berikutnya tetap memulihkan saldo_cache dari server.
{
  const urutan = []
  await assert.rejects(
    () => buangKonflikPulihkanServer(adaptor, 'uid-a', 'op-2', {
      hapusKonflik: async () => urutan.push('hapus'),
      resetKursorCache: async () => urutan.push('reset'),
      tarikSemua: async () => { throw new Error('jaringan putus') },
      daftarKonflik: async () => [],
    }),
    /jaringan putus/,
  )
  assert.deepEqual(urutan, ['hapus', 'reset'])
}

console.log('supabaseKonflik: semua tes lulus')

// Gerbang migrasi sebelum konflik dibuang: gerbang gagal = konflik utuh.
{
  let dihapus = 0
  for (const adaptorGerbang of [
    { tarikPerubahan: async () => ({ baris: [] }) },
    { tarikPerubahan: async () => ({ baris: [] }), pastikanMigrasiLengkap: async () => { throw new Error('MIGRASI_BELUM_LENGKAP: uji') } },
  ]) {
    await assert.rejects(
      () => buangKonflikPulihkanServer(adaptorGerbang, 'uid-a', 'op-3', { hapusKonflik: async () => { dihapus++ } }),
      /pastikanMigrasiLengkap|MIGRASI_BELUM_LENGKAP/,
    )
  }
  assert.equal(dihapus, 0)
}

// UI lokal: konflik dua sesi dimunculkan untuk keputusan manual, bukan
// dihapus otomatis (kontrak sumber PeriksaData).
{
  const ui = readFileSync(new URL('../features/backup/PeriksaData.jsx', import.meta.url), 'utf8')
  assert.match(ui, /periksa_konflik_desc/) // teksnya di i18n.js (ID+EN), bukan lagi literal di JSX
  assert.match(ui, /periksa_buang_konflik/)
  assert.match(ui, /onClick=\{\(\) => buangKonflik\(op\.opId\)\}/)
}

// Pakai versi saya: bentrok lagi TIDAK boleh diam (bug Boss 10 Des 20:31,
// kartu konflik hapus pembayaran utang kembali identik tanpa pesan).
{
  const op = { opId: 'op-hapus', tipe: 'hapus_pembayaran_utang', dibuat: 1,
    data: { transaksiId: 't1', pembayaranId: 'p1', utangId: 'u1', akunId: 'a1', baseVersion: 2 },
    hasil: { status: 'konflik', alasan: 'pembayaran_sudah_terhapus' } }
  const adaptorSaya = { ...adaptor, bacaVersiBaris: async () => 7 }
  await assert.rejects(
    () => pakaiVersiSayaKonflik(adaptorSaya, 'uid-a', 'op-hapus', {
      daftarKonflik: async () => [op],
      antreOp: async () => {},
      hapusKonflik: async () => {},
      sinkronSupabase: async () => ({ terkirim: 1, konflik: [{ ...op, opId: 'op-baru' }], konflikTersimpan: [{ ...op, opId: 'op-baru' }] }),
    }),
    /bentrok lagi|sudah terhapus/,
  )
}

// Pakai versi saya memakai versi server TERBARU, bukan version_server
// basi dari hasil konflik lama.
{
  const op = { opId: 'op-hapus2', tipe: 'hapus_pembayaran_utang', dibuat: 1,
    data: { transaksiId: 't1', baseVersion: 2 },
    hasil: { status: 'konflik', version_server: 3 } }
  let antre = null
  const adaptorSaya = { ...adaptor, bacaVersiBaris: async () => 9 }
  await pakaiVersiSayaKonflik(adaptorSaya, 'uid-a', 'op-hapus2', {
    daftarKonflik: async () => [op],
    antreOp: async (_uid, baru) => { antre = baru },
    hapusKonflik: async () => {},
    sinkronSupabase: async () => ({ terkirim: 1, konflik: [], konflikTersimpan: [] }),
  })
  assert.equal(antre.data.baseVersion, 9)
}

// Target hapus sudah tidak ada di server = tujuan tercapai: konflik
// dibuang + cache dipulihkan, tanpa antre ulang yang pasti gagal.
{
  const op = { opId: 'op-hapus3', tipe: 'hapus_pembayaran_utang', dibuat: 1,
    data: { transaksiId: 't-hilang', baseVersion: 2 },
    hasil: { status: 'tidak_ditemukan' } }
  const urutan = []
  const adaptorSaya = { ...adaptor, bacaVersiBaris: async () => null }
  const hasil = await pakaiVersiSayaKonflik(adaptorSaya, 'uid-a', 'op-hapus3', {
    daftarKonflik: async () => [op],
    antreOp: async () => { throw new Error('tidak boleh antre ulang') },
    hapusKonflik: async () => urutan.push('hapus'),
    resetKursorCache: async () => urutan.push('reset'),
    tarikSemua: async () => { urutan.push('tarik'); return 3 },
    sinkronSupabase: async () => { throw new Error('tidak boleh sinkron op') },
  })
  assert.deepEqual(urutan, ['hapus', 'reset', 'tarik'])
  assert.equal(hasil.sudahTercapai, true)
}

// Sinkron gagal sesudah antre ulang: user diberi tahu op masih antre,
// bukan diam seolah selesai.
{
  const op = { opId: 'op-hapus4', tipe: 'hapus_pembayaran_utang', dibuat: 1,
    data: { transaksiId: 't1', baseVersion: 2 },
    hasil: { status: 'konflik', version_server: 3 } }
  const adaptorSaya = { ...adaptor, bacaVersiBaris: async () => 3 }
  await assert.rejects(
    () => pakaiVersiSayaKonflik(adaptorSaya, 'uid-a', 'op-hapus4', {
      daftarKonflik: async () => [op],
      antreOp: async () => {},
      hapusKonflik: async () => {},
      sinkronSupabase: async () => ({ terkirim: 0, konflik: [], gagal: new Error('jaringan putus'), sisa: 1, konflikTersimpan: [] }),
    }),
    /antre|jaringan/,
  )
}
console.log('pakaiVersiSayaKonflik: semua tes lulus')
