// Outbox offline per baris di IndexedDB (Fase 2 migrasi Supabase).
// Konflik dipindah ke store persisten dalam transaksi IndexedDB yang sama
// dengan penghapusan dari antrean, jadi reload tidak menghilangkan konflik.
// Nama database per-UID (audit V-04): antrean akun A tidak pernah terbaca
// atau terkirim sebagai milik akun B di perangkat yang sama. Database lama
// bernama global tidak dimigrasikan otomatis karena pemiliknya tidak bisa
// dibuktikan; isinya dibiarkan utuh, tidak dihapus.
import { t as tr } from './i18n.js'

const STORE = 'ops'
const STORE_KONFLIK = 'konflik'

export function namaDbOutbox(uid) {
  if (!uid || !String(uid).trim()) throw new Error('uid wajib untuk outbox Supabase')
  return `myduit-outbox-${String(uid).trim()}`
}

const dbTerbuka = new Map()
function bukaDb(uid) {
  if (dbTerbuka.has(uid)) return dbTerbuka.get(uid)
  const janji = new Promise((resolve, reject) => {
    const req = indexedDB.open(namaDbOutbox(uid), 2)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'opId' })
      if (!db.objectStoreNames.contains(STORE_KONFLIK)) db.createObjectStore(STORE_KONFLIK, { keyPath: 'opId' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  dbTerbuka.set(uid, janji)
  janji.catch(() => dbTerbuka.delete(uid))
  return janji
}
async function transaksi(uid, stores, mode, fn) {
  const db = await bukaDb(uid)
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode)
    const hasil = fn(tx)
    tx.oncomplete = () => resolve(hasil?.result)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}
// Urutan antrean = urutan penerapan di server (daftarStore mengurutkan
// `dibuat`). Date.now() beresolusi milidetik: op berurutan cepat (impor
// CSV massal) bisa berbagi milidetik yang sama dan urutannya jadi acak
// mengikuti kunci IndexedDB — pengeluaran bisa diterapkan sebelum
// pemasukan pasangannya dan ditolak guard saldo server. Monotonik per
// sesi menjamin urutan panggil = urutan kirim.
let dibuatTerakhir = 0
export function dibuatBerikutnya() {
  dibuatTerakhir = Math.max(Date.now(), dibuatTerakhir + 1)
  return dibuatTerakhir
}

export async function antreOp(uid, op) {
  const lengkap = { opId: crypto.randomUUID(), dibuat: dibuatBerikutnya(), percobaan: 0, ...op }
  await transaksi(uid, [STORE], 'readwrite', (tx) => tx.objectStore(STORE).put(lengkap))
  return lengkap
}
async function daftarStore(uid, store) {
  const db = await bukaDb(uid)
  const semua = await new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return semua.sort((a, b) => a.dibuat - b.dibuat)
}
export function daftarOp(uid) { return daftarStore(uid, STORE) }
export function daftarKonflik(uid) { return daftarStore(uid, STORE_KONFLIK) }
// F-12: ringkasan murni untuk peringatan "data belum tersinkron" di
// laporan/PDF/statistik. Angka negatif/NaN dari pemanggil dijepit ke 0.
export function ringkasBelumSync(jumlahPending, jumlahKonflik) {
  const bersih = (n) => Math.max(0, Math.floor(Number(n) || 0))
  const pending = bersih(jumlahPending)
  const konflik = bersih(jumlahKonflik)
  const total = pending + konflik
  return {
    pending,
    konflik,
    total,
    teks: total === 0
      ? null
      : tr('sync_belum_tersinkron', { total, pending, konflik }),
  }
}
// Baca outbox per-UID. Gagal baca TIDAK boleh terlihat seperti "sudah sync":
// pemanggil menerima gagalPeriksa + teks peringatan (fail-closed untuk
// klaim final, bukan memblokir ekspor).
export async function statusBelumSync(uid) {
  try {
    const [ops, konflik] = await Promise.all([daftarOp(uid), daftarKonflik(uid)])
    return ringkasBelumSync(ops.length, konflik.length)
  } catch {
    return {
      pending: 0,
      konflik: 0,
      total: 0,
      gagalPeriksa: true,
      teks: tr('sync_gagal_periksa_laporan'),
    }
  }
}
export async function hapusOp(uid, opId) {
  await transaksi(uid, [STORE], 'readwrite', (tx) => tx.objectStore(STORE).delete(opId))
}
export async function hapusKonflik(uid, opId) {
  await transaksi(uid, [STORE_KONFLIK], 'readwrite', (tx) => tx.objectStore(STORE_KONFLIK).delete(opId))
}
// Untuk alur "keluar & hapus lokal": hanya database milik uid itu yang hilang.
export function hapusDbOutbox(uid) {
  const terbuka = dbTerbuka.get(uid)
  dbTerbuka.delete(uid)
  terbuka?.then((db) => db.close()).catch(() => {})
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(namaDbOutbox(uid))
    req.onsuccess = () => resolve(true)
    req.onerror = () => reject(req.error)
    req.onblocked = () => resolve(false)
  })
}
export async function mintaStoragePersisten() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist()
  } catch { /* abaikan */ }
  return false
}
// F-06 op racun sisi klien: RPC bertipe (bayar/pindah/koreksi/hapus
// khusus) menolak payload tidak sah di PostgREST sebelum fungsi jalan,
// jadi handler tidak_valid server (0027-0030) tidak pernah tercapai dan
// exception-nya memacetkan antrean selamanya. SQLSTATE kelas data/
// integritas ini deterministik untuk payload yang sama: op dipindah ke
// konflik manual (pop-up user), antrean lanjut. Auth (401/403), fungsi
// belum terpasang (404/PGRST202), rate-limit, 5xx, dan jaringan tetap
// retry — itu bukan keputusan user dan bisa pulih sendiri.
const KODE_OP_DETERMINISTIK = new Set([
  '22P02', // invalid_text_representation (uuid/angka/boolean)
  '22007', '22008', // invalid_datetime_format / overflow
  '22003', // numeric_value_out_of_range
  '22001', // string_data_right_truncation
  '22023', // invalid_parameter_value
  '22004', // null_value_not_allowed
  '22012', // division_by_zero
  '22021', '22P05', // character_not_in_repertoire / untranslatable_character
  '22025', '2201B', // invalid_escape_sequence / invalid_regular_expression
  '42804', // datatype_mismatch (tipe argumen RPC salah, mis. jumlah objek)
  '23502', '23514', // not_null / check violation
])
// PostgREST memetakan foreign_key_violation (23503) dan
// unique_violation (23505) ke HTTP 409, bukan 400
// (docs.postgrest.org references/errors). Tanpa ini op bertipe yang
// menabrak FK komposit/unik lolos klasifikasi dan di-retry selamanya.
const KODE_OP_KONFLIK_DETERMINISTIK = new Set(['23503', '23505', '23P01'])
export function galatOpDeterministik(galat) {
  // Pemetaan HTTP PostgREST untuk kelas integritas bisa 400 atau 409
  // tergantung jalur RPC; kode SQLSTATE-nya yang menentukan, bukan
  // statusnya. Di luar 400/409 (auth, rate-limit, 5xx, jaringan)
  // tetap retry: itu bukan keputusan user.
  if (galat?.statusHttp !== 400 && galat?.statusHttp !== 409) return false
  return KODE_OP_DETERMINISTIK.has(galat?.kodeSupabase)
    || KODE_OP_KONFLIK_DETERMINISTIK.has(galat?.kodeSupabase)
}
export function keputusanHasilOp(hasil) {
  if (hasil?.status === 'ok' || hasil?.status === 'duplikat') return 'hapus'
  if (hasil?.status === 'proses') return 'coba-lagi'
  return 'konflik'
}
// Kunci baris yang masih punya op tertunda, untuk menjaga pull (audit V-10).
export function kunciOpTertunda(ops) {
  const kunci = new Set()
  const tambah = (tabel, id) => { if (id) kunci.add(`${tabel}:${id}`) }
  for (const op of ops || []) {
    const tabel = op.tabel || (op.tipe === 'transaksi' ? 'transaksi' : null)
    if (tabel && op.id) tambah(tabel, op.id)
    const d = op.data || {}
    // Semua baris yang diubah optimistis oleh op ini dilindungi dari pull,
    // termasuk akun penyesuaian saldo dan baris terkait op khusus.
    tambah('transaksi', d.transaksiId)
    tambah('pembayaran_utang', d.pembayaranId)
    tambah('utang', d.utangId)
    tambah('akun', d.akunId)
    tambah('akun', d.akun_id)
    tambah('akun', d.akun_lama_id)
    tambah('akun', d.dariId)
    tambah('akun', d.keId)
    tambah('investasi_aset', d.asetId)
    tambah('investasi_aset', d.asetTujuanId)
    tambah('investasi_transaksi', d.investasiId)
    tambah('transaksi', d.txPokokId)
    tambah('transaksi', d.txPokokTujuanId)
    tambah('transaksi', d.txFeeId)
    tambah('transaksi', d.txHasilId)
    // Koreksi investasi (0044) mengubah banyak baris sekaligus: semua
    // transaksi investasi + baris tunai + rekening terdampak dilindungi
    // dari pull sampai op selesai/konflik diputuskan.
    tambah('akun', d.akunLamaId)
    for (const id of d.terdampakInvestasiIds || []) tambah('investasi_transaksi', id)
    for (const id of d.terdampakTxIds || []) tambah('transaksi', id)
    for (const id of d.terdampakAkunIds || []) tambah('akun', id)
    for (const id of Object.values(d.txBaruIds || {})) tambah('transaksi', id)
  }
  return kunci
}
// Kirim berurutan. Op transaksi/umum berurutan dikirim batch (maks 100,
// satu RTT) bila pengirimBatch tersedia; urutan & keputusan per op sama
// seperti sekuensial. RPC batch belum terpasang (404/PGRST202) -> fallback
// sekuensial untuk sisa antrean. Gagal jaringan/status proses: op tetap di
// antrean dan sinkron berhenti agar urutan tidak rusak.
let batchTidakAda = false // RPC batch belum terpasang: jangan coba lagi sesi ini
export async function sinkronOutbox(uid, pengirim, pengirimBatch = null) {
  const ops = await daftarOp(uid)
  const konflik = []
  let terkirim = 0
  let batchAktif = typeof pengirimBatch === 'function' && !batchTidakAda
  const prosesHasil = async (op, hasil) => {
    const keputusan = keputusanHasilOp(hasil)
    if (keputusan === 'coba-lagi') {
      await transaksi(uid, [STORE], 'readwrite', (tx) => tx.objectStore(STORE).put({
        ...op, percobaan: (op.percobaan || 0) + 1, percobaanTerakhir: Date.now(),
      }))
      return false
    }
    if (keputusan === 'konflik') {
      const catatan = { ...op, hasil, konflikPada: Date.now() }
      await transaksi(uid, [STORE, STORE_KONFLIK], 'readwrite', (tx) => {
        tx.objectStore(STORE_KONFLIK).put(catatan)
        tx.objectStore(STORE).delete(op.opId)
      })
      konflik.push(catatan)
    } else {
      await hapusOp(uid, op.opId)
    }
    terkirim++
    return true
  }
  let i = 0
  while (i < ops.length) {
    const op = ops[i]
    if (batchAktif && (op.tipe === 'transaksi' || op.tipe === 'umum')) {
      const segmen = []
      while (i + segmen.length < ops.length && segmen.length < 100
        && ['transaksi', 'umum'].includes(ops[i + segmen.length].tipe)) {
        segmen.push(ops[i + segmen.length])
      }
      let hasilBatch
      try {
        hasilBatch = await pengirimBatch(segmen)
      } catch (e) {
        if (e?.statusHttp === 404 || e?.kodeSupabase === 'PGRST202') {
          batchAktif = false; batchTidakAda = true
          continue
        }
        // Batch ditolak deterministik (satu op racun menggagalkan RPC
        // batch utuh sebelum hasil per-op kembali): jangan retry batch
        // yang sama selamanya. Turun ke sekuensial untuk segmen ini —
        // op racun jadi konflik manual, op lain tetap terkirim.
        if (galatOpDeterministik(e)) {
          batchAktif = false
          continue
        }
        return { terkirim, konflik, gagal: e, sisa: ops.length - terkirim }
      }
      const perOp = new Map((hasilBatch || []).map((h) => [h.op_id, h]))
      for (const opSegmen of segmen) {
        const hasil = perOp.get(opSegmen.opId)
        if (!hasil) return { terkirim, konflik, gagal: new Error(tr('err_hasil_batch_tidak_lengkap')), sisa: ops.length - terkirim }
        if (!await prosesHasil(opSegmen, hasil)) {
          return { terkirim, konflik, cobaLagi: true, sisa: ops.length - terkirim }
        }
        i++
      }
      continue
    }
    let hasil
    try {
      hasil = await pengirim(op)
    } catch (e) {
      if (!galatOpDeterministik(e)) {
        return { terkirim, konflik, gagal: e, sisa: ops.length - terkirim }
      }
      hasil = { status: 'tidak_valid', alasan: 'payload_ditolak_server', kode: e.kodeSupabase }
    }
    if (!await prosesHasil(op, hasil)) {
      return { terkirim, konflik, cobaLagi: true, sisa: ops.length - terkirim }
    }
    i++
  }
  return { terkirim, konflik, sisa: 0 }
}
