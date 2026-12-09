// Gabungkan migrasi Supabase yang belum terpasang di produksi (0004+) menjadi
// SATU file SQL sekali paste di SQL Editor, dibungkus satu transaksi:
// gagal di tengah = rollback semua, tidak ada apply setengah jadi.
//
// Sumber kebenaran tetap supabase/migrations/*.sql. File gabungan adalah
// hasil generate — jangan edit tangan. Regenerate:
//   node scripts/gabung-migrasi-supabase.mjs
// Cek drift (dipakai tes):
//   node scripts/gabung-migrasi-supabase.mjs --cek
//
// Sesudah paste & Run di SQL Editor, buktikan dari luar:
//   npm run test:platform
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const akar = join(dirname(fileURLToPath(import.meta.url)), '..')
const dirMigrasi = join(akar, 'supabase', 'migrations')

// Produksi terverifikasi baru sampai 0003 (uji-platform 9 Des 2026).
const VERSI_AWAL = 4

export function daftarMigrasi() {
  return readdirSync(dirMigrasi)
    .filter((n) => /^\d{12}_.*\.sql$/.test(n))
    .sort()
    .filter((n) => Number(n.slice(8, 12)) >= VERSI_AWAL)
}

export function namaGabungan(daftar) {
  const awal = daftar[0].slice(8, 12)
  const akhir = daftar[daftar.length - 1].slice(8, 12)
  return `terapkan-${awal}-${akhir}.sql`
}

export function bangunGabungan() {
  const daftar = daftarMigrasi()
  const bagian = daftar.map((nama) => {
    const isi = readFileSync(join(dirMigrasi, nama), 'utf8').trimEnd()
    return `-- ===== ${nama} =====\n${isi}\n`
  })
  const kepala = [
    '-- HASIL GENERATE — JANGAN EDIT TANGAN.',
    `-- Gabungan migrasi ${daftar[0].slice(8, 12)}-${daftar[daftar.length - 1].slice(8, 12)} MyDuit, satu transaksi.`,
    '-- Paste utuh ke Supabase SQL Editor lalu Run SEKALI.',
    '-- Gagal di tengah = rollback semua (tidak setengah jadi).',
    '-- Sesudahnya buktikan: npm run test:platform',
    '-- Regenerate: node scripts/gabung-migrasi-supabase.mjs',
    '',
    'begin;',
    '',
  ].join('\n')
  return { nama: namaGabungan(daftar), isi: `${kepala}${bagian.join('\n')}commit;\n` }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { nama, isi } = bangunGabungan()
  const tujuan = join(akar, 'supabase', nama)
  if (process.argv.includes('--cek')) {
    if (!existsSync(tujuan) || readFileSync(tujuan, 'utf8') !== isi) {
      console.error(`DRIFT: supabase/${nama} tidak sama dengan gabungan migrasi. Jalankan: node scripts/gabung-migrasi-supabase.mjs`)
      process.exit(1)
    }
    console.log(`gabungan migrasi sinkron: supabase/${nama}`)
  } else {
    writeFileSync(tujuan, isi)
    console.log(`ditulis supabase/${nama} (${isi.length} byte)`)
  }
}
