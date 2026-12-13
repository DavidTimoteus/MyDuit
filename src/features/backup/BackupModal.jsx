import { useEffect, useMemo, useRef, useState } from 'react'
import { ClaySelect } from '../../components/clay-ui.jsx'
import { useDialogAkses } from '../../lib/aksesDialog.js'
import { exportData, hapusAkunPermanen, hapusSemuaData, restoreData } from './backup.js'
import { bacaSesi, segarkanSesi, simpanSesi } from '../../lib/supabaseAuth.js'
import { buatAdaptorSupabase, konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { eksporBackupSupabase } from './backupSupabase.js'
import { KONFIRMASI_HAPUS, hapusAkunSupabase, hapusSemuaDataSupabase, konfirmasiHapusCocok } from './hapusSupabase.js'
import { imporBackupKeSupabase, petakanBackup, terapkanPilihanImpor, verifikasiImpor } from './imporSupabase.js'
import { normalisasiDataBackup } from './normalisasiBackup.js'
import { portalBody } from '../../lib/portal.js'
import { useBahasa } from '../../lib/i18n.js'
import PeriksaData from './PeriksaData.jsx'
import ImporCsvPanel from './ImporCsvPanel.jsx'

export default function BackupModal({ open, onClose, uid, userName }) {
  const { t } = useBahasa()
  const supabaseAktif = (() => { try { return konfigurasiSupabase().aktif } catch { return false } })()
  const [loading, setLoading] = useState(false)
  const [aksi, setAksi] = useState(null)
  const [msg, setMsg] = useState(null)
  const [preview, setPreview] = useState(null)
  const [progress, setProgress] = useState(null)
  const [dangerOpen, setDangerOpen] = useState(false)
  const [konfirmTeks, setKonfirmTeks] = useState('')
  const [hapusAkunIkut, setHapusAkunIkut] = useState(false)
  const [akunTujuanId, setAkunTujuanId] = useState('')
  const [akunPasangan, setAkunPasangan] = useState('')
  const fileRef = useRef(null)
  // Fase 6: Escape menutup, Tab terjebak di dalam dialog (lib/aksesDialog.js).
  const refDialog = useRef(null)
  useDialogAkses(refDialog, open, onClose)

  useEffect(() => {
    if (open) {
      setDangerOpen(false)
      setKonfirmTeks('')
      setHapusAkunIkut(false)
      setAksi(null)
      setProgress(null)
    }
  }, [open])

  useEffect(() => { setAkunTujuanId(''); setAkunPasangan('') }, [preview?.json])

  // Baris tanpa akun / pasangan pembayaran akunnya beda butuh pilihan
  // eksplisit user sebelum impor Supabase; sistem tidak menebak akun.
  const kebutuhanImpor = useMemo(() => {
    if (!preview) return null
    const data = normalisasiDataBackup(preview.json.data)
    const pindah = (t) => ['pindah', 'pindah saldo'].includes(t.jenis)
    const perluAkunTujuan =
      (data.transaksi || []).some((t) => !t.deleted && !t.akunId && !pindah(t)) ||
      (data.pembayaranUtang || []).some((b) => !b.deleted && !b.akunId)
    const perluAkunPasangan = (data.pembayaranUtang || []).some((b) => {
      const tx = (data.transaksi || []).find((t) => t.id === b.transaksiId)
      return tx && tx.akunId && b.akunId && tx.akunId !== b.akunId
    })
    return {
      perluAkunTujuan,
      perluAkunPasangan,
      akunAktif: (data.akun || []).filter((a) => !a.deleted),
    }
  }, [preview])
  const pilihanImporLengkap = !kebutuhanImpor ||
    ((!kebutuhanImpor.perluAkunTujuan || akunTujuanId) &&
      (!kebutuhanImpor.perluAkunPasangan || akunPasangan))

  if (!open) return null

  function download(json) {
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    // Nama ringkas: myduit-DT-5Nov26-1013.json (inisial user + tgl ringkas + jam)
    const inisial = String(userName || 'Pengguna')
      .replace(/@.*$/, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
      .slice(0, 3)
      .map((kata) => kata[0].toUpperCase())
      .join('') || 'P'
    const kini = new Date()
    const bulan = t(`bulan_singkat_${String(kini.getMonth() + 1).padStart(2, '0')}`)
    const tgl = `${kini.getDate()}${bulan}${String(kini.getFullYear()).slice(2)}`
    const jam = `${String(kini.getHours()).padStart(2, '0')}${String(kini.getMinutes()).padStart(2, '0')}`
    a.href = url
    a.download = `myduit-${inisial}-${tgl}-${jam}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function ekspor() {
    setLoading(true)
    setAksi('ekspor')
    setMsg(null)
    try {
      const json = supabaseAktif ? await eksporBackupSupabase(uid) : await exportData(uid)
      download(json)
      setMsg({ type: 'ok', text: t('ekspor_dokumen', { n: Object.values(json.data).flat().length }) })
    } catch (e) {
      setMsg({ type: 'err', text: e?.message ?? t('gagal_ekspor') })
    } finally {
      setLoading(false)
      setAksi(null)
    }
  }

  async function parseSpreadsheet(file) {
    setMsg({ type: 'info', text: t('membaca_spreadsheet') })
    try {
      const XLSX = await import('xlsx')
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array', cellDates: true })
      // Backup GAS memakai skema tabel lama (ID/Nama/KategoriID/...) — dipetakan
      // ke skema Firestore PWA (camelCase + field `deleted`). Tanpa konversi ini
      // dokumen tersimpan tapi TIDAK PERNAH terbaca app (semua query memakai
      // where('deleted','==',false)).
      const { konversiBackupGas } = await import('./importGas.js')
      const { json, ringkasan, catatan } = konversiBackupGas(wb, XLSX, uid)
      const totalDok = Object.values(json.data).reduce((s, arr) => s + arr.length, 0)
      if (totalDok === 0) {
        setPreview(null)
        setMsg({
          type: 'err',
          text: t('sheet_tidak_dikenali'),
        })
        return
      }
      setPreview({ json, ringkasan, catatan })
      setMsg(null)
    } catch (e) {
      setPreview(null)
      setMsg({ type: 'err', text: t('gagal_baca_spreadsheet', { error: e?.message ?? e }) })
    }
  }

  function pilihFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 15 * 1024 * 1024) {
      setPreview(null)
      setMsg({ type: 'err', text: t('ukuran_berkas_besar') })
      return
    }
    const ext = file.name.split('.').pop().toLowerCase()
    if (['xlsx', 'xls', 'csv'].includes(ext)) {
      parseSpreadsheet(file)
    } else {
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const json = JSON.parse(reader.result)
          if (json.app !== 'MyDuit' || !json.data) throw new Error('bukan')
          const ringkasan = Object.entries(json.data)
            .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
            .map(([c, arr]) => `${c}: ${arr.length}`)
            .join(' · ')
          setPreview({ json, ringkasan, catatan: [] })
          setMsg(null)
        } catch {
          setPreview(null)
          setMsg({ type: 'err', text: t('berkas_tidak_valid') })
        }
      }
      reader.readAsText(file)
    }
  }

  async function imporSupabaseSaja() {
    if (!preview) return
    setLoading(true); setMsg(null)
    try {
      let sesi = bacaSesi()
      if (!sesi?.access_token) throw new Error(t('err_belum_login_supabase_email'))
      if (sesi.refresh_token) {
        try {
          sesi = await segarkanSesi({ url: import.meta.env.VITE_SUPABASE_URL, anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY, refreshToken: sesi.refresh_token })
          simpanSesi(sesi)
        } catch { /* pakai sesi lama */ }
      }
      const sub = JSON.parse(atob(sesi.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub
      const dataBersih = terapkanPilihanImpor(normalisasiDataBackup(preview.json.data), { akunTujuanId, akunPasangan })
      const baris = await petakanBackup(dataBersih, sub)
      const masalah = verifikasiImpor(dataBersih, baris)
      const adaptor = buatAdaptorSupabase({ url: import.meta.env.VITE_SUPABASE_URL, anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY, token: sesi.access_token })
      await imporBackupKeSupabase(adaptor, baris, masalah)
      const masalahServer = await adaptor.verifikasiServerImpor(baris)
      const semuaMasalah = [...masalah, ...masalahServer]
      if (!semuaMasalah.length) setPreview(null)
      setMsg({ type: semuaMasalah.length ? 'err' : 'ok', text: `${t('impor_supabase_selesai_rincian', { transaksi: baris.transaksi.length, budget: baris.budget.length })} ${semuaMasalah.length ? t('impor_catatan', { masalah: semuaMasalah.join('; ') }) : t('impor_verifikasi_cocok')}` })
    } catch (e) {
      setMsg({ type: 'err', text: e?.message ?? t('err_impor_supabase_gagal') })
    } finally { setLoading(false) }
  }

  async function pulihkan() {
    if (!preview) return
    if (supabaseAktif) { await imporSupabaseSaja(); return }
    setLoading(true)
    setAksi('pulihkan')
    setMsg(null)
    setProgress({ done: 0, total: 0 })
    try {
      const n = await restoreData(uid, preview.json, (p) => setProgress(p))
      let tambahan = ''
      const sesi = bacaSesi()
      const urlSb = import.meta.env.VITE_SUPABASE_URL
      const kunciSb = import.meta.env.VITE_SUPABASE_ANON_KEY
      try {
      if (sesi?.access_token && urlSb && kunciSb) {
        const sub = JSON.parse(atob(sesi.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub
        const dataBersih = terapkanPilihanImpor(normalisasiDataBackup(preview.json.data), { akunTujuanId, akunPasangan })
        const baris = await petakanBackup(dataBersih, sub)
        const masalah = verifikasiImpor(dataBersih, baris)
        const adaptor = buatAdaptorSupabase({ url: urlSb, anonKey: kunciSb, token: sesi.access_token })
        await imporBackupKeSupabase(adaptor, baris, masalah)
        const masalahServer = await adaptor.verifikasiServerImpor(baris)
        const semuaMasalah = [...masalah, ...masalahServer]
        tambahan = ` ${semuaMasalah.length ? t('impor_supabase_selesai_catatan', { masalah: semuaMasalah.join('; ') }) : t('impor_supabase_selesai_cocok')}`
      }
      } catch (eSb) {
        tambahan = ` ${t('err_impor_supabase_tidak_jalan', { error: eSb?.message ?? t('err_gagal_kecil') })}`
      }
      setMsg({ type: 'ok', text: `${t('pulihkan_dokumen', { n })}${tambahan}` })
      setPreview(null)
    } catch (e) {
      setMsg({ type: 'err', text: e?.message ?? t('gagal_pulihkan') })
    } finally {
      setLoading(false)
      setAksi(null)
      setProgress(null)
    }
  }

  const konfirmCocok = konfirmasiHapusCocok(konfirmTeks)
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false

  async function eksekusiHapusTotal() {
    if (!konfirmCocok || loading) return
    setLoading(true)
    setAksi('hapus')
    setMsg(null)
    setProgress({ done: 0, total: 0 })
    try {
      const res = supabaseAktif
        ? hapusAkunIkut
          ? await hapusAkunSupabase(uid, konfirmTeks)
          : await hapusSemuaDataSupabase(uid, konfirmTeks)
        : hapusAkunIkut
          ? await hapusAkunPermanen(uid, (p) => setProgress(p))
          : await hapusSemuaData(uid, (p) => setProgress(p))
      setDangerOpen(false)
      setKonfirmTeks('')
      setHapusAkunIkut(false)
      setPreview(null)
      setMsg({
        type: 'ok',
        text: hapusAkunIkut
          ? t('hapus_akun_sukses')
          : res.deleted > 0
            ? t('hapus_total_sukses', { n: res.deleted })
            : t('akun_bersih'),
      })
      if (res.accountDeleted) setTimeout(() => window.location.reload(), 800)
    } catch (e) {
      setMsg({ type: 'err', text: e?.message ?? t('gagal_hapus_semua') })
    } finally {
      setLoading(false)
      setAksi(null)
      setProgress(null)
    }
  }

  return portalBody(
    <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-end justify-center bg-slate-900/50 backdrop-blur-sm md:items-center" onClick={onClose}>
      <div ref={refDialog} role="dialog" aria-modal="true" aria-label={t('backup_restore')} tabIndex={-1} onClick={(e) => e.stopPropagation()} className="clay-sheet clay-key-neutral modal-sheet-bottom max-h-[92dvh] w-full max-w-md overflow-y-auto p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-slate-800">{t('backup_restore')}</h3>
          <button onClick={onClose} aria-label={t('tutup')} className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200">
            <span className="material-symbols-outlined icon-md">close</span>
          </button>
        </div>

        <p className="mb-2 text-xs leading-relaxed text-slate-500">
          {t('backup_desc')}
        </p>
        <p className="mb-4 text-xs leading-relaxed text-slate-500">
          {t('kepercayaan_backup')}
        </p>

        <button
          onClick={ekspor}
          disabled={loading}
          className="clay-btn clay-key-primary solid-primary btn-md mb-2 w-full text-white disabled:opacity-60"
        >
          <span className="material-symbols-outlined icon-md">download</span>
          {t('ekspor_sekarang')}
        </button>

        <div className="my-3 flex items-center gap-3 text-[11px] font-bold uppercase tracking-wide text-slate-500">
          <span className="h-px flex-1 bg-slate-200" /> {t('atau')} <span className="h-px flex-1 bg-slate-200" />
        </div>

        <input ref={fileRef} type="file" accept="application/json,.xlsx,.xls,.csv" onChange={pilihFile} className="hidden" />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={loading}
          className="clay-btn clay-btn-secondary btn-md w-full text-slate-700 disabled:opacity-60"
        >
          <span className="material-symbols-outlined icon-md">upload</span>
          {t('pilih_berkas')}
        </button>

        {preview && (
          <div className="mt-3 rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-semibold text-slate-500">{preview.ringkasan}</p>
            {preview.catatan?.length > 0 && (
              <ul className="mt-1.5 space-y-0.5">
                {preview.catatan.map((c, i) => (
                  <li key={i} className="flex items-start gap-1 text-[10px] leading-snug text-slate-500">
                    <span className="material-symbols-outlined icon-2xs mt-px shrink-0">check</span>
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            )}
            {kebutuhanImpor?.perluAkunTujuan && (
              <div className="mt-2">
                <label htmlFor="akun-tujuan-impor" className="mb-1 block text-[11px] font-bold text-slate-600">
                  {t('impor_tanpa_rekening_label')}
                </label>
                <ClaySelect
                  id="akun-tujuan-impor"
                  value={akunTujuanId}
                  onChange={setAkunTujuanId}
                  placeholder={t('pilih_rekening_tujuan')}
                  options={kebutuhanImpor.akunAktif.map((a) => ({ value: a.id, label: a.nama || t('rekening_satu') }))}
                />
              </div>
            )}
            {kebutuhanImpor?.perluAkunPasangan && (
              <div className="mt-2">
                <label htmlFor="akun-pasangan-impor" className="mb-1 block text-[11px] font-bold text-slate-600">
                  {t('impor_akun_pasangan_label')}
                </label>
                <ClaySelect
                  id="akun-pasangan-impor"
                  value={akunPasangan}
                  onChange={setAkunPasangan}
                  placeholder={t('impor_pilih_pasangan')}
                  options={[
                    { value: 'transaksi', label: t('transaksi') },
                    { value: 'pembayaran', label: t('pembayaran') },
                  ]}
                />
              </div>
            )}
            <button
              onClick={pulihkan}
              disabled={loading || (supabaseAktif && !pilihanImporLengkap)}
              className="clay-btn clay-key-danger solid-danger btn-md mt-2 w-full text-white hover:brightness-110 disabled:opacity-60"
            >
              {loading
                ? progress?.total
                  ? t('memulihkan_progress', { done: progress.done, total: progress.total })
                  : t('memulihkan')
                : t('pulihkan_data')}
            </button>
            {!supabaseAktif && (
            <button
              onClick={imporSupabaseSaja}
              disabled={loading || !pilihanImporLengkap}
              className="clay-btn clay-btn-secondary btn-md mt-2 w-full text-slate-700 disabled:opacity-60"
            >
              {t('impor_supabase_saja')}
            </button>
            )}
            {loading && progress?.total > 0 && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="progress-bar-fill h-full rounded-full bg-expense"
                  style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}

        {msg && (
          <p
            className={`mt-3 rounded-xl px-3 py-2 text-xs font-semibold ${
              msg.type === 'ok'
                ? 'bg-emerald-50 text-income'
                : msg.type === 'info'
                  ? 'bg-blue-50 text-blue-700'
                  : 'bg-red-50 text-expense'
            }`}
          >
            {msg.text}
          </p>
        )}

        <ImporCsvPanel uid={uid} disabled={loading} />

        <PeriksaData uid={uid} disabled={loading} />

        {/* Zona Bahaya: Hapus Total Data Permanen */}
        <div className="mt-4 border-t border-slate-200/80 pt-3.5">
          {!dangerOpen ? (
            <button
              type="button"
              onClick={() => {
                setDangerOpen(true)
                setKonfirmTeks('')
                setHapusAkunIkut(false)
                setMsg(null)
              }}
              disabled={loading}
              className="clay-btn clay-btn-secondary btn-md w-full text-xs font-bold text-danger hover:bg-red-50 disabled:opacity-60"
            >
              <span className="material-symbols-outlined icon-sm">delete_forever</span>
              {t('hapus_total_btn')}
            </button>
          ) : (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
              <div className="flex items-start gap-2">
                <span className="material-symbols-outlined icon-lg mt-0.5 shrink-0 text-danger">warning</span>
                <div className="min-w-0">
                  <h4 className="text-sm font-extrabold text-red-700">{t('hapus_permanen_judul')}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-red-800">
                    {t('hapus_permanen_desc')}
                  </p>
                  {isOffline && (
                    <p className="mt-1 text-[10px] font-bold text-amber-700">
                      {t('offline_hapus_note')}
                    </p>
                  )}
                </div>
              </div>

              {supabaseAktif && (
                <p className="mt-3 rounded-xl bg-white px-3 py-2.5 text-xs font-semibold leading-snug text-red-800">
                  {t('hapus_supabase_note')}
                </p>
              )}
              <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl bg-white px-3 py-2.5 text-xs font-semibold leading-snug text-red-800">
                <input
                  type="checkbox"
                  checked={hapusAkunIkut}
                  onChange={(e) => setHapusAkunIkut(e.target.checked)}
                  disabled={loading}
                  className="mt-0.5 [--neu-check:var(--color-neu-expense)]"
                />
                <span>{t('hapus_akun_label')}</span>
              </label>

              <button
                type="button"
                onClick={ekspor}
                disabled={loading}
                className="clay-btn clay-btn-secondary btn-md mt-3 w-full text-xs font-bold text-slate-700 disabled:opacity-60"
              >
                <span className="material-symbols-outlined icon-sm">download</span>
                {loading && aksi === 'ekspor' ? t('mengekspor') : t('ekspor_dulu')}
              </button>

              <label className="mt-2.5 block text-[10px] font-bold uppercase tracking-wide text-red-700">
                {t('konfirm_label', { kata: KONFIRMASI_HAPUS })}
              </label>
              <input
                type="text"
                value={konfirmTeks}
                onChange={(e) => setKonfirmTeks(e.target.value)}
                disabled={loading}
                placeholder={KONFIRMASI_HAPUS}
                autoComplete="off"
                className="clay-input field-md mt-1.5 w-full rounded-xl px-3.5 text-sm font-bold tracking-wider uppercase outline-none placeholder:text-slate-400"
              />

              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setDangerOpen(false)
                    setKonfirmTeks('')
                    setHapusAkunIkut(false)
                  }}
                  disabled={loading}
                  className="clay-btn clay-btn-secondary btn-md text-xs font-bold text-slate-600 disabled:opacity-60"
                >
                  {t('batal')}
                </button>
                <button
                  type="button"
                  onClick={eksekusiHapusTotal}
                  disabled={loading || !konfirmCocok}
                  className="clay-btn clay-key-danger solid-danger btn-md text-xs font-extrabold text-white disabled:opacity-50"
                >
                  {loading && aksi === 'hapus'
                    ? progress?.total
                      ? t('menghapus_progres', { done: progress.done, total: progress.total })
                      : t('menghapus')
                    : (hapusAkunIkut ? t('hapus_akun_submit') : t('hapus_total_submit'))}
                </button>
              </div>

              {loading && aksi === 'hapus' && progress?.total > 0 && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-red-200/70">
                  <div
                    className="progress-bar-fill h-full rounded-full bg-[var(--color-neu-expense-mid)]"
                    style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
  )
}
