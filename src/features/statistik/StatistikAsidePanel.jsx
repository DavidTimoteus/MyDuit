import { useEffect, useMemo, useState } from 'react'
import { formatCurrency, formatRupiah, tanggalPendek, tanggalTampil, uangAktif } from '../../lib/format.js'
import { useKursVersi } from '../../lib/useKurs.js'
import { useBahasa } from '../../lib/i18n.js'
import { ambilRingkasanPanel } from '../../lib/ringkasanPanel.js'

// Panel kanan khusus tab Statistik (desktop only). Render di Shell dengan
// `tab === 'statistik'`. Subscribe ringkasan via event `myduit:statistik-update`
// yang dikirim StatistikView tiap data berubah — menjaga panel ini tidak
// menggandakan query Firestore.
//
// Layout konsisten standar 3D Claymorphism:
//   - Kanvas netral clay (clay-key-neutral)
//   - 2 Kartu konsolidasi (Ringkasan Pengeluaran & Rasio Tabungan + Pola & Kategori Boros)
//   - 1 Baris metrik cepat 3-kolom (menggantikan tumpukan kartu yang sebelumnya berjejal)
//   - Bebas dari penumpukan konten, bebas tabrakan bayangan, dan ramah pembacaan
export default function StatistikAsidePanel({ uid }) {
  const { t: tr } = useBahasa()
  useKursVersi()
  const [data, setData] = useState(() => ambilRingkasanPanel('myduit:statistik-update', uid))

  useEffect(() => {
    function onUpdate(e) {
      setData(e.detail)
    }
    window.addEventListener('myduit:statistik-update', onUpdate)
    return () => window.removeEventListener('myduit:statistik-update', onUpdate)
  }, [])

  // Placeholder saat pertama kali dimuat. Dibungkus useMemo supaya identitasnya
  // stabil antar-render — kalau tidak, useMemo di bawah dianggap selalu berubah.
  const ringkas = useMemo(
    () =>
      data || {
        in: 0, out: 0, saldo: 0, rataHarian: 0, akunList: 0,
        jmlTransaksi: 0, kategoriAktif: 0,
        pengeluaranTerbesar: null,
        hariAktif: 0, jumlahHariBulan: 0,
        rataPengeluaranHariAktif: 0,
        hariPalingBoros: null,
        terbesarPemasukan: null,
        topKategoriBoros: [],
      },
    [data],
  )
  const { pengeluaranTerbesar } = ringkas
  const { currency, locale } = uangAktif()
  const rpStat = (n) => (ringkas.sudahTampil ? formatCurrency(n || 0, currency, locale) : formatRupiah(n || 0))

  // Tanpa pemasukan tercatat rasio tidak terdefinisi (bukan 0%).
  // Negatif = pengeluaran tercatat melebihi pemasukan tercatat periode
  // ini; bar-nya merah, bukan hijau penuh dari nilai mutlak.
  const rasioTabungan = useMemo(() => {
    if (!ringkas.in) return null
    return Math.round((ringkas.saldo / ringkas.in) * 100)
  }, [ringkas])
  const rasioNegatif = rasioTabungan !== null && rasioTabungan < 0


  function handleCetakPdf() {
    window.dispatchEvent(new CustomEvent('myduit:export-pdf'))
  }

  return (
    <aside className="hidden xl:flex xl:h-full xl:w-[350px] xl:min-w-[350px] xl:max-w-[350px] xl:shrink-0 xl:grow-0 xl:flex-col xl:overflow-hidden xl:p-4 xl:pl-2">
      <div className="clay clay-key-neutral flex h-full flex-col overflow-y-auto hide-scrollbar rounded-[28px] bg-surfaceContainerLowest p-5 w-full min-w-0">
        {/* Header — judul "Statistik Cepat" + tombol Cetak PDF di kanan */}
        <div className="flex shrink-0 items-center justify-between px-1 pb-3">
          <h2 className="text-base font-extrabold tracking-tight text-slate-800">{tr('statistik_cepat')}</h2>
          <button
            onClick={handleCetakPdf}
            aria-label={tr('pdf_judul')}
            title={tr('pdf_judul')}
            className="pdf-action-btn clay-key-danger"
          >
            <span className="material-symbols-outlined icon-md">picture_as_pdf</span>
          </button>
        </div>
        <div className="mb-3.5 h-px shrink-0 bg-slate-200/70"></div>

        {/* Kontainer Konten: vertikal gap yang lega, tanpa penumpukan kartu */}
        <div className="flex flex-1 flex-col gap-3.5">
          {/* KARTU 1: Ringkasan Pengeluaran Terbesar & Rasio Tabungan (Tersatukan) */}
          <div className="clay-card clay-key-neutral shrink-0 rounded-[22px] bg-surfaceContainerLowest p-4 space-y-3">
            {/* Bagian A: Pengeluaran Terbesar */}
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr('pengeluaran_terbesar')}</p>
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                  <span className="material-symbols-outlined icon-md">shopping_cart</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-800">{pengeluaranTerbesar?.nama ?? '—'}</p>
                  <p className="text-[11px] font-medium leading-tight text-textSecondary">
                    {pengeluaranTerbesar
                      ? tr('dari_total', { n: ((pengeluaranTerbesar.total / Math.max(1, ringkas.out)) * 100).toFixed(0) })
                      : tr('belum_ada_data_periode')}
                  </p>
                </div>
                <p className="shrink-0 font-mono text-xs font-bold text-expenseText">{rpStat(pengeluaranTerbesar?.total ?? 0)}</p>
              </div>
            </div>

            <div className="h-px bg-slate-100"></div>

            {/* Bagian B: Rasio Tabungan */}
            <div>
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr('rasio_tabungan')}</p>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <span className={`font-mono text-2xl font-black tabular-nums ${rasioNegatif ? 'text-expenseText' : 'text-incomeText'}`}>
                  {rasioTabungan === null ? '—' : `${rasioTabungan}%`}
                </span>
                <span className="text-right text-[11px] font-semibold text-textSecondary">{tr('sisa_pemasukan_setelah_belanja')}</span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-slate-100 border border-slate-200/50"
                role="img"
                aria-label={rasioTabungan === null
                  ? tr('rasio_tabungan_tanpa_pemasukan')
                  : `${tr('rasio_tabungan')} ${rasioTabungan}%`}
              >
                <div
                  className={`progress-bar-fill h-full rounded-full ${rasioNegatif ? 'bg-danger' : 'bg-primary'}`}
                  style={{ width: `${Math.min(100, Math.abs(rasioTabungan ?? 0))}%` }}
                ></div>
              </div>
              <p className="mt-2 text-[11px] font-semibold leading-snug text-slate-600">
                {tr('rasio_tabungan_konteks', { masuk: rpStat(ringkas.in), keluar: rpStat(ringkas.out) })}
              </p>
              {rasioNegatif && (
                <p className="mt-1 text-[11px] italic leading-snug text-expenseText">
                  {tr('rasio_tabungan_negatif')}
                </p>
              )}
              {rasioTabungan === null && (
                <p className="mt-1 text-[11px] italic leading-snug text-textSecondary">
                  {tr('rasio_tabungan_tanpa_pemasukan')}
                </p>
              )}
            </div>
          </div>

          {/* KARTU 2: Pola Pengeluaran & Kategori Paling Boros (Tersatukan) */}
          <div className="clay-card clay-key-neutral shrink-0 rounded-[22px] bg-surfaceContainerLowest p-4 space-y-3">
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr('pola_pengeluaran')}</p>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-textSecondary">
                    <span className="material-symbols-outlined icon-sm text-blue-600">event_available</span>
                    {ringkas.periodeLabel || tr('periode_label_harian')}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800">
                    {ringkas.hariAktif}
                    {ringkas.jumlahHariBulan > 0 && (
                      <span className="font-sans font-medium text-textSecondary">
                        {' '}/ {ringkas.jumlahHariBulan}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-textSecondary">
                    <span className="material-symbols-outlined icon-sm text-amber-600">local_fire_department</span>
                    {tr('rata_hari_aktif')}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800">
                    {rpStat(ringkas.rataPengeluaranHariAktif)}
                  </span>
                </div>
              </div>

              {ringkas.hariPalingBoros && (
                <>
                  <div className="my-2 h-px bg-slate-100" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-textSecondary">
                      <span className="material-symbols-outlined icon-sm text-red-600">trending_up</span>
                      {tr('hari_paling_boros')}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-expenseText">
                      {rpStat(ringkas.hariPalingBoros.total)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] font-medium text-textSecondary">
                    {ringkas.hariPalingBoros.tgl ? tanggalTampil(ringkas.hariPalingBoros.tgl) : '—'}
                    {ringkas.terbesarPemasukan && (
                      <> · {tr('pemasukan_kecil')} {ringkas.terbesarPemasukan.nama}</>
                    )}
                  </p>
                </>
              )}
            </div>

            {/* Top 3 kategori boros */}
            {ringkas.topKategoriBoros.length > 0 && (
              <>
                <div className="h-px bg-slate-100"></div>
                <div>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {tr('kategori_paling_boros')}
                  </p>
                  <div className="space-y-1.5">
                    {ringkas.topKategoriBoros.map((k, i) => {
                      const bagian = ringkas.out > 0 ? Math.round((k.total / ringkas.out) * 100) : 0
                      return (
                        <div key={k.id} className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-textSecondary">
                            <span className="w-3 shrink-0 font-mono text-[10px] font-bold text-slate-500">
                              {i + 1}.
                            </span>
                            <span className="truncate">{k.nama}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800">
                            {bagian}%
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* KARTU 3: Metrik Ringkas 3-Kolom (Menggantikan 3 kartu vertikal yang berdesakan) */}
          <div className="mt-auto shrink-0 pt-1">
            <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">{tr('metrik_ringkas')}</p>
            <div className="grid grid-cols-3 gap-2">
              <div className="clay-card-soft flex flex-col items-center justify-center rounded-[16px] bg-surfaceContainerLowest p-2.5 text-center">
                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 truncate w-full">{tr('rata_harian')}</span>
                <span className="mt-1 font-mono text-[11px] font-extrabold text-slate-800 truncate w-full" title={formatRupiah(ringkas.rataHarian)}>
                  {formatRupiah(ringkas.rataHarian)}
                </span>
                {ringkas.rataHarianSampai && (
                  <span className="mt-0.5 text-[9px] font-medium leading-tight text-textSecondary">
                    {tr('rata_harian_cakupan', { tanggal: tanggalPendek(ringkas.rataHarianSampai), hari: ringkas.rataHarianHari ?? 0 })}
                  </span>
                )}
              </div>
              <div className="clay-card-soft flex flex-col items-center justify-center rounded-[16px] bg-surfaceContainerLowest p-2.5 text-center">
                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 truncate w-full">{tr('transaksi')}</span>
                <span className="mt-1 font-mono text-sm font-extrabold text-slate-800">
                  {ringkas.jmlTransaksi ?? 0}
                </span>
              </div>
              <div className="clay-card-soft flex flex-col items-center justify-center rounded-[16px] bg-surfaceContainerLowest p-2.5 text-center">
                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 truncate w-full">{tr('kategori')}</span>
                <span className="mt-1 font-mono text-sm font-extrabold text-slate-800">
                  {ringkas.kategoriAktif ?? 0}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
