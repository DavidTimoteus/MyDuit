import { useEffect, useState } from 'react'
import { useBahasa } from '../../lib/i18n.js'
import FormKategoriModal from './FormKategoriModal.jsx'

// Panel Kelola Kategori — daftar kategori per jenis + tambah / ubah nama /
// hapus berpenjaga. Dipakai di sub-tab "Kategori" (BudgetView).
// Daftar kategori sudah live dari useAkunKategori (filter deleted==false);
// pemakaian dihitung MALAS — hanya saat modal sebuah kategori dibuka.
export default function KategoriPanel({ uid, kategoriList }) {
  const { t: tr } = useBahasa()
  const [modal, setModal] = useState({ open: false, edit: null, modeAwal: 'edit' })
  const [cari, setCari] = useState('')

  // Listen event FAB bottom nav (buka Tambah Kategori) — pola RekeningPanel
  // ('myduit:rekening-add'). Event ini hanya dipasang saat panel mount
  // (sub-tab Kategori aktif), jadi tidak ada pendengar ganda.
  useEffect(() => {
    function onAdd() {
      setModal({ open: true, edit: null, modeAwal: 'edit' })
    }
    window.addEventListener('myduit:kategori-add', onAdd)
    return () => window.removeEventListener('myduit:kategori-add', onAdd)
  }, [])

  // Kelompok dihitung tiap render (TANPA useMemo): di mode demo, db.js
  // memutasi array mock di tempat (referensi sama) — memo dengan deps
  // [kategoriList] akan mengembalikan kelompok basi berisi objek lama
  // sesudah rename/hapus, dan panel tidak ikut berubah sampai remount.
  // Daftar kategori kecil (belasan), jadi memo di sini tidak menghemat apa pun.
  // (Pola yang sama seperti RekeningPanel yang membaca akunList langsung.)
  const daftar = (kategoriList || []).filter((k) => !cari.trim() || k.nama.toLowerCase().includes(cari.trim().toLowerCase()))
  const kelompok = [
    { jenis: 'pengeluaran', daftar: daftar.filter((k) => k.jenis === 'pengeluaran') },
    { jenis: 'pemasukan', daftar: daftar.filter((k) => k.jenis === 'pemasukan') },
  ]

  return (
    <div>
      <div className="mb-3 flex items-center justify-between px-1">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-800">
          <span className="material-symbols-outlined icon-md text-info" style={{ fontVariationSettings: "'FILL' 1" }}>category</span>
          {tr('kategori')}
        </h3>
        <button
          type="button"
          onClick={() => setModal({ open: true, edit: null, modeAwal: 'edit' })}
          className="clay-btn clay-key-blue solid-blue btn-md text-xs font-extrabold text-white"
        >
          <span className="material-symbols-outlined icon-sm">add</span>
          {tr('tambah_kategori')}
        </button>
      </div>

      <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder={tr('cari_kategori')}
        className="clay-input field-md mb-3 w-full rounded-2xl px-3.5 text-sm font-semibold text-slate-800" />
      {(kategoriList || []).length === 0 && (
        <p className="rounded-2xl bg-[var(--color-neu-bg)] px-4 py-6 text-center text-sm font-semibold text-slate-500">
          {tr('kategori_kosong')}
        </p>
      )}

      {kelompok.map(({ jenis, daftar }) =>
        daftar.length > 0 ? (
          <div key={jenis} className="neu-card mb-3 rounded-2xl bg-[var(--color-neu-bg)] p-3">
            <p className={`mb-1 flex items-center gap-1.5 px-1 text-[11px] font-extrabold uppercase tracking-wide ${jenis === 'pemasukan' ? 'text-incomeText' : 'text-expenseText'}`}>
              <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                {jenis === 'pemasukan' ? 'trending_up' : 'trending_down'}
              </span>
              {jenis === 'pemasukan' ? tr('pemasukan') : tr('pengeluaran')}
              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold text-slate-600">{daftar.length}</span>
            </p>
            {daftar.map((k, i) => (
              <div key={k.id} className={`flex items-center gap-2 py-2 ${i > 0 ? 'border-t border-slate-300/60' : ''}`}>
                <span className="min-w-0 flex-1 break-words text-[15px] font-extrabold leading-snug text-slate-800" title={k.nama}>
                  {k.nama}
                </span>
                <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${jenis === 'pemasukan' ? 'bg-emerald-100 text-incomeText' : 'bg-red-50 text-expenseText'}`}>
                  <span className="material-symbols-outlined icon-2xs" aria-hidden="true">
                    {jenis === 'pemasukan' ? 'trending_up' : 'trending_down'}
                  </span>
                  {jenis === 'pemasukan' ? tr('pemasukan') : tr('pengeluaran')}
                </span>
                <button
                  type="button"
                  onClick={() => setModal({ open: true, edit: k, modeAwal: 'edit' })}
                  aria-label={tr('edit_kategori_aria', { nama: k.nama })}
                  className="neu-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-600 transition-all hover:text-slate-900 active:scale-95"
                >
                  <span className="material-symbols-outlined icon-sm">edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModal({ open: true, edit: k, modeAwal: 'hapus' })}
                  aria-label={tr('hapus_kategori_aria', { nama: k.nama })}
                  className="neu-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-slate-600 transition-all hover:text-danger active:scale-95"
                >
                  <span className="material-symbols-outlined icon-sm">delete</span>
                </button>
              </div>
            ))}
          </div>
        ) : null,
      )}

      <FormKategoriModal
        open={modal.open}
        onClose={() => setModal({ open: false, edit: null, modeAwal: 'edit' })}
        uid={uid}
        edit={modal.edit}
        kategoriList={kategoriList}
        modeAwal={modal.modeAwal}
      />
    </div>
  )
}
