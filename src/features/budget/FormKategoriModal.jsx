import { useEffect, useRef, useState } from 'react'
import { useDialogAkses } from '../../lib/aksesDialog.js'
import { ambilAtauBuatKategori, cekPemakaianKategori, hapusKategori, updateKategori } from '../../lib/db.js'
import { cariDuplikatKategori, normalisasiNamaKategori } from '../../lib/kategori.js'
import { apakahNamaKamusOcr } from '../../lib/strukMeta.js'
import { useBahasa } from '../../lib/i18n.js'
import { ClaySelect } from '../../components/clay-ui.jsx'
import { portalBody } from '../../lib/portal.js'
import { pesanErrorSimpan } from '../../lib/pesanError.js'

// Modal Tambah / Ubah Kategori — pola FormRekeningModal (portalBody,
// useDialogAkses, optimistic-close untuk simpan, toast bila gagal).
// Mode hapus: `modeAwal: 'hapus'` langsung membuka langkah konfirmasi hapus.
// Hapus ditegakkan fail-closed: hanya bila pemakaian TERBUKTI 0 (jumlah === 0
// di transaksi & budget); bila pemakaian tak bisa dipastikan (offline),
// hapus ditolak sampai online.
export default function FormKategoriModal({ open, onClose, uid, edit, kategoriList, modeAwal }) {
  const { t: tr } = useBahasa()
  const [nama, setNama] = useState('')
  const [jenis, setJenis] = useState('pengeluaran')
  const [error, setError] = useState('')
  const [langkah, setLangkah] = useState('form')
  const [pemakaian, setPemakaian] = useState(null)
  const [memeriksa, setMemeriksa] = useState(false)
  const [menghapus, setMenghapus] = useState(false)
  const [saving, setSaving] = useState(false)
  const submittedRef = useRef(false)
  const refDialog = useRef(null)
  useDialogAkses(refDialog, open, onClose)

  useEffect(() => {
    if (open) submittedRef.current = false
  }, [open, edit?.id])

  // Isi ulang tiap kali modal dibuka (pola FormRekeningModal).
  const kunci = open ? `${open}-${edit?.id ?? 'baru'}-${modeAwal ?? 'edit'}` : 'tutup'
  const [kunciLama, setKunciLama] = useState(kunci)
  if (kunci !== kunciLama) {
    setKunciLama(kunci)
    setNama(edit?.nama ?? '')
    setJenis(edit?.jenis ?? 'pengeluaran')
    setError('')
    setLangkah(modeAwal === 'hapus' ? 'konfirmHapus' : 'form')
    setPemakaian(null)
    setMemeriksa(false)
    setMenghapus(false)
  }

  // Cek pemakaian saat modal edit dibuka (malas: tidak dihitung untuk semua
  // kategori di panel — hanya untuk yang sedang dibuka).
  // editId diturunkan dulu supaya deps effect lengkap tanpa me-refetch
  // tiap identitas objek edit berubah (perilaku sama seperti sebelumnya).
  const editId = edit?.id
  useEffect(() => {
    if (!open || !editId) return
    let batal = false
    setMemeriksa(true)
    cekPemakaianKategori(uid, editId)
      .then((p) => {
        if (!batal) setPemakaian(p)
      })
      .catch(() => {
        if (!batal) setPemakaian(null)
      })
      .finally(() => {
        if (!batal) setMemeriksa(false)
      })
    return () => {
      batal = true
    }
  }, [open, editId, uid])

  if (!open) return null

  const namaLamaKamusOcr = edit ? apakahNamaKamusOcr(edit.nama, edit.jenis) : false
  const dipakai = pemakaian
    ? pemakaian.transaksi.dipakai || pemakaian.budget.dipakai
    : false
  const pemakaianPastiNol = pemakaian
    ? pemakaian.transaksi.jumlah === 0 && pemakaian.budget.jumlah === 0
    : false
  const pemakaianTakPasti = pemakaian
    ? pemakaian.transaksi.jumlah === null || pemakaian.budget.jumlah === null
    : false

  function teksPemakaian() {
    if (!pemakaian) return ''
    const bagian = []
    // Jumlah null + dipakai = terbukti dipakai tapi angkanya tak diketahui
    // (offline) — tampilkan ≥1 supaya pemakaian tidak kelihatan lebih kecil.
    if (pemakaian.transaksi.jumlah !== null) {
      bagian.push(`${tr('kategori_pemakaian_transaksi')}: ${pemakaian.transaksi.jumlah}`)
    } else if (pemakaian.transaksi.dipakai) {
      bagian.push(`${tr('kategori_pemakaian_transaksi')}: ≥1`)
    }
    if (pemakaian.budget.jumlah !== null) {
      bagian.push(`${tr('kategori_pemakaian_budget')}: ${pemakaian.budget.jumlah}`)
    } else if (pemakaian.budget.dipakai) {
      bagian.push(`${tr('kategori_pemakaian_budget')}: ≥1`)
    }
    if (bagian.length === 0) return ''
    return `${tr('kategori_dipakai_di')} ${bagian.join(' · ')}`
  }

  async function submit(e) {
    e.preventDefault()
    if (submittedRef.current) return
    const namaBersih = normalisasiNamaKategori(nama)
    if (!namaBersih) return setError(tr('nama_kategori_wajib'))
    if (cariDuplikatKategori(kategoriList, namaBersih, edit?.jenis ?? jenis, edit?.id ?? null)) {
      return setError(tr('nama_kategori_duplikat'))
    }
    submittedRef.current = true
    const namaSnap = namaBersih
    const jenisSnap = edit?.jenis ?? jenis
    const editSnap = edit

    // OPTIMISTIC: tutup modal sekarang, commit Firestore di background
    // (pola FormRekeningModal). Duplikat dicek ulang di db.js sebelum tulis.
    setError('')
    setSaving(false)
    onClose()

    ;(async () => {
      try {
        if (editSnap) {
          await updateKategori(uid, editSnap.id, { nama: namaSnap })
        } else {
          await ambilAtauBuatKategori(uid, namaSnap, jenisSnap, { tungguServer: true })
        }
      } catch (e2) {
        console.warn('[kategori-simpan] gagal:', e2?.message ?? e2)
        window.dispatchEvent(new CustomEvent('myduit:toast', { detail: { type: 'error', msg: pesanErrorSimpan(tr('kategori'), e2) } }))
      }
    })()
  }

  async function konfirmHapus() {
    if (menghapus) return
    setMenghapus(true)
    setError('')
    try {
      await hapusKategori(uid, edit.id)
      onClose()
    } catch (e2) {
      console.warn('[kategori-hapus] gagal:', e2?.message ?? e2)
      setError(e2?.message === tr('err_kategori_masih_dipakai') ? tr('hapus_kategori_dilarang') : tr('kategori_gagal_hapus'))
      setMenghapus(false)
    }
  }

  const judul = langkah === 'konfirmHapus' ? tr('hapus_kategori') : edit ? tr('ubah_kategori') : tr('tambah_kategori')

  return portalBody(
    <div className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <form ref={refDialog} role="dialog" aria-modal="true" aria-label={judul} tabIndex={-1} onClick={(e) => e.stopPropagation()} onSubmit={submit} className="clay-sheet clay-key-blue max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-[24px] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-800">
            <span className="material-symbols-outlined text-blue-700">category</span>
            {judul}
          </h3>
          <button type="button" onClick={onClose} aria-label={tr('tutup')} className="clay-chip clay-key-neutral flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100">
            <span className="material-symbols-outlined icon-md">close</span>
          </button>
        </div>

        {langkah === 'form' ? (
          <>
            <label className="mb-0.5 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{tr('nama_kategori')}</label>
            <input
              value={nama}
              maxLength={100}
              onChange={(e) => setNama(e.target.value)}
              placeholder={tr('nama_kategori')}
              className="clay-field mb-3 w-full rounded-xl px-3 py-2.5 text-sm font-semibold"
            />
            {!edit && (
              <>
                <label className="mb-0.5 block text-[11px] font-semibold text-textSecondary">{tr('kategori_jenis')}</label>
                <ClaySelect
                  value={jenis}
                  onChange={setJenis}
                  options={[
                    { value: 'pengeluaran', label: tr('pengeluaran') },
                    { value: 'pemasukan', label: tr('pemasukan') },
                  ]}
                  className="mb-3"
                />
              </>
            )}
            {edit && (
              <p className="mb-3 text-[11px] leading-tight text-slate-500">
                {tr('kategori_jenis')}: {edit.jenis === 'pemasukan' ? tr('pemasukan') : tr('pengeluaran')}
              </p>
            )}

            {edit && (
              <div className="mb-3 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">
                {memeriksa || !pemakaian ? (
                  tr('kategori_memeriksa')
                ) : dipakai ? (
                  teksPemakaian()
                ) : pemakaianTakPasti ? (
                  tr('kategori_pemakaian_tak_pasti')
                ) : (
                  tr('kategori_tidak_dipakai')
                )}
              </div>
            )}

            {edit && namaLamaKamusOcr && (
              <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] leading-tight font-semibold text-amber-700">
                {tr('kategori_ocr_peringatan')}
              </p>
            )}

            {error && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{error}</p>}
            <button disabled={saving} className="clay-btn clay-key-blue solid-blue btn-lg w-full text-sm font-extrabold text-white disabled:opacity-60">
              <span className="material-symbols-outlined icon-sm">save</span>
              {tr(saving ? 'menyimpan' : 'simpan')}
            </button>

            {edit && (
              <>
                <div className="my-4 border-t border-slate-200" />
                <button
                  type="button"
                  onClick={() => setLangkah('konfirmHapus')}
                  className="clay-btn clay-key-danger solid-danger btn-lg w-full text-sm font-extrabold text-white"
                >
                  <span className="material-symbols-outlined icon-sm">delete</span>
                  {tr('hapus_kategori')}
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <p className="mb-3 text-sm font-semibold text-slate-700">
              {tr('hapus_kategori_konfirm', { nama: edit?.nama ?? '' })}
            </p>
            {memeriksa || !pemakaian ? (
              <p className="mb-3 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">
                {tr('kategori_memeriksa')}
              </p>
            ) : dipakai ? (
              <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">
                {tr('hapus_kategori_dilarang')} {teksPemakaian()}
              </p>
            ) : pemakaianTakPasti ? (
              <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                {tr('kategori_pemakaian_tak_pasti')}
              </p>
            ) : (
              <p className="mb-3 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">
                {tr('kategori_tidak_dipakai')}
              </p>
            )}
            {error && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setLangkah('form')}
                className="clay-btn clay-key-neutral btn-lg flex-1 text-sm font-extrabold"
              >
                {tr('batal')}
              </button>
              <button
                type="button"
                onClick={konfirmHapus}
                disabled={menghapus || !pemakaianPastiNol}
                className="clay-btn clay-key-danger solid-danger btn-lg flex-1 text-sm font-extrabold text-white disabled:opacity-60"
              >
                {menghapus ? tr('menghapus') : tr('hapus_kategori')}
              </button>
            </div>
          </>
        )}
      </form>
    </div>,
  )
}
