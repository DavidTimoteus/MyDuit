import { useEffect, useRef, useState } from 'react'
import { useDialogAkses } from '../../lib/aksesDialog.js'
import { ambilDataLaporan, unduhLaporanPdf } from './laporan.js'
import { ClaySelect } from '../../components/clay-ui.jsx'
import InfoLensaKurs from '../../components/InfoLensaKurs.jsx'
import { portalBody } from '../../lib/portal.js'
import { useBahasa } from '../../lib/i18n.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { statusBelumSync } from '../../lib/outbox.js'

export default function ExportPdfModal({ open, onClose, uid, userName }) {
  const { t } = useBahasa()
  const BULAN = Array.from({ length: 12 }, (_, i) => t(`bulan_${String(i + 1).padStart(2, '0')}`))
  const now = new Date()
  const [bulan, setBulan] = useState(now.getMonth())
  const [tahun, setTahun] = useState(now.getFullYear())
  const [pakaiAI, setPakaiAI] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [belumSync, setBelumSync] = useState(null)

  // F-12: cek outbox saat modal dibuka (mode Supabase saja) supaya user
  // tahu sebelum mencetak; ekspor tetap boleh lanjut atas pilihan user.
  useEffect(() => {
    let aktif = true
    if (open && uid && konfigurasiSupabase().aktif) {
      statusBelumSync(uid).then((s) => { if (aktif) setBelumSync(s) })
    } else {
      setBelumSync(null)
    }
    return () => { aktif = false }
  }, [open, uid])

  // Fase 6: Escape menutup + Tab terjebak di dalam dialog (lib/aksesDialog.js).
  // Menggantikan effect Escape lama di sini.
  const refDialog = useRef(null)
  useDialogAkses(refDialog, open, onClose)

  if (!open) return null

  async function proses() {
    setLoading(true)
    setError('')
    try {
      const data = await ambilDataLaporan(uid, Number(bulan), Number(tahun))
      await unduhLaporanPdf(data, pakaiAI, userName)
      onClose()
    } catch (e) {
      setError(e?.message ?? t('gagal_pdf'))
    } finally {
      setLoading(false)
    }
  }

  const tahunSekarang = now.getFullYear()
  const tahunOps = Array.from({ length: 2 }, (_, i) => tahunSekarang - i)

  return portalBody(
    <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div ref={refDialog} role="dialog" aria-modal="true" aria-label={t('pdf_judul')} tabIndex={-1} className="clay-sheet clay-key-primary modal-sheet-bottom flex max-h-[90vh] w-full flex-col overflow-hidden sm:max-w-sm" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 pb-4 pt-5">
          <h3 className="text-lg font-extrabold text-slate-800">{t('pdf_judul')}</h3>
          <button onClick={onClose} aria-label={t('tutup')} className="clay-chip clay-key-neutral flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:text-slate-600">
            <span className="material-symbols-outlined icon-lg">close</span>
          </button>
        </div>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <p className="text-xs font-semibold text-slate-500">{t('pdf_subjudul')}</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-textSecondary">{t('bulan')}</label>
              <ClaySelect value={String(bulan)} onChange={(v) => setBulan(Number(v))} options={BULAN.map((label, value) => ({ value: String(value), label }))} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-textSecondary">{t('tahun')}</label>
              <ClaySelect value={String(tahun)} onChange={(v) => setTahun(Number(v))} options={tahunOps.map((v) => ({ value: String(v), label: String(v) }))} />
            </div>
          </div>
          {belumSync?.teks && (
            <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              {belumSync.gagalPeriksa
                ? t('pdf_sync_gagal_periksa')
                : t('pdf_belum_sync', { total: belumSync.total, pending: belumSync.pending, konflik: belumSync.konflik })}
            </p>
          )}
          <InfoLensaKurs mode="pdf" />
          <div className="neu-inset flex min-h-[84px] items-center justify-between gap-4 rounded-2xl bg-[var(--color-neu-bg)] px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-800 tracking-tight">{t('pdf_ai_judul')}</p>
              <p className="mt-0.5 max-w-[250px] text-xs leading-snug text-slate-500">
                {t('pdf_ai_desc')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label={t('pdf_ai_aria')}
              aria-checked={pakaiAI}
              onClick={() => setPakaiAI((v) => !v)}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                pakaiAI ? '!bg-[var(--color-neu-primary-mid)]' : '!bg-slate-300'
              }`}
            >
              <span
                className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                  pakaiAI ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-expense">{error}</p>}
        </div>
        <div className="flex shrink-0 gap-3 border-t border-slate-100 px-5 py-4">
          <button onClick={onClose} className="clay-btn clay-btn-secondary btn-md flex-1 text-textSecondary">{t('batal')}</button>
          <button onClick={proses} disabled={loading} className="clay-btn clay-key-primary solid-primary btn-md flex-1 text-white disabled:opacity-60">
            <span className="material-symbols-outlined icon-md">picture_as_pdf</span>
            {loading ? t('menyiapkan') : t('cetak_pdf')}
          </button>
        </div>
      </div>
    </div>,
  )
}
