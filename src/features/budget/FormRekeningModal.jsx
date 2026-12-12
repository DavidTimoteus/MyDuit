import { useEffect, useRef, useState } from 'react'
import { useDialogAkses } from '../../lib/aksesDialog.js'
import { formatInputTampilBertanda, formatRupiah, konversiKeBasis, parseInputTampilBertanda, sanitizeKetikNominalBertanda, simbolUang } from '../../lib/format.js'
import { selisihRekonsiliasi } from './mutasiKoreksi.js'
import { tambahAkun, updateAkun } from '../../lib/db.js'
import { ClaySelect } from '../../components/clay-ui.jsx'
import InfoLensaKurs from '../../components/InfoLensaKurs.jsx'
import { portalBody } from '../../lib/portal.js'
import { pesanErrorSimpan } from '../../lib/pesanError.js'
import { useBahasa } from '../../lib/i18n.js'
import { labelTipeAkun } from './riwayatSaldo.js'

const TIPE_AKUN = ['Rekening Utama', 'Tabungan', 'E-Wallet', 'Lainnya']

// Modal Tambah / Edit Rekening — markup persis GAS #modalTambahRekening & #modalEditRekening
// (clay-sheet clay-key-blue, ikon account_balance_wallet, tombol close clay-chip clay-key-neutral
// w-8 h-8 rounded-full, input clay-input, tombol Simpan clay-btn clay-key-blue).
export default function FormRekeningModal({ open, onClose, uid, edit }) {
  const { t: tr } = useBahasa()
  const [nama, setNama] = useState('')
  const [tipe, setTipe] = useState(TIPE_AKUN[0])
  const [tipeCustom, setTipeCustom] = useState('')
  const [saldo, setSaldo] = useState('')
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
    setNama(edit?.nama ?? '')
    setTipe(TIPE_AKUN.includes(edit?.tipe) ? edit.tipe : edit?.tipe ? 'Lainnya' : TIPE_AKUN[0])
    setTipeCustom(edit?.tipe && !TIPE_AKUN.includes(edit.tipe) ? edit.tipe : '')
    setSaldo(edit?.saldo !== undefined ? formatInputTampilBertanda(edit.saldo) : '')
    setError('')
  }

  if (!open) return null

  async function submit(e) {
    e.preventDefault()
    if (submittedRef.current) return
    if (!nama.trim()) return setError(tr('nama_rekening_wajib'))
    submittedRef.current = true
    const namaSnap = nama.trim()
    const tipeSnap = tipe === 'Lainnya' && tipeCustom.trim() ? tipeCustom.trim() : tipe
    const saldoSnap = konversiKeBasis(parseInputTampilBertanda(saldo))
    const editSnap = edit

    // OPTIMISTIC: tutup modal sekarang, commit Firestore di background.
    setError('')
    setSaving(false)
    onClose()

    ;(async () => {
      try {
        if (editSnap) {
          await updateAkun(uid, editSnap.id, {
            nama: namaSnap,
            tipe: tipeSnap,
            saldo: saldoSnap,
            saldoLama: editSnap.saldo,
          })
        } else {
          await tambahAkun(uid, { nama: namaSnap, tipe: tipeSnap, saldoAwal: saldoSnap })
        }
      } catch (e2) {
        console.warn('[rekening-simpan] gagal:', e2?.message ?? e2)
        window.dispatchEvent(new CustomEvent('myduit:toast', { detail: { type: 'error', msg: pesanErrorSimpan(tr('aksi_menyimpan_rekening'), e2) } }))
      }
    })()
  }

  return portalBody(
    <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <form ref={refDialog} role="dialog" aria-modal="true" aria-label={edit ? tr('edit_rekening') : tr('tambah_rekening')} tabIndex={-1} onClick={(e) => e.stopPropagation()} onSubmit={submit} className="clay-sheet clay-key-blue max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-[24px] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-800">
            <span className="material-symbols-outlined text-blue-700">account_balance_wallet</span>
            {edit ? tr('edit_rekening') : tr('tambah_rekening')}
          </h3>
          <button type="button" onClick={onClose} aria-label={tr('tutup')} className="clay-chip clay-key-neutral flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100">
            <span className="material-symbols-outlined icon-md">close</span>
          </button>
        </div>
        <label className="mb-0.5 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('nama')}</label>
        <input
          value={nama}
          maxLength={120}
          onChange={(e) => setNama(e.target.value)}
          placeholder={tr('nama_rekening_contoh')}
          className="clay-field mb-3 w-full rounded-xl px-3 py-2.5 text-sm font-semibold"
        />
        <label className="mb-0.5 block text-[11px] font-semibold text-textSecondary">{tr('tipe')}</label>
        <ClaySelect
          value={tipe}
          onChange={setTipe}
          options={TIPE_AKUN.map((t) => ({ value: t, label: labelTipeAkun(t, tr) }))}
          className="mb-3"
        />
        {tipe === 'Lainnya' && (
          <input value={tipeCustom} onChange={(e) => setTipeCustom(e.target.value)}
            placeholder={tr('tipe_custom_contoh')}
            className="clay-input field-md mb-3 w-full rounded-2xl px-3.5 text-sm font-semibold text-slate-800" />
        )}
        <label className="mb-0.5 block text-[11px] font-bold uppercase tracking-wide text-slate-500">
          {tr(edit ? 'koreksi_saldo' : 'saldo_awal')}
        </label>
        <div className="clay-field mb-1 flex items-center gap-2 rounded-xl px-3 py-2.5">
          <span className="text-sm font-bold text-slate-500">{simbolUang()}</span>
          <input
            value={saldo}
            onChange={(e) => setSaldo(sanitizeKetikNominalBertanda(e.target.value))}
            inputMode="text"
            placeholder="0"
            className="w-full bg-transparent text-sm font-semibold outline-none placeholder:text-slate-500"
          />
        </div>
        <InfoLensaKurs nilaiBasis={konversiKeBasis(parseInputTampilBertanda(saldo))} className="mb-2" />
        {edit && (
          <p className="mb-3 text-[11px] leading-tight text-slate-500">
            {tr('koreksi_desc')}
          </p>
        )}
        {edit && saldo.trim() !== '' && (() => {
          // Rekonsiliasi ringan: tampilkan selisih saja, data tidak
          // berubah sampai pengguna menekan Simpan (jalur koreksi lama).
          const r = selisihRekonsiliasi(edit.saldo, konversiKeBasis(parseInputTampilBertanda(saldo)))
          if (!r) return null
          return (
            <p className="mb-3 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold leading-snug text-slate-600" aria-live="polite">
              {r.selisih === 0
                ? tr('rekonsiliasi_cocok', { tercatat: formatRupiah(r.tercatat) })
                : tr('rekonsiliasi_selisih', {
                  tercatat: formatRupiah(r.tercatat),
                  nyata: formatRupiah(r.nyata),
                  selisih: formatRupiah(r.selisih, { tanda: true }),
                })}
            </p>
          )
        })()}
        {!edit && <div className="mb-2" />}
        {error && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{error}</p>}
        <button disabled={saving} className="clay-btn clay-key-blue solid-blue btn-lg w-full text-sm font-extrabold text-white disabled:opacity-60">
          <span className="material-symbols-outlined icon-sm">save</span>
          {tr(saving ? 'menyimpan' : 'simpan')}
        </button>
      </form>
    </div>,
  )
}
