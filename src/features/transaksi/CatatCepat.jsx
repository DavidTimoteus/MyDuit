import { useEffect, useMemo, useRef, useState } from 'react'
import { buatTransaksiId, hapusTransaksi, simpanTransaksi } from '../../lib/db.js'
import { parseCatatCepat, sisaAnggaranSetelah, teksBerbagiDariUrl } from '../../lib/catatCepat.js'
import { MAKS_FAVORIT, hapusFavorit, muatFavorit, sanitasiFavorit, tambahFavorit } from '../../lib/favoritCatat.js'
import { useBudgetBulan } from '../budget/useBudgetBulan.js'
import { useRolloverMasuk } from '../budget/useRollover.js'
import { ambilTransaksiBudgetBulan } from '../budget/dataBudget.js'
import { IS_DEMO_UID, MOCK_TRANSAKSI } from '../../lib/mockData.js'
import { formatRupiah, tanggalTampil } from '../../lib/format.js'
import { pesanErrorSimpan } from '../../lib/pesanError.js'
import { useBahasa } from '../../lib/i18n.js'
import { ClaySelect } from '../../components/clay-ui.jsx'

// Catat cepat satu baris di atas daftar transaksi (tab bawaan, tanpa
// mengubah navigasi). Parser lokal; pratinjau WAJIB ditinjau sebelum
// simpan — tidak ada simpan otomatis. Simpan lewat simpanTransaksi yang
// sama dengan form biasa, jadi mutasi/outbox/sync ikut jalur yang ada.
export default function CatatCepat({ uid, akunList, kategoriList }) {
  const { t: tr } = useBahasa()
  const [teks, setTeks] = useState('')
  const [koreksi, setKoreksi] = useState({})
  const [menyimpan, setMenyimpan] = useState(false)
  // Favorit lokal per perangkat per pengguna (localStorage, tanpa sync).
  const [favorit, setFavorit] = useState(() => muatFavorit(uid))
  const inputRef = useRef(null)

  useEffect(() => { setFavorit(muatFavorit(uid)) }, [uid])

  // Share-target: teks dari aplikasi lain mendarat di kolom untuk
  // ditinjau, tidak langsung disimpan. Query dibersihkan dari URL.
  useEffect(() => {
    const berbagi = teksBerbagiDariUrl(window.location.search)
    if (berbagi) {
      setTeks(berbagi)
      history.replaceState(null, '', window.location.pathname)
      inputRef.current?.focus()
    }
  }, [])

  const hasil = useMemo(
    () => (teks.trim() ? parseCatatCepat(teks, { akunList, kategoriList }) : null),
    [teks, akunList, kategoriList],
  )
  const jenis = koreksi.jenis ?? hasil?.jenis ?? 'pengeluaran'
  const akunId = koreksi.akunId ?? hasil?.akunId ?? ''
  const kategoriId = koreksi.kategoriId ?? hasil?.kategoriId ?? ''
  const akun = akunList.find((a) => a.id === akunId)
  const kategori = kategoriList.find((k) => k.id === kategoriId)
  const saldoKurang = jenis === 'pengeluaran' && akun && hasil?.jumlah != null
    && (Number(akun.saldo) || 0) < hasil.jumlah
  const bisaSimpan = Boolean(hasil?.jumlah > 0 && akunId && kategoriId && !saldoKurang && !menyimpan)
  const kategoriPilihan = kategoriList.filter((k) => k.jenis === jenis)
  const [tahunTx, bulanTx] = (hasil?.tanggal || new Date().toISOString().slice(0, 10)).split('-').map(Number)
  const budgets = useBudgetBulan(uid, bulanTx - 1, tahunTx)
  const { perKategori: rolloverPerKategori, gagal: rolloverGagal } = useRolloverMasuk(uid, bulanTx - 1, tahunTx)

  function ubahTeks(v) {
    setTeks(v)
    setKoreksi({})
  }

  const teksBersih = sanitasiFavorit(teks)
  const sudahFavorit = favorit.some((f) => f.toLowerCase() === teksBersih.toLowerCase())
  const bisaFavorit = Boolean(hasil?.jumlah > 0 && teksBersih && !sudahFavorit)

  function pakaiFavorit(f) {
    // Hanya mengisi kolom + pratinjau; nominal hari ini bisa beda,
    // jadi simpan tetap lewat tombol Simpan sesudah ditinjau.
    ubahTeks(f)
    inputRef.current?.focus()
  }

  function simpanFavorit() {
    const r = tambahFavorit(uid, teks)
    setFavorit(r.daftar)
    window.dispatchEvent(new CustomEvent('myduit:toast', {
      detail: r.ok
        ? { type: 'success', msg: tr('favorit_tersimpan') }
        : { type: 'info', msg: tr('favorit_penuh', { maks: MAKS_FAVORIT }) },
    }))
  }

  function buangFavorit(f) {
    setFavorit(hapusFavorit(uid, f).daftar)
  }

  async function simpan(e) {
    e.preventDefault()
    if (!bisaSimpan) return
    setMenyimpan(true)
    const docId = buatTransaksiId(uid)
    const catatan = hasil.catatan || kategori?.nama || ''
    try {
      await simpanTransaksi(uid, {
        id: docId,
        jumlah: hasil.jumlah,
        jenis,
        kategoriId,
        kategoriNama: kategori?.nama ?? '',
        akunId,
        akunNama: akun?.nama ?? '',
        tanggal: hasil.tanggal,
        catatan,
      })
      window.dispatchEvent(new CustomEvent('myduit:transaksi-added', {
        detail: {
          item: {
            id: docId, jumlah: hasil.jumlah, jenis, kategoriId,
            kategoriNama: kategori?.nama ?? '', akunId, akunNama: akun?.nama ?? '',
            tanggal: hasil.tanggal, catatan, deleted: false,
            createdAt: new Date().toISOString(),
          },
        },
      }))
      // Umpan balik sisa anggaran kategori bulan itu, hanya bila
      // anggarannya memang ada — pola pemenang catat-via-chat: sisa
      // langsung dibalas tiap selesai catat, tanpa mengarang angka.
      let pesan = tr('catat_cepat_tersimpan')
      if (jenis === 'pengeluaran') {
        try {
          const [th, bl] = hasil.tanggal.split('-').map(Number)
          const awal = `${hasil.tanggal.slice(0, 8)}01`
          const akhir = `${hasil.tanggal.slice(0, 8)}${String(new Date(th, bl, 0).getDate()).padStart(2, '0')}`
          const transaksiBulan = IS_DEMO_UID(uid)
            ? MOCK_TRANSAKSI.filter((t) => !t.deleted && t.tanggal >= awal && t.tanggal <= akhir)
            : await ambilTransaksiBudgetBulan(uid, { start: awal, end: akhir, batas: 1000 })
          const sisa = transaksiBulan && sisaAnggaranSetelah({
            budgets, transaksiBulan, kategoriId, jumlah: hasil.jumlah, idBaru: docId,
            rollover: rolloverPerKategori[kategoriId] || 0,
            bulan: bl - 1, tahun: th,
          })
          if (sisa != null) {
            pesan += ` ${tr(sisa >= 0 ? 'catat_cepat_sisa_anggaran' : 'catat_cepat_lewat_anggaran', {
              kategori: kategori?.nama ?? '', sisa: formatRupiah(Math.abs(sisa)),
            })}`
          }
        } catch { /* umpan balik anggaran opsional; transaksi sudah tersimpan */ }
      }
      const itemTersimpan = {
        id: docId, jumlah: hasil.jumlah, jenis, kategoriId,
        kategoriNama: kategori?.nama ?? '', akunId, akunNama: akun?.nama ?? '',
        tanggal: hasil.tanggal, catatan, deleted: false,
      }
      window.dispatchEvent(new CustomEvent('myduit:toast', {
        detail: {
          type: 'success', msg: pesan,
          actionLabel: tr('catat_cepat_urungkan'),
          onAction: async () => {
            try {
              await hapusTransaksi(uid, itemTersimpan)
              window.dispatchEvent(new CustomEvent('myduit:transaksi-deleted', { detail: { ids: [docId] } }))
              window.dispatchEvent(new CustomEvent('myduit:toast', {
                detail: { type: 'info', msg: tr('catat_cepat_diurungkan') },
              }))
            } catch (err) {
              window.dispatchEvent(new CustomEvent('myduit:toast', {
                detail: { type: 'error', msg: pesanErrorSimpan(tr('aksi_menghapus_transaksi'), err) },
              }))
            }
          },
        },
      }))
      setTeks('')
      setKoreksi({})
    } catch (err) {
      window.dispatchEvent(new CustomEvent('myduit:toast', {
        detail: { type: 'error', msg: pesanErrorSimpan(tr('aksi_menyimpan_transaksi'), err) },
      }))
    } finally {
      setMenyimpan(false)
    }
  }

  return (
    <form
      onSubmit={simpan}
      className="clay clay-card clay-key-primary mb-3 rounded-[22px] p-3"
      aria-label={tr('catat_cepat_judul')}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor="catat-cepat-input" className="flex items-center gap-1.5 text-sm font-extrabold text-slate-800">
          <span className="material-symbols-outlined icon-md text-primary" aria-hidden="true">bolt</span>
          {tr('catat_cepat_judul')}
        </label>
        {bisaFavorit && (
          <button type="button" onClick={simpanFavorit} title={tr('favorit_lokal')}
            className="clay-chip inline-flex shrink-0 items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-primary touch-manipulation">
            <span className="material-symbols-outlined icon-xs" aria-hidden="true">add</span>
            {tr('favorit_simpan')}
          </button>
        )}
      </div>
      <div className="flex min-w-0 gap-2">
        <input
          id="catat-cepat-input"
          ref={inputRef}
          value={teks}
          onChange={(e) => ubahTeks(e.target.value)}
          placeholder={tr('catat_cepat_placeholder')}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={200}
          className="clay-input min-w-0 flex-1 border-none px-3.5 py-2.5 text-base sm:text-sm rounded-[16px] touch-manipulation placeholder:text-textSecondary"
        />
        <button
          type="submit"
          disabled={!bisaSimpan}
          className="clay-btn clay-key-primary solid-primary btn-md shrink-0 font-bold text-white disabled:opacity-50 touch-manipulation"
        >
          {tr(menyimpan ? 'catat_cepat_menyimpan' : 'simpan')}
        </button>
      </div>
      {!hasil && <p className="sr-only">{tr('catat_cepat_petunjuk')}</p>}

      {favorit.length > 0 && (
        <div className="mt-2" title={tr('favorit_lokal')}>
          <div className="flex min-w-0 flex-nowrap gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {favorit.map((f) => (
              <span key={f} className="clay-chip inline-flex max-w-[70%] shrink-0 items-center gap-0.5 py-1 pl-3 pr-1 text-xs font-bold text-slate-700">
                <button
                  type="button"
                  onClick={() => pakaiFavorit(f)}
                  aria-label={tr('favorit_pakai', { teks: f })}
                  className="min-w-0 truncate touch-manipulation"
                >
                  {f}
                </button>
                <button
                  type="button"
                  onClick={() => buangFavorit(f)}
                  aria-label={tr('favorit_hapus', { teks: f })}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 touch-manipulation hover:text-red-600"
                >
                  <span className="material-symbols-outlined icon-xs" aria-hidden="true">close</span>
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {hasil && (
        <div className="mt-2.5" aria-live="polite">
          <p className="text-[11px] font-bold uppercase tracking-wide text-textSecondary">
            {tr('catat_cepat_pratinjau')}
          </p>
          <p className="mt-1 min-w-0 text-sm font-bold text-slate-800">
            {hasil.jumlah != null ? formatRupiah(hasil.jumlah) : '—'}
            {hasil.catatan ? ` · ${hasil.catatan}` : ''}
            {` · ${tanggalTampil(hasil.tanggal)}`}
          </p>

          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 sm:gap-2">
            <div className="order-1 min-w-0 sm:order-none">
              <label htmlFor="catat-cepat-jenis" className="mb-1 block truncate text-[10px] font-semibold text-textSecondary sm:text-xs">
                {tr('pemasukan')} / {tr('pengeluaran')}
              </label>
              <ClaySelect
                id="catat-cepat-jenis"
                value={jenis}
                onChange={(v) => setKoreksi((k) => ({ ...k, jenis: v, kategoriId: '' }))}
                options={[
                  { value: 'pengeluaran', label: tr('pengeluaran'), sublabel: `↘ ${tr('pengeluaran')}` },
                  { value: 'pemasukan', label: tr('pemasukan'), sublabel: `↗ ${tr('pemasukan')}` },
                ]}
              />
            </div>
            <div className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
              <label htmlFor="catat-cepat-rekening" className="mb-1 block truncate text-[10px] font-semibold text-textSecondary sm:text-xs">
                {tr('rekening')}
              </label>
              <ClaySelect
                id="catat-cepat-rekening"
                value={akunId}
                onChange={(v) => setKoreksi((k) => ({ ...k, akunId: v }))}
                placeholder={tr('catat_cepat_pilih_rekening')}
                options={akunList.map((a) => ({
                  value: a.id,
                  label: a.nama,
                  sublabel: formatRupiah(Number(a.saldo) || 0),
                }))}
              />
            </div>
            <div className="order-2 min-w-0 sm:order-none">
              <label htmlFor="catat-cepat-kategori" className="mb-1 block truncate text-[10px] font-semibold text-textSecondary sm:text-xs">
                {tr('kategori')}
              </label>
              <ClaySelect
                id="catat-cepat-kategori"
                value={kategoriId}
                onChange={(v) => setKoreksi((k) => ({ ...k, kategoriId: v }))}
                placeholder={tr('catat_cepat_pilih_kategori')}
                options={kategoriPilihan.map((k) => ({ value: k.id, label: k.nama, sublabel: `${k.jenis === 'pemasukan' ? '↗' : '↘'} ${tr(k.jenis === 'pemasukan' ? 'pemasukan' : 'pengeluaran')}` }))}
              />
            </div>
          </div>

          {rolloverGagal && (
            <p className="mt-2.5 flex items-start gap-1.5 text-xs font-semibold text-amber-700" role="alert">
              <span className="material-symbols-outlined icon-xs shrink-0" aria-hidden="true">warning</span>
              {tr('rollover_gagal_muat')}
            </p>
          )}
          {hasil.ragu.length > 0 && (
            <ul className="mt-2.5 space-y-1 text-xs font-semibold text-amber-700">
              {hasil.ragu.map((r) => (
                <li key={r} className="flex items-start gap-1.5">
                  <span className="material-symbols-outlined icon-xs shrink-0" aria-hidden="true">warning</span>
                  {tr(`catat_cepat_ragu_${r}`)}
                </li>
              ))}
            </ul>
          )}
          {saldoKurang && (
            <p className="mt-2.5 flex items-start gap-1.5 text-xs font-semibold text-red-600" role="alert">
              <span className="material-symbols-outlined icon-xs shrink-0" aria-hidden="true">lock</span>
              {tr('saldo_tidak_cukup', { nama: akun.nama })}
            </p>
          )}
        </div>
      )}
    </form>
  )
}
