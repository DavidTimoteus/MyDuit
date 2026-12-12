// Mesin sync Supabase di belakang flag: push outbox lalu pull delta ke
// IndexedDB lokal. Konflik tidak ditimpa; disimpan persisten oleh outbox.
// Database lokal per-UID (audit V-04) dan pull melewati baris yang masih
// punya op tertunda (audit V-10).
import { antreOp, daftarKonflik, daftarOp, hapusDbOutbox, hapusKonflik, kunciOpTertunda, sinkronOutbox } from './outbox.js'
import { barisCiptaanOpKonflik, bisaCobaLagiSaldo, opPakaiVersiSaya, pesanAlasanKonflik, targetVersiKonflik } from './konflikInfo.js'
import { bacaSesi, uidDariSesi } from './supabaseAuth.js'
import { KONKURENSI_PULL, bagiMenjadiBatch } from './syncAntiBurst.js'
import { t as tr } from './i18n.js'

const TABEL = ['akun', 'kategori', 'utang', 'transaksi', 'pembayaran_utang', 'budget', 'mutasi_log', 'investasi_aset', 'investasi_transaksi']

// Pembaca baris lokal (akun/kategori/budget/utang/transaksi/mutasi_log)
// memuat ulang saat event ini terdengar: mutasi optimistis dan pull sync
// mengubah IndexedDB tanpa langganan realtime seperti Firestore.
export const EVENT_DATA_LOKAL = 'myduit:data-lokal-berubah'
export function umumkanDataLokalBerubah() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('myduit:data-lokal-berubah'))
}

export function namaDbLokal(uid) {
  if (!uid || !String(uid).trim()) throw new Error('uid wajib untuk data lokal Supabase')
  return `myduit-lokal-${String(uid).trim()}`
}
// UID eksplisit menang; bila tidak diberikan, ambil dari sesi Supabase
// tersimpan. Tanpa sesi tidak ada tebakan: pemanggil menerima error.
function wajibUid(uid) {
  const hasil = uid || uidDariSesi(bacaSesi())
  if (!hasil) throw new Error(tr('err_perlu_login_data_lokal'))
  return hasil
}

const dbTerbuka = new Map()
function bukaDb(uid) {
  if (dbTerbuka.has(uid)) return dbTerbuka.get(uid)
  const janji = new Promise((resolve, reject) => {
    const req = indexedDB.open(namaDbLokal(uid), 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('baris')) db.createObjectStore('baris', { keyPath: 'kunci' })
      if (!db.objectStoreNames.contains('kursor')) db.createObjectStore('kursor', { keyPath: 'tabel' })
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
// Pisahkan baris pull yang aman disimpan dari yang masih punya op lokal
// tertunda. Kursor hanya maju sampai baris aman terakhir sebelum baris
// tertunda pertama, supaya baris server yang dilewati ditarik ulang sesudah
// op lokal selesai, bukan hilang tertimpa.
export function saringBarisTertunda(tabel, baris, kunciTertunda) {
  const simpan = []
  let kursorBaris = null
  let tertundaDitemukan = false
  for (const r of baris || []) {
    if (kunciTertunda?.has(`${tabel}:${r.id}`)) {
      tertundaDitemukan = true
      continue
    }
    simpan.push(r)
    if (!tertundaDitemukan) kursorBaris = r
  }
  return { simpan, kursorBaris, dilewati: (baris?.length || 0) - simpan.length }
}
export async function simpanBarisLokal(tabel, baris, uid, kunciSiap = null) {
  if (!baris?.length) return { disimpan: 0, dilewati: 0 }
  const pemilik = wajibUid(uid)
  // Baris konflik menunggu keputusan user: pull tidak boleh menimpanya
  // sebelum diputuskan (konflik sudah keluar dari antrean op).
  const kunci = kunciSiap || kunciOpTertunda([
    ...(await daftarOp(pemilik)), ...(await daftarKonflik(pemilik)),
  ])
  const { simpan, kursorBaris, dilewati } = saringBarisTertunda(tabel, baris, kunci)
  await transaksi(pemilik, ['baris', 'kursor'], 'readwrite', (tx) => {
    const store = tx.objectStore('baris')
    for (const r of simpan) store.put({ kunci: `${tabel}:${r.id}`, tabel, ...r })
    if (kursorBaris) {
      tx.objectStore('kursor').put({ tabel, sejak: kursorBaris.updated_at, idTerakhir: kursorBaris.id })
    }
  })
  if (simpan.length) umumkanDataLokalBerubah()
  return { disimpan: simpan.length, dilewati, kursorBaris }
}
// Tulisan optimistis milik sendiri (mutasi UI): langsung put tanpa cek op
// tertunda dan tanpa menggeser kursor pull; baris soft-delete tetap disimpan
// agar daftarBarisLokal menyembunyikannya.
export async function tulisBarisLokal(tabel, data, uid) {
  const pemilik = wajibUid(uid)
  await transaksi(pemilik, ['baris'], 'readwrite', (tx) => {
    tx.objectStore('baris').put({ kunci: `${tabel}:${data.id}`, tabel, ...data })
  })
  umumkanDataLokalBerubah()
}

// Hapus baris lokal ciptaan op konflik yang dibuang: baris itu tidak ada
// di server, pull tidak akan pernah menghapusnya (ghost permanen).
export async function hapusBarisLokal(baris, uid) {
  if (!baris?.length) return 0
  const pemilik = wajibUid(uid)
  await transaksi(pemilik, ['baris'], 'readwrite', (tx) => {
    const store = tx.objectStore('baris')
    for (const r of baris) store.delete(`${r.tabel}:${r.id}`)
  })
  umumkanDataLokalBerubah()
  return baris.length
}
export async function daftarBarisLokal(tabel, uid) {
  const db = await bukaDb(wajibUid(uid))
  const semua = await new Promise((resolve, reject) => {
    const req = db.transaction('baris').objectStore('baris').getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return semua.filter((r) => r.tabel === tabel && !r.deleted_at)
}
async function bacaKursor(tabel, uid) {
  const db = await bukaDb(uid)
  return new Promise((resolve, reject) => {
    const req = db.transaction('kursor').objectStore('kursor').get(tabel)
    req.onsuccess = () => resolve(req.result || null)
    req.onerror = () => reject(req.error)
  })
}
// Untuk alur "keluar & hapus lokal": hanya database milik uid itu yang hilang.
export function hapusDbLokal(uid) {
  const terbuka = dbTerbuka.get(uid)
  dbTerbuka.delete(uid)
  terbuka?.then((db) => db.close()).catch(() => {})
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(namaDbLokal(uid))
    req.onsuccess = () => resolve(true)
    req.onerror = () => reject(req.error)
    req.onblocked = () => resolve(false)
  })
}
export function buatPengirim(adaptor) {
  return async (op) => {
    if (op.tipe === 'transaksi') return adaptor.terapkanOp(op)
    if (op.tipe === 'umum') return adaptor.terapkanOpUmum(op)
    if (op.tipe === 'bayar_utang') return adaptor.bayarUtang(op.data)
    if (op.tipe === 'pindah_saldo') return adaptor.pindahSaldo({ opId: op.opId, deviceId: op.deviceId, ...op.data })
    if (op.tipe === 'koreksi_saldo') return adaptor.koreksiSaldo({ opId: op.opId, deviceId: op.deviceId, ...op.data })
    if (op.tipe === 'hapus_pindah_saldo') return adaptor.hapusPindahSaldo({ opId: op.opId, deviceId: op.deviceId, ...op.data })
    if (op.tipe === 'hapus_pembayaran_utang') return adaptor.hapusPembayaranUtang({ opId: op.opId, deviceId: op.deviceId, ...op.data })
    if (op.tipe === 'investasi_beli') return adaptor.investasiBeli({ opId: op.opId, ...op.data })
    if (op.tipe === 'investasi_jual') return adaptor.investasiJual({ opId: op.opId, ...op.data })
    if (op.tipe === 'investasi_tukar') return adaptor.investasiTukar({ opId: op.opId, ...op.data })
    if (op.tipe === 'investasi_harga') return adaptor.investasiHarga({ opId: op.opId, ...op.data })
    if (op.tipe === 'investasi_koreksi') return adaptor.investasiKoreksi({ opId: op.opId, ...op.data })
    if (op.tipe === 'investasi_aset_koreksi') return adaptor.investasiAsetKoreksi({ opId: op.opId, ...op.data })
    return { status: 'tidak_valid' }
  }
}
// Habiskan semua halaman pull satu tabel dalam satu sync. Berhenti bila
// halaman tidak penuh, atau kursor tidak maju (baris tertunda menahan
// halaman yang sama — mengulanginya hanya loop tanpa henti; halaman itu
// ditarik ulang sync berikutnya sesudah op lokal selesai).
export async function tarikTabelPenuh({ tarikHalaman, simpan, batas = 1000, kursorAwal = null }) {
  let total = 0
  let kursor = kursorAwal
  for (;;) {
    const baris = (await tarikHalaman(kursor)) || []
    const hasil = await simpan(baris)
    total += baris.length
    if (baris.length < batas) return total
    const kursorBaru = hasil?.kursorBaris
      ? { sejak: hasil.kursorBaris.updated_at, idTerakhir: hasil.kursorBaris.id }
      : null
    if (!kursorBaru || (kursorBaru.sejak === kursor?.sejak && kursorBaru.idTerakhir === kursor?.idTerakhir)) {
      return total
    }
    kursor = kursorBaru
  }
}
export async function tarikSemua(adaptor, uid) {
  const pemilik = wajibUid(uid)
  // 7 tabel independen (kursor per tabel), ditarik per batch 3 sekaligus:
  // puncak per pengguna turun 7 -> 3 RTT bersamaan, total tetap sama.
  // Kunci op tertunda dibaca sekali untuk semua tabel.
  const kunci = kunciOpTertunda([
    ...(await daftarOp(pemilik)), ...(await daftarKonflik(pemilik)),
  ])
  let total = 0
  for (const batch of bagiMenjadiBatch(TABEL, KONKURENSI_PULL)) {
    const hasil = await Promise.all(batch.map(async (tabel) => {
      const kursor = await bacaKursor(tabel, pemilik)
      return tarikTabelPenuh({
        batas: 1000,
        kursorAwal: kursor ? { sejak: kursor.sejak, idTerakhir: kursor.idTerakhir } : null,
        tarikHalaman: async (k) => (await adaptor.tarikPerubahan({
          tabel, sejak: k?.sejak || null, idTerakhir: k?.idTerakhir || null, batas: 1000,
        }))?.baris || [],
        simpan: (baris) => simpanBarisLokal(tabel, baris, pemilik, kunci),
      })
    }))
    total += hasil.reduce((a, b) => a + b, 0)
  }
  return total
}
// F-06: resolusi konflik manual "buang & pulihkan dari server". Selama
// konflik tersimpan, pull melewati baris terkait (termasuk akun penyesuaian
// saldo) sehingga saldo_cache lokal optimistis bisa drift permanen. Sesudah
// konflik dibuang, kursor akun/utang direset karena baris server-nya mungkin
// tidak berubah sejak kursor terakhir (delta pull tidak akan membawanya),
// lalu pull penuh menimpa cache lokal dengan nilai server. Baris yang masih
// punya op tertunda tetap dilindungi saringBarisTertunda. Bila pull gagal,
// konflik sudah terbuang tetapi kursor ter-reset membuat pull berikutnya
// tetap memulihkan cache; error diteruskan ke pemanggil (tidak ditelan).
export async function resetKursorCache(uid, tabelList = ['akun', 'utang', 'transaksi', 'investasi_aset', 'investasi_transaksi']) {
  const pemilik = wajibUid(uid)
  await transaksi(pemilik, ['kursor'], 'readwrite', (tx) => {
    const store = tx.objectStore('kursor')
    for (const tabel of tabelList) store.delete(tabel)
  })
}
export async function buangKonflikPulihkanServer(adaptor, uid, opId, deps = {}) {
  const pemilik = wajibUid(uid)
  if (!opId || !String(opId).trim()) throw new Error('opId konflik wajib untuk pemulihan dari server')
  if (!adaptor?.tarikPerubahan) throw new Error('adaptor Supabase wajib untuk pemulihan dari server')
  // Gerbang migrasi SEBELUM konflik dibuang: bila server belum lengkap,
  // konflik manual Boss tetap utuh, bukan hilang lalu pull gagal.
  if (typeof adaptor.pastikanMigrasiLengkap !== 'function') {
    throw new Error('Pemulihan konflik diblokir: adaptor tanpa pastikanMigrasiLengkap (gerbang migrasi)')
  }
  await adaptor.pastikanMigrasiLengkap()
  // Baca op SEBELUM dibuang: baris ciptaannya (aset/transaksi investasi
  // baru, insert umum/transaksi) tidak ada di server dan pull tidak
  // menghapusnya — tanpa dibersihkan di sini tersisa ghost lokal.
  const op = (await (deps.daftarKonflik || daftarKonflik)(pemilik))
    .find((k) => k.opId === opId)
  const ghost = barisCiptaanOpKonflik(op)
  await (deps.hapusKonflik || hapusKonflik)(pemilik, opId)
  if (ghost.length) await (deps.hapusBarisLokal || hapusBarisLokal)(ghost, pemilik)
  // Kursor tabel ghost ikut direset: bila barisnya ternyata ada di server
  // (mis. insert id_sudah_dipakai), pull penuh membawanya kembali.
  const tabelReset = [...new Set([
    'akun', 'utang', 'transaksi', 'investasi_aset', 'investasi_transaksi',
    ...ghost.map((r) => r.tabel),
  ])]
  await (deps.resetKursorCache || resetKursorCache)(pemilik, tabelReset)
  const ditarik = await (deps.tarikSemua || tarikSemua)(adaptor, pemilik)
  return { opId, ditarik, konflikTersimpan: await (deps.daftarKonflik || daftarKonflik)(pemilik) }
}
// Resolusi konflik "pakai versi saya": antre ulang perubahan lokal di atas
// versi server TERBARU (dibaca segar, bukan version_server basi dari hasil
// konflik lama), lalu sinkron. Hasil tidak boleh diam: bentrok lagi atau
// sinkron gagal dilempar sebagai pesan jelas, bukan kartu yang kembali
// identik tanpa penjelasan (bug Boss 10 Des 2026 20:31).
export async function pakaiVersiSayaKonflik(adaptor, uid, opId, deps = {}) {
  const pemilik = wajibUid(uid)
  if (typeof adaptor?.pastikanMigrasiLengkap !== 'function') {
    throw new Error('Resolusi konflik diblokir: adaptor tanpa pastikanMigrasiLengkap (gerbang migrasi)')
  }
  await adaptor.pastikanMigrasiLengkap()
  const konflik = await (deps.daftarKonflik || daftarKonflik)(pemilik)
  const op = konflik.find((k) => k.opId === opId)
  if (!op) throw new Error(tr('err_konflik_tidak_ditemukan'))
  const target = targetVersiKonflik(op)
  // Beli aset baru ditolak saldo: tidak ada versi server untuk ditimpa,
  // antre ulang op yang sama (opId baru) sesudah saldo cukup.
  const cobaLagiSaldo = bisaCobaLagiSaldo(op)
  if (!cobaLagiSaldo && (!target?.id || op.hasil?.status === 'tidak_valid')) {
    throw new Error(tr('err_perubahan_tidak_bisa_dikirim_ulang'))
  }
  let versiSegar = null
  let versiTujuanSegar
  let barisHilang = false
  if (!cobaLagiSaldo && typeof adaptor.bacaVersiBaris === 'function') {
    try {
      versiSegar = await adaptor.bacaVersiBaris(target.tabel, target.id)
      barisHilang = versiSegar === null || versiSegar === undefined
      // Tukar: versi aset tujuan juga dibaca segar (null = tujuan baru,
      // memang belum ada di server), bukan baseVersionTujuan basi.
      if (target.tujuan) {
        versiTujuanSegar = await adaptor.bacaVersiBaris(target.tujuan.tabel, target.tujuan.id)
      }
    } catch (e) {
      if (op.hasil?.version_server === undefined) throw e
    }
  }
  const opHapus = op.tipe === 'hapus_pembayaran_utang' || op.tipe === 'hapus_pindah_saldo'
    || op.aksi === 'delete' || op.operasi === 'delete'
  if (barisHilang && opHapus) {
    // Tujuan hapus sudah tercapai di server: antre ulang pasti
    // tidak_ditemukan lagi. Buang konflik + pulihkan cache dari server.
    const pulih = await buangKonflikPulihkanServer(adaptor, pemilik, opId, deps)
    return { ...pulih, sudahTercapai: true }
  }
  const versi = cobaLagiSaldo ? null : (versiSegar ?? op.hasil?.version_server)
  const baru = opPakaiVersiSaya(op, versi, versiTujuanSegar)
  await (deps.antreOp || antreOp)(pemilik, baru)
  await (deps.hapusKonflik || hapusKonflik)(pemilik, opId)
  const hasil = await (deps.sinkronSupabase || sinkronSupabase)(adaptor, pemilik)
  const bentrokLagi = (hasil.konflik || []).find((k) => k.tipe === op.tipe
    && (target?.id
      ? targetVersiKonflik(k)?.id === target.id
      : Boolean(op.data?.investasiId) && k.data?.investasiId === op.data.investasiId))
  if (bentrokLagi) {
    const sebab = pesanAlasanKonflik(bentrokLagi.hasil)
    throw new Error(tr('err_perubahan_bentrok_lagi', { sebab: sebab ? `: ${sebab}` : '.' }))
  }
  if (hasil.gagal) {
    throw new Error(tr('err_sinkron_gagal_antre_ulang', { error: hasil.gagal.message || tr('err_jaringan_kecil') }))
  }
  return { opId, ...hasil }
}
export async function sinkronSupabase(adaptor, uid) {
  const pemilik = wajibUid(uid)
  // Gerbang versi migrasi SEBELUM push/pull: server yang belum lengkap
  // migrasinya tidak boleh menerima tulisan; outbox lokal tetap utuh.
  if (typeof adaptor?.pastikanMigrasiLengkap !== 'function') {
    throw new Error('Sinkron Supabase diblokir: adaptor tanpa pastikanMigrasiLengkap (gerbang migrasi)')
  }
  await adaptor.pastikanMigrasiLengkap()
  const push = await sinkronOutbox(pemilik, buatPengirim(adaptor),
    typeof adaptor.terapkanOpsBatch === 'function'
      ? async (ops) => (await adaptor.terapkanOpsBatch(ops))?.hasil || []
      : null)
  const ditarik = push.gagal ? 0 : await tarikSemua(adaptor, pemilik)
  return { ...push, ditarik, konflikTersimpan: await daftarKonflik(pemilik) }
}

// F-09: bersihkan IndexedDB per-UID saat logout supaya data keuangan
// tidak terbaca dari perangkat sesudah keluar (setara H-01 Firestore).
// Pengecualian anti-hilang-data: bila masih ada op pending/konflik (atau
// statusnya tidak bisa diperiksa), database DIPERTAHANKAN terisolasi
// per-UID dan pemanggil wajib memperingatkan user; op itu satu-satunya
// salinan perubahan offline yang belum sampai server.
export async function bersihkanLokalSaatLogout(uid, deps = {}) {
  const pemilik = wajibUid(uid)
  let ops, konflik
  try {
    ;[ops, konflik] = await Promise.all([
      (deps.daftarOp || daftarOp)(pemilik),
      (deps.daftarKonflik || daftarKonflik)(pemilik),
    ])
  } catch {
    return { dihapus: false, pending: 0, konflik: 0, alasan: 'gagal-periksa' }
  }
  if (ops.length || konflik.length) {
    return { dihapus: false, pending: ops.length, konflik: konflik.length, alasan: 'belum-sync' }
  }
  const lokal = await (deps.hapusDbLokal || hapusDbLokal)(pemilik)
  const outbox = await (deps.hapusDbOutbox || hapusDbOutbox)(pemilik)
  return { dihapus: lokal === true && outbox === true, pending: 0, konflik: 0 }
}
