// Adaptor Supabase di belakang flag (Fase 2). Tanpa SDK: REST PostgREST + RPC.
// Aktif hanya bila VITE_BACKEND=supabase dan URL + anon key terisi.
// service_role TIDAK pernah di klien (audit F-03).

import { t as tr } from './i18n.js'

// OWASP ASVS transport: token sesi/refresh hanya lewat https (localhost
// dev dikecualikan), tanpa kredensial tertanam, dan URL harus origin saja
// (path/query akan menggeser endpoint REST/auth). Fail-closed di semua
// jalur: konfigurasi env, adaptor data, dan auth (supabaseAuth).
export function validasiUrlSupabase(url) {
  let u
  try { u = new URL(url) } catch { throw new Error(tr('err_url_supabase_tidak_sah')) }
  const lokal = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if ((u.protocol !== 'https:' && !(lokal && u.protocol === 'http:'))
    || u.username || u.password || (u.pathname !== '/' && u.pathname !== '')
    || u.search || u.hash) {
    throw new Error(tr('err_url_supabase_https', { nama: 'URL Supabase' }))
  }
  return u.origin
}

// Env bawaan disebut satu-satu: memakai objek env utuh sebagai default
// memaksa Vite menanam SELURUH env (termasuk config Firebase) ke bundel.
export function konfigurasiSupabase(env = {
  VITE_BACKEND: import.meta.env.VITE_BACKEND,
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
}) {
  if (env?.VITE_BACKEND && !['firestore', 'supabase'].includes(env.VITE_BACKEND)) {
    throw new Error(tr('err_backend_tidak_sah'))
  }
  const aktif = env?.VITE_BACKEND === 'supabase'
  const url = env?.VITE_SUPABASE_URL || ''
  const anonKey = env?.VITE_SUPABASE_ANON_KEY || ''
  if (aktif && (!url || !anonKey)) {
    throw new Error(tr('err_supabase_env_kosong'))
  }
  let urlSah = url.replace(/\/$/, '')
  if (aktif) {
    try { urlSah = validasiUrlSupabase(url) } catch {
      throw new Error(tr('err_url_supabase_https', { nama: 'VITE_SUPABASE_URL' }))
    }
  }
  return { aktif, url: urlSah, anonKey }
}

// Gerbang versi migrasi (F-01/F-04): klien hanya boleh sinkron bila server
// membuktikan migrasi sampai versi ini terpasang (RPC penanda_migrasi,
// migrasi 0014-0033 memeriksa katalog). Tanpa gerbang ini, deploy
// VITE_BACKEND=supabase sebelum migrasi terpasang menulis lewat RPC lama
// yang belum tertutup insert/update langsungnya.
export const VERSI_MIGRASI_MINIMUM = 46
const BUKTI_MIGRASI = [
  'guard_multi_tabel', 'status_utang_turunan', 'update_langsung_tertutup',
  'rebuild_tanpa_bump_palsu', 'kunci_basis_mata_uang', 'grant_berbahaya_tertutup',
  'fungsi_internal_tertutup', 'delete_langsung_tertutup', 'guard_kategori_terpakai', 'guard_baris_aktif', 'guard_transaksi_aktif', 'guard_pembayaran_aktif', 'guard_utang_tertaut', 'guard_total_utang', 'guard_op_racun', 'guard_hapus_khusus', 'guard_tautkan_impor', 'guard_op_racun_umum', 'guard_op_tidak_diizinkan', 'impor_ulang_rekening', 'impor_ulang_pindah', 'jam_bayar_cicilan', 'guard_saldo_tidak_minus', 'investasi_0043', 'investasi_0044', 'jam_pindah_0045', 'rincian_0046',
]
export function validasiPenandaMigrasi(penanda) {
  const versi = Number(penanda?.versi)
  const kurang = BUKTI_MIGRASI.filter((k) => penanda?.[k] !== true)
  if (!Number.isFinite(versi) || versi < VERSI_MIGRASI_MINIMUM || kurang.length) {
    // Awalan MIGRASI_BELUM_LENGKAP adalah kode yang dicek Shell; sisanya
    // ikut bahasa aktif karena pesan ini tampil apa adanya di modal impor
    // dan halaman konflik.
    throw new Error(tr('err_migrasi_belum_lengkap', {
      versi: Number.isFinite(versi) ? versi : tr('err_versi_tidak_dikenal'),
      minimum: VERSI_MIGRASI_MINIMUM,
      bukti: kurang.length ? tr('err_migrasi_bukti_belum_ada', { kurang: kurang.join(', ') }) : '',
    }))
  }
  return penanda
}

// F-14: copy keamanan login menyebut backend yang benar-benar aktif.
export function teksKeamananBackend(supabaseAktif) {
  return supabaseAktif
    ? tr('keamanan_backend_supabase')
    : tr('keamanan_backend_firebase')
}

// Cache gerbang per origin selama sesi halaman: server yang sudah terbukti
// >= versi minimum tidak turun versi; tanpa cache tiap sync membayar 1 RTT
// penanda sebelum push/pull. Kegagalan tidak di-cache.
const gerbangLolos = new Map()
export function _resetGerbangMigrasiUntukUji() { gerbangLolos.clear() }
export function buatAdaptorSupabase({ url: urlMentah, anonKey, token, fetchFn = fetch }) {
  if (!urlMentah || !anonKey) throw new Error(tr('err_konfigurasi_supabase_kosong'))
  const url = validasiUrlSupabase(urlMentah)
  async function panggilRes(path, opsi = {}) {
    // Audit V-05: semua operasi adaptor butuh login. Tanpa token, tolak di
    // klien; jangan pernah mengirim anonKey sebagai Bearer diam-diam.
    if (!token) throw new Error(tr('err_perlu_login_token_kosong'))
    const res = await fetchFn(`${url}${path}`, {
      ...opsi,
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(opsi.headers || {}),
      },
    })
    if (!res.ok) {
      const teksGalat = await res.text()
      // Kode SQLSTATE/PostgREST terstruktur agar pemanggil bisa membedakan
      // payload ditolak deterministik dari galat auth/jaringan (F-06).
      // Teks mentah server TIDAK masuk pesan: detail FK/unik PostgREST
      // memuat nilai baris dan pesan galat mengalir ke UI/log (OWASP ASVS
      // error handling; pola sama dengan supabaseAuth status-saja).
      let kode = null
      try { kode = JSON.parse(teksGalat)?.code || null } catch { kode = null }
      const galat = new Error(`Supabase ${res.status}${kode ? ` (${kode})` : ''}`)
      galat.statusHttp = res.status
      galat.kodeSupabase = kode
      throw galat
    }
    return res
  }
  async function panggil(path, opsi = {}) {
    const teks = await (await panggilRes(path, opsi)).text()
    return teks ? JSON.parse(teks) : null
  }
  return {
    async penandaMigrasi() {
      return panggil('/rest/v1/rpc/penanda_migrasi', { method: 'POST', body: '{}' })
    },
    async pastikanMigrasiLengkap() {
      if (gerbangLolos.has(url)) return gerbangLolos.get(url)
      const penanda = validasiPenandaMigrasi(await this.penandaMigrasi())
      gerbangLolos.set(url, penanda)
      return penanda
    },
    async daftarTransaksi({ dari, sampai, batas = 50 } = {}) {
      const q = new URLSearchParams({ select: '*', order: 'tanggal.desc,jam.desc', limit: String(batas) })
      if (dari) q.append('tanggal', `gte.${dari}`)
      if (sampai) q.append('tanggal', `lte.${sampai}`)
      q.append('deleted_at', 'is.null')
      return panggil(`/rest/v1/transaksi?${q}`)
    },
    async terapkanOp(op) {
      return panggil('/rest/v1/rpc/terapkan_op_transaksi', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: op.opId, p_id: op.id, p_base_version: op.baseVersion || 0,
          p_data: op.data, p_device_id: op.deviceId || null,
        }),
      })
    },
    async terapkanOpsBatch(ops) {
      return panggil('/rest/v1/rpc/terapkan_ops_batch', {
        method: 'POST',
        body: JSON.stringify({ p_ops: ops.map((op) => ({
          tipe: op.tipe, op_id: op.opId, id: op.id, tabel: op.tabel || null,
          operasi: op.aksi ?? op.operasi ?? null,
          base_version: op.baseVersion || 0, data: op.data || {},
          device_id: op.deviceId || null,
        })) }),
      })
    },
    async bayarUtang(p) {
      return panggil('/rest/v1/rpc/bayar_utang', {
        method: 'POST',
        body: JSON.stringify({
          p_pembayaran_id: p.pembayaranId, p_transaksi_id: p.transaksiId,
          p_utang_id: p.utangId, p_akun_id: p.akunId, p_kategori_id: p.kategoriId || null,
          p_jumlah: p.jumlah, p_kredit: p.kredit ?? p.jumlah, p_tanggal: p.tanggal, p_jam: p.jam || '00:00',
          p_base_version: p.baseVersion ?? null,
        }),
      })
    },
    async terapkanOpUmum(op) {
      return panggil('/rest/v1/rpc/terapkan_op', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: op.opId, p_tabel: op.tabel, p_operasi: op.aksi ?? op.operasi,
          p_id: op.id, p_base_version: op.baseVersion || 0,
          p_payload: op.data || {}, p_device_id: op.deviceId || null,
        }),
      })
    },
    async tarikPerubahan({ tabel, sejak = null, idTerakhir = null, batas = 500 }) {
      return panggil('/rest/v1/rpc/tarik_perubahan', {
        method: 'POST',
        body: JSON.stringify({
          p_tabel: tabel, p_sejak: sejak, p_id_terakhir: idTerakhir, p_batas: batas,
        }),
      })
    },
    async pindahSaldo(p) {
      return panggil('/rest/v1/rpc/pindah_saldo', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_transaksi_id: p.transaksiId,
          p_dari_id: p.dariId, p_ke_id: p.keId,
          p_jumlah: p.jumlah, p_tanggal: p.tanggal, p_jam: p.jam || '00:00', p_catatan: p.catatan || '', p_device_id: p.deviceId || null,
        }),
      })
    },
    async koreksiSaldo(p) {
      return panggil('/rest/v1/rpc/koreksi_saldo', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_akun_id: p.akunId, p_saldo_baru: p.saldoBaru,
          p_nama: p.nama || null, p_tipe: p.tipe || null,
          p_base_version: p.baseVersion ?? null, p_device_id: p.deviceId || null,
        }),
      })
    },
    async hapusPindahSaldo(p) {
      return panggil('/rest/v1/rpc/hapus_pindah_saldo', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_transaksi_id: p.transaksiId,
          p_base_version: p.baseVersion ?? null, p_device_id: p.deviceId || null,
        }),
      })
    },
    async hapusPembayaranUtang(p) {
      return panggil('/rest/v1/rpc/hapus_pembayaran_utang', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_transaksi_id: p.transaksiId,
          p_base_version: p.baseVersion ?? null, p_device_id: p.deviceId || null,
        }),
      })
    },
    async investasiBeli(p) {
      return panggil('/rest/v1/rpc/investasi_beli', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_aset_id: p.asetId, p_investasi_id: p.investasiId,
          p_tx_pokok_id: p.txPokokId, p_tx_fee_id: p.txFeeId,
          p_nama: p.nama, p_jenis: p.jenis, p_satuan: p.satuan,
          p_jumlah: p.jumlah, p_harga: p.harga, p_fee: p.fee,
          p_akun_id: p.akunId, p_kategori_pokok_id: p.kategoriPokokId || null,
          p_kategori_fee_id: p.kategoriFeeId || null,
          p_tanggal: p.tanggal, p_jam: p.jam || '00:00',
          p_base_version: p.baseVersion ?? null,
        }),
      })
    },
    async investasiJual(p) {
      return panggil('/rest/v1/rpc/investasi_jual', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_aset_id: p.asetId, p_investasi_id: p.investasiId,
          p_tx_pokok_id: p.txPokokId, p_tx_fee_id: p.txFeeId, p_tx_hasil_id: p.txHasilId,
          p_jumlah: p.jumlah, p_harga: p.harga, p_fee: p.fee,
          p_akun_id: p.akunId, p_kategori_pokok_id: p.kategoriPokokId || null,
          p_kategori_fee_id: p.kategoriFeeId || null,
          p_kategori_hasil_id: p.kategoriHasilId || null,
          p_tanggal: p.tanggal, p_jam: p.jam || '00:00',
          p_base_version: p.baseVersion ?? null,
        }),
      })
    },
    async investasiTukar(p) {
      return panggil('/rest/v1/rpc/investasi_tukar', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_aset_id: p.asetId, p_aset_tujuan_id: p.asetTujuanId,
          p_investasi_id: p.investasiId, p_tx_pokok_id: p.txPokokId,
          p_tx_pokok_tujuan_id: p.txPokokTujuanId, p_tx_fee_id: p.txFeeId,
          p_tx_hasil_id: p.txHasilId, p_nama_tujuan: p.namaTujuan,
          p_jenis_tujuan: p.jenisTujuan, p_satuan_tujuan: p.satuanTujuan,
          p_jumlah: p.jumlah, p_harga: p.harga,
          p_jumlah_tujuan: p.jumlahTujuan, p_harga_tujuan: p.hargaTujuan,
          p_fee: p.fee, p_akun_id: p.akunId,
          p_kategori_pokok_id: p.kategoriPokokId || null,
          p_kategori_tujuan_id: p.kategoriTujuanId || null,
          p_kategori_fee_id: p.kategoriFeeId || null,
          p_kategori_hasil_id: p.kategoriHasilId || null,
          p_tanggal: p.tanggal, p_jam: p.jam || '00:00',
          p_base_version: p.baseVersion ?? null,
          p_base_version_tujuan: p.baseVersionTujuan ?? null,
        }),
      })
    },
    async investasiHarga(p) {
      return panggil('/rest/v1/rpc/investasi_harga', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_aset_id: p.asetId, p_harga: p.harga,
          p_base_version: p.baseVersion ?? null,
        }),
      })
    },
    async investasiKoreksi(p) {
      return panggil('/rest/v1/rpc/investasi_koreksi', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_aksi: p.aksi, p_investasi_id: p.investasiId,
          p_jumlah: p.jumlah ?? null, p_harga: p.harga ?? null,
          p_fee: p.fee ?? null, p_akun_id: p.akunId || null,
          p_tanggal: p.tanggal || null,
          p_jumlah_tujuan: p.jumlahTujuan ?? null,
          p_harga_tujuan: p.hargaTujuan ?? null,
          p_kategori_pokok_masuk_id: p.kategoriPokokMasukId || null,
          p_kategori_pokok_keluar_id: p.kategoriPokokKeluarId || null,
          p_kategori_tujuan_id: p.kategoriTujuanId || null,
          p_kategori_fee_id: p.kategoriFeeId || null,
          p_kategori_hasil_masuk_id: p.kategoriHasilMasukId || null,
          p_kategori_hasil_keluar_id: p.kategoriHasilKeluarId || null,
          p_tx_baru_ids: p.txBaruIds || {},
          p_base_version: p.baseVersion ?? null,
          p_base_version_tujuan: p.baseVersionTujuan ?? null,
        }),
      })
    },
    async investasiAsetKoreksi(p) {
      return panggil('/rest/v1/rpc/investasi_aset_koreksi', {
        method: 'POST',
        body: JSON.stringify({
          p_op_id: p.opId, p_aksi: p.aksi, p_aset_id: p.asetId,
          p_nama: p.nama || null, p_jenis: p.jenis || null,
          p_satuan: p.satuan || null, p_base_version: p.baseVersion ?? null,
        }),
      })
    },
    async hapusSemuaData(konfirmasi) {
      return panggil('/rest/v1/rpc/hapus_semua_data', {
        method: 'POST',
        body: JSON.stringify({ p_konfirmasi: konfirmasi }),
      })
    },
    // Versi baris server untuk resolusi konflik "pakai versi saya".
    // Whitelist tabel; RLS membatasi ke baris milik user sendiri.
    async bacaVersiBaris(tabel, id) {
      const TABEL_VERSI = ['akun', 'kategori', 'utang', 'transaksi', 'budget', 'investasi_aset']
      if (!TABEL_VERSI.includes(tabel) || !id) return null
      const baris = await panggil(`/rest/v1/${tabel}?select=version&id=eq.${encodeURIComponent(id)}`)
      return baris?.[0]?.version ?? null
    },
    async hitungBaris(tabel) {
      // Whitelist + count=exact: PostgREST memotong array di 1000 baris
      // bawaan, jadi rows.length mengecilkan hitungan impor besar dan
      // verifikasi salah lapor kurang. Total sah ada di Content-Range.
      const TABEL_HITUNG = ['akun', 'kategori', 'utang', 'transaksi', 'pembayaran_utang', 'budget', 'investasi_aset', 'investasi_transaksi']
      if (!TABEL_HITUNG.includes(tabel)) throw new Error(`tabel hitung tidak dikenal: ${tabel}`)
      const res = await panggilRes(`/rest/v1/${tabel}?select=id&deleted_at=is.null`, {
        headers: { Prefer: 'count=exact', Range: '0-0' },
      })
      const rentang = res.headers?.get?.('content-range') || ''
      const total = Number(rentang.split('/')[1])
      if (!Number.isInteger(total) || total < 0) {
        throw new Error(`Content-Range hitung ${tabel} tidak sah: ${rentang || '(kosong)'}`)
      }
      return total
    },
    async rebuildSaldoCache() {
      return panggil('/rest/v1/rpc/rebuild_saldo_cache', { method: 'POST', body: '{}' })
    },
    // F-02: sisa utang impor juga dibangun ulang server dari total -
    // kredit pembayaran aktif, bukan dipercaya dari payload sisa_cache.
    async rebuildSisaUtang() {
      return panggil('/rest/v1/rpc/rebuild_sisa_utang', { method: 'POST', body: '{}' })
    },
    async rekonsiliasiSaldo() {
      return panggil('/rest/v1/rpc/rekonsiliasi_saldo', { method: 'POST', body: '{}' })
    },
    async rekonsiliasiUtang() {
      return panggil('/rest/v1/rpc/rekonsiliasi_utang', { method: 'POST', body: '{}' })
    },
    async verifikasiServerImpor(baris) {
      const masalah = []
      for (const tabel of ['akun', 'kategori', 'utang', 'transaksi', 'pembayaran_utang', 'budget', 'investasi_aset', 'investasi_transaksi']) {
        const diharapkan = (baris[tabel] || []).filter((r) => !r.deleted_at).length
        const tersimpan = await this.hitungBaris(tabel)
        if (tersimpan < diharapkan) masalah.push(tr('impor_server_kurang', { tabel, tersimpan, diharapkan }))
      }
      // F-02: drift cache vs saldo_awal+delta di server = masalah impor.
      for (const r of (await this.rekonsiliasiSaldo()) || []) {
        if (Number(r.selisih) !== 0) masalah.push(tr('impor_selisih_saldo_server', { nama: r.nama, selisih: r.selisih }))
      }
      const rekonsiliasi = await this.rekonsiliasiUtang()
      for (const r of rekonsiliasi || []) {
        if (Number(r.selisih) !== 0) masalah.push(tr('impor_selisih_sisa_server', { nama: r.nama_pihak, selisih: r.selisih }))
      }
      return masalah
    },
    // F-03: impor lewat RPC impor_baris (migrasi 0010); insert langsung
    // ke tabel ditutup server. Chunk agar payload per panggilan terbatas.
    async imporBaris(tabel, baris) {
      let dimasukkan = 0
      for (let i = 0; i < baris.length; i += 1000) {
        const hasil = await panggil('/rest/v1/rpc/impor_baris', {
          method: 'POST',
          body: JSON.stringify({ p_tabel: tabel, p_baris: baris.slice(i, i + 1000) }),
        })
        dimasukkan += Number(hasil?.dimasukkan || 0)
      }
      return { status: 'ok', dimasukkan }
    },
    // F-03/0015: UPDATE langsung tabel data ditutup server; tautan
    // transaksi->pembayaran saat impor lewat RPC tervalidasi pasangan.
    async tautkanPembayaranImpor(transaksiId, pembayaranId) {
      return panggil('/rest/v1/rpc/tautkan_pembayaran_impor', {
        method: 'POST',
        body: JSON.stringify({
          p_transaksi_id: transaksiId,
          p_pembayaran_id: pembayaranId,
        }),
      })
    },
  }
}
