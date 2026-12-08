// Aksesibilitas dialog (Fase 6 re-audit: R-06 focus trap, R-07 Escape,
// R-08 role="dialog"). Satu hook dipakai semua modal supaya perilaku
// keyboard konsisten: Escape menutup, Tab berputar di dalam dialog, fokus
// kembali ke pemicu saat dialog ditutup.
import { useEffect, useRef } from 'react'

// Selektor elemen yang bisa menerima fokus keyboard (pola standar dialog).
export const SELEKTOR_FOKUSABEL =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Daftar elemen fokusabel yang sedang terlihat di dalam wadah. Elemen
// disabled dan yang tersembunyi (offsetParent null) dibuang — tanpanya Tab
// bisa "hilang" ke tombol yang tidak terlihat.
export function daftarFokusabel(el) {
  if (!el?.querySelectorAll) return []
  return [...el.querySelectorAll(SELEKTOR_FOKUSABEL)].filter(
    (n) => !n.disabled && n.offsetParent !== null,
  )
}

// Penjaga keyboard murni (tanpa React) supaya bisa diuji node tanpa browser:
// Escape -> onClose; Tab di ujung -> lompat ke ujung seberang; tanpa elemen
// fokusabel -> Tab dicegah supaya fokus tidak kabur ke belakang dialog.
//
// Lapisan popover di atas dialog (pemilih jam, kalender tanggal — keduanya
// di-portal ke body, di luar elemen dialog): Escape/Tab di dalam lapisan
// ditangani lapisan itu sendiri. Tanpa pengecualian ini, Escape saat popover
// terbuka malah menutup seluruh form, dan Tab tidak pernah bisa masuk ke
// tombol-tombol popover karena penjaga hanya mengenal elemen di dalam dialog.
export function buatPenjagaDialog(el, onClose) {
  return function onKey(e) {
    // Popover yang sedang terbuka pada bidang yang sedang difokus (mis.
    // kalender tanggal saat fokus masih di kolom teksnya): Escape menutup
    // popover itu saja — jangan tutup dialognya. Penanda dipasang/dilepas
    // pemilik popover saat buka/tutup (lihat ClayDateInput).
    if (e.key === 'Escape' && e.target?.closest?.('[data-popover-terbuka]')) return
    const lapisan = e.target?.closest?.('[data-lapisan-popover]')
    if (lapisan) {
      if (e.key === 'Escape') return
      if (e.key === 'Tab') {
        const daftar = daftarFokusabel(lapisan)
        if (!daftar.length) {
          e.preventDefault()
          return
        }
        const pertama = daftar[0]
        const terakhir = daftar[daftar.length - 1]
        const aktif = document.activeElement
        if (e.shiftKey && aktif === pertama) {
          e.preventDefault()
          terakhir.focus()
        } else if (!e.shiftKey && aktif === terakhir) {
          e.preventDefault()
          pertama.focus()
        } else if (!daftar.includes(aktif)) {
          // Fokus nyasar ke elemen non-Tab di dalam lapisan (mis. sel hari
          // kalender): tarik kembali ke elemen pertama lapisan.
          e.preventDefault()
          pertama.focus()
        }
      }
      return
    }
    if (e.key === 'Escape') {
      e.stopPropagation?.()
      onClose?.()
      return
    }
    if (e.key !== 'Tab') return
    const daftar = daftarFokusabel(el)
    if (!daftar.length) {
      e.preventDefault()
      return
    }
    const pertama = daftar[0]
    const terakhir = daftar[daftar.length - 1]
    if (e.shiftKey && document.activeElement === pertama) {
      e.preventDefault()
      terakhir.focus()
    } else if (!e.shiftKey && document.activeElement === terakhir) {
      e.preventDefault()
      pertama.focus()
    }
  }
}

// Hook dialog: pasang penjaga saat dialog terbuka; saat dibuka, fokus ke
// elemen [data-fokus-awal] (atau elemen fokusabel pertama, atau wadah
// sendiri bila tidak ada); saat ditutup, fokus kembali ke pemicu.
// onClose disimpan di ref supaya identitasnya yang berubah tiap render
// tidak membuat effect pasang-lepas listener berulang.
export function useDialogAkses(refDialog, terbuka, onClose) {
  const refTutup = useRef(onClose)
  refTutup.current = onClose

  useEffect(() => {
    if (!terbuka) return
    const el = refDialog.current
    if (!el) return
    const pemicu = document.activeElement
    const target =
      el.querySelector('[data-fokus-awal]') ?? daftarFokusabel(el)[0] ?? el
    target.focus?.()
    const jaga = buatPenjagaDialog(el, () => refTutup.current?.())
    document.addEventListener('keydown', jaga, true)
    return () => {
      document.removeEventListener('keydown', jaga, true)
      if (pemicu && pemicu.focus) pemicu.focus()
    }
  }, [terbuka, refDialog])
}
