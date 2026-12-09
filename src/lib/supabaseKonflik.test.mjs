// F-06: buang konflik + pulihkan cache lokal dari server.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buangKonflikPulihkanServer } from './supabaseSync.js'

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
  assert.match(ui, /Konflik sinkronisasi/)
  assert.match(ui, /Buang Konflik, Pulihkan dari Server/)
  assert.match(ui, /onClick=\{\(\) => buangKonflik\(op\.opId\)\}/)
}
