/**
 * pesanErrorSimpan — ubah error Firestore jadi kalimat yang bisa ditindaklanjuti.
 *
 * Mengapa perlu
 * -------------
 * Semua alur simpan memakai Optimistic UI: modal ditutup lebih dulu, penulisan
 * berjalan di latar. Kalau gagal, satu-satunya hal yang dilihat user adalah
 * pesan. Pesan "Gagal menyimpan transaksi." memberi tahu APA yang gagal, tapi
 * tidak MENGAPA dan tidak APA YANG HARUS DILAKUKAN — padahal penyebabnya
 * berbeda-beda dan tindakannya berbeda: offline cukup menunggu, permission
 * butuh login ulang, kuota butuh tunggu besok.
 *
 * Kode error Firestore dipetakan ke kalimat spesifik. Kode tak dikenal tetap
 * menampilkan pesan aslinya supaya tidak menyesatkan.
 */

import { t } from './i18n.js'

// Kode error -> kunci kamus, diterjemahkan saat dipanggil (bukan saat modul
// dimuat) supaya ikut bahasa aktif.
const PETA = {
  'unavailable': 'simpan_error_unavailable',
  'deadline-exceeded': 'simpan_error_deadline_exceeded',
  'permission-denied': 'simpan_error_permission_denied',
  'unauthenticated': 'simpan_error_unauthenticated',
  'resource-exhausted': 'simpan_error_resource_exhausted',
  'failed-precondition': 'simpan_error_failed_precondition',
  'not-found': 'simpan_error_not_found',
  'aborted': 'simpan_error_aborted',
  'cancelled': 'simpan_error_cancelled',
  'invalid-argument': 'simpan_error_invalid_argument',
}

/** Ambil kode dari error Firestore (bentuknya "firestore/permission-denied"). */
function kodeError(e) {
  const raw = e?.code ?? e?.name ?? ''
  if (typeof raw !== 'string') return ''
  return raw.includes('/') ? raw.split('/').pop() : raw
}

export function pesanErrorSimpan(aksi, e) {
  const kode = kodeError(e)
  const khusus = PETA[kode]
  if (khusus) return t('simpan_gagal', { aksi, sebab: t(khusus) })

  // Pesan asli dipakai kalau ada — lebih baik daripada kalimat generik.
  const asli = String(e?.message ?? '').trim()
  if (asli && asli.length < 160) return t('simpan_gagal_asli', { aksi, pesan: asli })
  return t('simpan_gagal_tak_terduga', { aksi })
}
