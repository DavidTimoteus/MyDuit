import { useEffect, useRef, useState } from 'react'
import { useDialogAkses } from '../../lib/aksesDialog.js'
import { isoHariIni, tanggalTampil } from '../../lib/format.js'
import { ClayDateInput } from '../../components/clay-ui.jsx'
import { portalBody } from '../../lib/portal.js'
import { useBahasa } from '../../lib/i18n.js'

const fmt = (iso) => (iso ? tanggalTampil(iso) : '')

function rentangNHari(n) {
  const d = new Date()
  d.setDate(d.getDate() - (n - 1))
  return `${fmt(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)} - ${fmt(isoHariIni())}`
}

// Modal Filter Transaksi — markup persis GAS #filterModal:
// radio .clay-radio dgn subtitle rentang, "Pilih periode" memunculkan 1 field
// flatpickr mode range (maks hari ini), footer Batal/Terapkan.
export default function FilterTransaksiModal({ open, chip, rentang, onClose, onApply }) {
  const { t: tr } = useBahasa()
  // Fase 6: Escape menutup, Tab terjebak di dalam dialog (lib/aksesDialog.js).
  // Hook HARUS di atas `if (!open) return null` supaya urutan hook stabil.
  const refDialog = useRef(null)
  useDialogAkses(refDialog, open, onClose)
  const [tipe, setTipe] = useState('hari')
  const [range, setRange] = useState({ start: '', end: '' })
  const [errMsg, setErrMsg] = useState('')

  useEffect(() => {
    if (!open) return
    setTipe(['hari', 'semua', '7hari', '30hari', 'rentang'].includes(chip) ? chip : 'semua')
    setRange({ start: rentang.start ?? '', end: rentang.end ?? '' })
    setErrMsg('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  function terapkan() {
    if (tipe === 'rentang') {
      if (!range.start || !range.end) {
        setErrMsg(tr('filter_tanggal_mulai_akhir'))
        return
      }
      if (range.start > range.end) {
        setErrMsg(tr('filter_tanggal_terbalik'))
        return
      }
      onApply({ chip: 'rentang', rentang: range })
    } else {
      onApply({ chip: tipe })
    }
    onClose()
  }

  const Opsi = ({ id, label, subtitle = null, primary = false }) => (
    <label className={`flex cursor-pointer items-center justify-between py-3 ${id === 'rentang' ? '' : 'border-b border-gray-100'}`}>
      <div>
        <span className={`block text-sm font-medium ${primary ? 'text-[var(--color-neu-income)]' : 'text-slate-800'}`}>{label}</span>
        {subtitle !== null && <span className="text-xs text-slate-500">{subtitle}</span>}
      </div>
      <input
        type="radio"
        name="filterTipeModal"
        checked={tipe === id}
        onChange={() => {
          setTipe(id)
          setErrMsg('')
        }}
        className="clay-radio"
      />
    </label>
  )

  return portalBody(
    <div
      className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div ref={refDialog} role="dialog" aria-modal="true" aria-label={tr('filter_transaksi')} tabIndex={-1} className="clay-sheet clay-key-primary modal-sheet-bottom flex max-h-[90vh] w-full flex-col overflow-hidden sm:max-w-sm" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 pb-4 pt-5">
          <h3 className="text-lg font-bold text-slate-800">{tr('filter_transaksi')}</h3>
          <button
            onClick={onClose}
            aria-label={tr('tutup')}
            className="clay-chip clay-key-neutral flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-600"
          >
            <span className="material-symbols-outlined icon-lg">close</span>
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4">
          <p className="mb-1 text-xs font-semibold text-slate-500">{tr('tanggal')}</p>

          <div className="flex flex-col">
            <Opsi id="hari" label={tr('hari_ini')} subtitle={tanggalTampil(isoHariIni())} />
            <Opsi id="semua" label={tr('semua_transaksi')} />
            <Opsi id="7hari" label={tr('filter_7hari')} subtitle={rentangNHari(7)} />
            <Opsi id="30hari" label={tr('filter_30hari')} subtitle={rentangNHari(30)} />
            <Opsi id="rentang" label={tr('pilih_periode')} primary />
          </div>

          {tipe === 'rentang' && (
            <div className="mt-2">
              <ClayDateInput
                range
                accent
                value={range}
                onChange={(r) => {
                  setRange(r)
                  setErrMsg('')
                }}
                placeholder={tr('pilih_periode')}
              />
            </div>
          )}
          {errMsg && (
            <p role="alert" className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">
              {errMsg}
            </p>
          )}
        </div>

        <div className="flex shrink-0 gap-3 border-t border-gray-100 px-5 py-4">
          <button
            onClick={onClose}
            className="clay-btn-secondary clay-btn btn-md flex-1 text-textSecondary"
          >
            {tr('batal')}
          </button>
          <button
            onClick={terapkan}
            className="clay-btn clay-key-primary solid-primary btn-md flex-1 text-white"
          >
            {tr('terapkan')}
          </button>
        </div>
      </div>
    </div>,
  )
}
