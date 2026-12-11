import { useState } from 'react'
import { exportData } from './backup.js'
import { eksporBackupSupabase } from './backupSupabase.js'
import { buatAdaptorSupabase, konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { bacaSesi } from '../../lib/supabaseAuth.js'
import { daftarKonflik } from '../../lib/outbox.js'
import { buangKonflikPulihkanServer } from '../../lib/supabaseSync.js'
import { hapusTransaksi } from '../../lib/db.js'
import { formatRupiah } from '../../lib/format.js'
import { hitungTanpaKategori } from '../transaksi/transaksiFilter.js'
import { useBahasa } from '../../lib/i18n.js'

const KUNCI_ABAIKAN = 'myduit:periksa-abaikan'

function tandaGrup(t) {
  return [t.tanggal, t.jumlah, (t.catatan || '').toLowerCase(), t.akunId || '', t.jenis].join('|')
}

// Dimuat hanya saat dibuka (bukan saat modal tampil) supaya tidak bersaing
// dengan restore/ekspor yang sedang berjalan.
export default function PeriksaData({ uid, disabled }) {
  const { t } = useBahasa()
  const [terbuka, setTerbuka] = useState(false)
  const [grup, setGrup] = useState(null)
  const [tanpaKategori, setTanpaKategori] = useState(0)
  const [rekonsiliasi, setRekonsiliasi] = useState([])
  const [konflik, setKonflik] = useState([])
  const [abaikan, setAbaikan] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(KUNCI_ABAIKAN) || '[]')) } catch { return new Set() }
  })
  const [sibuk, setSibuk] = useState(false)
  const [galat, setGalat] = useState('')

  async function buka() {
    setTerbuka(true)
    if (grup) return
    setSibuk(true)
    setGalat('')
    try {
      const supabaseAktif = (() => { try { return konfigurasiSupabase().aktif } catch { return false } })()
      // F-06: konflik sync Supabase diputuskan manual di sini; selama belum
      // dibuang, pull melewati baris terkait dan saldo lokal belum final.
      if (supabaseAktif) setKonflik(await daftarKonflik(uid).catch(() => []))
      const json = supabaseAktif ? await eksporBackupSupabase(uid) : await exportData(uid)
      const tx = (json.data.transaksi || []).filter((t) => !t.deleted)
      const perTanda = new Map()
      for (const t of tx) {
        const k = tandaGrup(t)
        perTanda.set(k, [...(perTanda.get(k) || []), t])
      }
      setGrup([...perTanda.entries()].filter(([, v]) => v.length > 1))
      setTanpaKategori(hitungTanpaKategori(tx))
      // Rekonsiliasi: sisa utang vs total - kredit pembayaran, tautan yatim.
      const utang = (json.data.utang || []).filter((u) => !u.deleted)
      const bayar = (json.data.pembayaranUtang || []).filter((b) => !b.deleted)
      const masalah = []
      for (const u of utang) {
        const kredit = bayar.filter((b) => b.utangId === u.id)
          .reduce((s2, b) => s2 + (Number(b.kredit ?? b.jumlah) || 0), 0)
        const sisaHitung = Math.max(0, (Number(u.total) || 0) - kredit)
        if (sisaHitung !== (Number(u.sisa) || 0)) {
          masalah.push(t('periksa_sisa_utang', { nama: u.namaPihak || t('utang').toLowerCase(), tercatat: formatRupiah(u.sisa || 0), hitung: formatRupiah(sisaHitung) }))
        }
      }
      const idBayar = new Set(bayar.map((b) => b.id))
      const yatimTx = tx.filter((t) => t.pembayaranUtangId && !idBayar.has(t.pembayaranUtangId)).length
      if (yatimTx) masalah.push(t('periksa_yatim_tx', { n: yatimTx }))
      const idTx = new Set(tx.map((t) => t.id))
      const yatimBayar = bayar.filter((b) => b.transaksiId && !idTx.has(b.transaksiId)).length
      if (yatimBayar) masalah.push(t('periksa_yatim_bayar', { n: yatimBayar }))
      setRekonsiliasi(masalah)
    } catch (e) {
      setGalat(e?.message || t('err_gagal_periksa_data'))
      setGrup([])
    } finally { setSibuk(false) }
  }

  async function hapusSatu(tanda, daftar) {
    setSibuk(true)
    setGalat('')
    // Optimistis: kelompok langsung hilang dari daftar, tanpa muat ulang
    // seluruh data (itu yang membuat tombol terasa stuck).
    setGrup((g) => g.filter(([k]) => k !== tanda))
    try {
      await hapusTransaksi(uid, daftar[daftar.length - 1])
    } catch (e) {
      setGalat(e?.message || t('err_gagal_hapus_transaksi'))
      setGrup((g) => [...g, [tanda, daftar]])
    } finally { setSibuk(false) }
  }

  async function buangKonflik(opId) {
    setSibuk(true)
    setGalat('')
    try {
      const cfg = konfigurasiSupabase()
      const sesi = bacaSesi()
      if (!cfg.aktif || !sesi?.access_token) throw new Error(t('err_sesi_supabase_tidak_aktif'))
      const adaptor = buatAdaptorSupabase({ url: cfg.url, anonKey: cfg.anonKey, token: sesi.access_token })
      const hasil = await buangKonflikPulihkanServer(adaptor, uid, opId)
      setKonflik(hasil.konflikTersimpan || [])
    } catch (e) {
      setGalat(e?.message || t('err_gagal_pulihkan_server'))
      setKonflik(await daftarKonflik(uid).catch(() => []))
    } finally { setSibuk(false) }
  }

  function abaikanGrup(tanda) {
    const baru = new Set(abaikan)
    baru.add(tanda)
    setAbaikan(baru)
    try { localStorage.setItem(KUNCI_ABAIKAN, JSON.stringify([...baru])) } catch { /* abaikan */ }
  }

  const tampil = (grup || []).filter(([tanda]) => !abaikan.has(tanda))

  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <button type="button" onClick={terbuka ? () => setTerbuka(false) : buka} disabled={disabled}
        className="flex w-full items-center gap-3 px-4 py-3 text-left disabled:opacity-50">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <span className="material-symbols-outlined icon-md">fact_check</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold text-slate-800">{t('periksa_data_judul')}</span>
          <span className="block text-[11px] text-slate-500">{t('periksa_data_desc')}</span>
        </span>
        {grup && tampil.length > 0 && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-800">{tampil.length}</span>
        )}
        <span className="material-symbols-outlined icon-md text-slate-400">{terbuka ? 'expand_less' : 'expand_more'}</span>
      </button>

      {terbuka && (
        <div className="border-t border-slate-100 px-4 py-3">
          {sibuk && !grup && <p className="text-xs font-semibold text-slate-500">{t('periksa_memeriksa')}</p>}
          {galat && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{galat}</p>}
          {grup && tanpaKategori > 0 && (
            <p className="text-xs leading-relaxed text-slate-600">
              <strong className="text-slate-800">{t('periksa_n_transaksi', { n: tanpaKategori })}</strong> {t('periksa_belum_kategori')}
            </p>
          )}
          {grup && rekonsiliasi.map((m) => (
            <p key={m} className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{m}</p>
          ))}
          {konflik.map((op) => (
            <div key={op.opId} className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5">
              <p className="text-xs font-semibold leading-relaxed text-amber-800">
                {t('periksa_konflik_desc', { tipe: op.tipe || op.tabel || 'op' })}
              </p>
              <button type="button" disabled={sibuk || disabled}
                onClick={() => window.dispatchEvent(new CustomEvent('myduit:buka-konflik'))}
                className="clay-btn clay-key-blue solid-blue btn-md mt-2 w-full text-xs font-extrabold text-white disabled:opacity-50">
                {t('periksa_buka_konflik')}
              </button>
              <button type="button" disabled={sibuk || disabled} onClick={() => buangKonflik(op.opId)}
                className="clay-btn clay-btn-secondary btn-md mt-2 w-full text-xs font-bold text-slate-600 disabled:opacity-50">
                {t('periksa_buang_konflik')}
              </button>
            </div>
          ))}
          {grup && tampil.length === 0 && rekonsiliasi.length === 0 && konflik.length === 0 && !galat && (
            <p className="mt-1 text-xs font-semibold text-emerald-700">{t('periksa_tidak_ada_duplikat')}</p>
          )}
          {tampil.map(([tanda, daftar]) => (
            <div key={tanda} className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="min-w-0 truncate text-sm font-bold text-slate-800">{daftar[0].catatan || t('tanpa_catatan')}</p>
                <p className="shrink-0 font-mono text-sm font-extrabold text-slate-800">{formatRupiah(daftar[0].jumlah)}</p>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {daftar[0].tanggal} · {t('periksa_muncul_kali', { n: daftar.length })}
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button type="button" disabled={sibuk || disabled} onClick={() => hapusSatu(tanda, daftar)}
                  className="clay-btn clay-key-danger solid-danger btn-md text-xs font-extrabold text-white disabled:opacity-50">
                  {t('periksa_hapus_satu')}
                </button>
                <button type="button" disabled={sibuk || disabled} onClick={() => abaikanGrup(tanda)}
                  className="clay-btn clay-btn-secondary btn-md text-xs font-bold text-slate-600 disabled:opacity-50">
                  {t('periksa_ini_sah')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
