import { useEffect, useRef, useState } from 'react'
import { useDialogAkses } from '../../lib/aksesDialog.js'
import { formatInputTampil, konversiKeBasis, parseInputTampil, sanitizeKetikNominal, simbolUang } from '../../lib/format.js'
import { simpanBudget } from '../../lib/db.js'
import { ClaySelect } from '../../components/clay-ui.jsx'
import InfoLensaKurs from '../../components/InfoLensaKurs.jsx'
import { portalBody } from '../../lib/portal.js'
import { pesanErrorSimpan } from '../../lib/pesanError.js'
import { useBahasa } from '../../lib/i18n.js'

// Modal Tambah / Edit Anggaran — markup persis GAS #modalBudget
// (clay-sheet clay-key-blue max-w-md, ikon savings biru, header dengan title + close,
// form kategori combobox + bulan/tahun + limit nominal, tombol Simpan biru).
export default function FormBudgetModal({ open, onClose, uid, kategoriList, existing, edit, bulan, tahun }) {
  const { t: tr } = useBahasa()
  const [kategoriId, setKategoriId] = useState('')
  const [limit, setLimit] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submittedRef = useRef(false)
  // Fase 6: Escape menutup, Tab terjebak di dalam dialog (lib/aksesDialog.js).
  const refDialog = useRef(null)
  useDialogAkses(refDialog, open, onClose)

  useEffect(() => {
    if (open) submittedRef.current = false
  }, [open, edit?.id])

  // Isi ulang tiap kali modal dibuka
  const kunci = open ? open + (edit?.id ?? '') : 'tutup'
  const [kunciLama, setKunciLama] = useState(kunci)
  if (kunci !== kunciLama) {
    setKunciLama(kunci)
    setKategoriId(edit?.kategoriId ?? '')
    setLimit(edit?.limitNominal ? formatInputTampil(edit.limitNominal) : '')
    setError('')
  }

  if (!open) return null
  const opsi = kategoriList.filter((k) => k.jenis === 'pengeluaran')
  const dipakaiKategori = new Set(existing.filter((b) => b.id !== edit?.id).map((b) => b.kategoriId))

  async function submit(e) {
    e.preventDefault()
    if (submittedRef.current) return
    const kat = opsi.find((k) => k.id === kategoriId)
    const n = konversiKeBasis(parseInputTampil(limit))
    if (!kat) return setError(tr('pilih_kategori_dulu'))
    if (n <= 0) return setError(tr('limit_harus_positif'))
    submittedRef.current = true

    const idSnap = edit?.id
    const kategoriIdSnap = kat.id
    const kategoriNamaSnap = kat.nama

    // OPTIMISTIC: tutup modal sekarang, commit Firestore di background.
    setError('')
    setSaving(false)
    onClose()

    ;(async () => {
      try {
        await simpanBudget(uid, {
          id: idSnap,
          kategoriId: kategoriIdSnap,
          kategoriNama: kategoriNamaSnap,
          limitNominal: n,
          bulan,
          tahun,
        })
      } catch (e2) {
        console.warn('[budget-simpan] gagal:', e2?.message ?? e2)
        window.dispatchEvent(new CustomEvent('myduit:toast', { detail: { type: 'error', msg: pesanErrorSimpan(tr('aksi_menyimpan_budget'), e2) } }))
      }
    })()
  }

  return portalBody(
    <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <form ref={refDialog} role="dialog" aria-modal="true" aria-label={tr(edit ? 'edit_budget' : 'tambah_budget')} tabIndex={-1} onClick={(e) => e.stopPropagation()} onSubmit={submit} className="clay-sheet clay-key-blue max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-[24px] p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-800">
            <span className="material-symbols-outlined text-blue-700">savings</span>
            {tr(edit ? 'edit_budget' : 'tambah_budget')}
          </h3>
          <button type="button" onClick={onClose} aria-label={tr('tutup')} className="clay-chip clay-key-neutral flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100">
            <span className="material-symbols-outlined icon-md">close</span>
          </button>
        </div>
        <p className="mb-3 rounded-[10px] bg-blue-50 px-3 py-2 text-[11px] font-bold text-blue-700">
          {tr('periode', { bulan: bulan !== undefined ? tr(`bulan_${String(bulan + 1).padStart(2, '0')}`) : tr('bulan'), tahun })}
        </p>
        <label className="mb-0.5 block text-[11px] font-semibold text-textSecondary">{tr('kategori_pengeluaran')}</label>
        <ClaySelect
          value={kategoriId}
          onChange={setKategoriId}
          placeholder={tr('pilih_kategori')}
          className="mb-3"
          options={[{ value: '', label: tr('pilih'), disabled: true }, ...opsi.map((k) => ({ value: k.id, label: k.nama + (dipakaiKategori.has(k.id) ? ` ${tr('sudah_ada')}` : ''), disabled: dipakaiKategori.has(k.id) }))]}
        />
        <label className="mb-0.5 block text-[11px] font-semibold text-textSecondary">{tr('limit_per_bulan')}</label>
        <div className="relative mb-4 flex items-center">
          <span className="pointer-events-none absolute left-3.5 text-sm font-bold text-slate-500">
            {simbolUang()}
          </span>
          <input
            value={limit}
            onChange={(e) => setLimit(sanitizeKetikNominal(e.target.value))}
            inputMode="decimal"
            placeholder="0"
            className="clay-input field-lg w-full rounded-2xl pl-11 pr-4 text-sm font-semibold outline-none placeholder:text-slate-500"
          />
        </div>
        <InfoLensaKurs nilaiBasis={konversiKeBasis(parseInputTampil(limit))} className="-mt-2 mb-3" />
        {error && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{error}</p>}
        <button disabled={saving} className="clay-btn clay-key-blue solid-blue btn-lg w-full text-sm font-extrabold text-white disabled:opacity-60">
          <span className="material-symbols-outlined icon-sm">save</span>
          {tr(saving ? 'menyimpan' : 'simpan')}
        </button>
      </form>
    </div>,
  )
}
