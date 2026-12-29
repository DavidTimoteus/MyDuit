import { useMemo, useState } from 'react'
import { formatRupiah, tanggalPendek } from '../../lib/format.js'
import { useBahasa } from '../../lib/i18n.js'
import { hitungAnalisis, muatWajib, simpanWajib } from './analisisKeuangan.js'
import { ambilRasioKurs, bacaBasisMataUang } from '../../lib/kurs.js'
import { useInvestasiList } from '../investasi/useInvestasiList.js'

// Empat kelompok kartu analisis deskriptif di tab Statistik: Posisi, Arus
// Kas, Ketahanan, Beban Utang (+ kendali tercatat di kartu Beban). Setiap
// kartu: satu angka utama, lalu tombol rumus yang membuka definisi,
// komponen, sumber patokan, dan periode/cakupan data. Tanpa vonis, skor,
// atau rekomendasi produk. Penanda kategori wajib lokal per perangkat.

const persen = (v) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(1).replace('.', ',')}%`)
const desimal = (v) => (v === null || v === undefined ? '—' : v.toFixed(1).replace('.', ','))
const rpTanda = (n) => (n < 0 ? `−${formatRupiah(Math.abs(n))}` : formatRupiah(n))
// Rentang bulan awam: 3,6 -> ±3–4 bulan, bukan presisi semu desimal.
const rentangBulan = (tr, v) => {
  if (v === null || v === undefined) return tr('data_belum_cukup')
  if (v < 1) return tr('bertahan_kurang_sebulan')
  const a = Math.floor(v)
  return a === Math.ceil(v) ? tr('bertahan_pas', { a }) : tr('bertahan_rentang', { a, b: Math.ceil(v) })
}

// Hierarki baca sekilas: label biasa, nilai komponen tebal mono;
// warna nilai mengikuti makna (hijau masuk/positif, merah keluar/
// negatif, slate netral) — bukan warna saja, tanda +/− tetap ada.
function BarisKomponen({ label, nilai, kelasNilai = 'text-slate-800' }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="min-w-0 font-medium text-slate-600">{label}</dt>
      <dd className={`shrink-0 font-mono font-extrabold tabular-nums ${kelasNilai}`}>{nilai}</dd>
    </div>
  )
}
const kelasTanda = (n) => (n === null || n === undefined ? 'text-slate-500' : n < 0 ? 'text-expenseText' : 'text-incomeText')

function Kartu({ id, ikon, judul, angkaUtama, kelasAngka = 'text-slate-900', subjudul, buka, onToggle, tr, children, detail }) {
  return (
    <article className="clay clay-card clay-key-primary min-w-0 overflow-hidden" data-analisis-kartu={id}>
      <div className="px-4 py-3.5">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="material-symbols-outlined icon-md text-primary" aria-hidden="true">{ikon}</span>
          <h4 className="font-display text-[15px] font-extrabold leading-snug text-slate-800">{judul}</h4>
        </div>
        <p className={`font-mono text-[26px] font-black leading-tight tracking-tight tabular-nums ${kelasAngka}`}>{angkaUtama}</p>
        <p className="mt-0.5 text-xs font-bold text-slate-600">{subjudul}</p>
        {children}
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={buka}
          className="clay-chip clay-key-neutral mt-2.5 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-extrabold text-slate-700"
        >
          {tr(buka ? 'sembunyikan_rumus' : 'rumus_komponen')}
          <span className="material-symbols-outlined icon-xs" aria-hidden="true">
            {buka ? 'expand_less' : 'expand_more'}
          </span>
        </button>
        {buka && <div className="neu-inset mt-2.5 rounded-xl p-3">{detail}</div>}
      </div>
    </article>
  )
}

export default function AnalisisKeuanganPanel({ uid, transaksi, akunList, utangList, kategoriList }) {
  const { t: tr } = useBahasa()
  const [buka, setBuka] = useState('')
  const [wajibOverrides, setWajibOverrides] = useState(() => muatWajib(uid))
  const { aset: investasiList } = useInvestasiList(uid)

  const hasil = useMemo(
    () => hitungAnalisis({
      transaksi, akunList, utangList, kategoriList, wajibOverrides, investasiList,
      // Snapshot kurs per transaksi sama seperti Statistik: nominal
      // dinormalkan ke basis aktif dengan rasio snapshotnya, bukan
      // dicampur apa adanya bila basis transaksi lama berbeda.
      konversiNominal: (t) => {
        const basisAktif = bacaBasisMataUang() || 'IDR'
        const basisTx = t.kursSnapshot?.basis || basisAktif
        const rasio = ambilRasioKurs(basisTx, basisAktif, t.kursSnapshot)
        return Number.isFinite(rasio) ? (Number(t.jumlah) || 0) * rasio : Number(t.jumlah) || 0
      },
    }),
    [transaksi, akunList, utangList, kategoriList, wajibOverrides, investasiList],
  )
  const { cakupan, posisi, arus, ketahanan, beban, kendali } = hasil
  const toggle = (id) => setBuka((kini) => (kini === id ? '' : id))
  const labelBulan = (mk) => `${tr(`bulan_singkat_${mk.slice(5, 7)}`)} ${mk.slice(0, 4)}`
  const maksTren = Math.max(1, ...posisi.tren.map((t) => Math.abs(t.nilai)))

  const ubahWajib = (kategori, wajib) => {
    const baru = { ...wajibOverrides, [kategori.id]: wajib }
    setWajibOverrides(baru)
    simpanWajib(uid, baru)
  }

  return (
    <section aria-label={tr('analisis_keuangan')} data-analisis-keuangan="1" className="space-y-3">
      <div className="px-1">
        <p className="text-[13px] leading-relaxed font-semibold text-slate-700">{tr('analisis_edukasi_label')}</p>
        <p className="mt-1 text-[11px] italic font-medium text-slate-500">
          {cakupan.dari
            ? tr('analisis_cakupan', {
                dari: tanggalPendek(cakupan.dari),
                sampai: tanggalPendek(cakupan.sampai),
                n: cakupan.jumlahTransaksi,
              })
            : tr('analisis_cakupan_kosong')}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Kartu
          id="posisi" ikon="account_balance" judul={tr('posisi_judul')}
          angkaUtama={rpTanda(posisi.kekayaanBersih)} kelasAngka={kelasTanda(posisi.kekayaanBersih)} subjudul={tr('kekayaan_bersih')}
          buka={buka === 'posisi'} onToggle={() => toggle('posisi')} tr={tr}
          detail={(
            <>
              <p className="mb-2 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('posisi_rumus')}</p>
              <dl className="space-y-1.5 text-xs font-medium text-slate-600">
                <BarisKomponen label={tr('komponen_total_saldo')} nilai={rpTanda(posisi.saldo)} kelasNilai={kelasTanda(posisi.saldo)} />
                <BarisKomponen label={`+ ${tr('komponen_piutang')}`} nilai={formatRupiah(posisi.piutang)} kelasNilai="text-incomeText" />
                <BarisKomponen label={`+ ${tr('komponen_investasi')}`} nilai={formatRupiah(posisi.investasi || 0)} kelasNilai="text-incomeText" />
                <BarisKomponen label={`− ${tr('komponen_utang')}`} nilai={formatRupiah(posisi.utang)} kelasNilai="text-expenseText" />
                {posisi.piutangLewatTempo > 0 && (
                  <BarisKomponen
                    label={tr('piutang_lewat_tempo_label', { n: posisi.piutangLewatJumlah })}
                    nilai={formatRupiah(posisi.piutangLewatTempo)} kelasNilai="text-expenseText"
                  />
                )}
                {posisi.piutangLewat90 > 0 && (
                  <BarisKomponen label={tr('piutang_lewat_90_label')} nilai={formatRupiah(posisi.piutangLewat90)} kelasNilai="text-expenseText" />
                )}
              </dl>
              {posisi.piutangLewatTempo > 0 && (
                <p className="mt-1.5 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('piutang_lewat_catatan')}</p>
              )}
              <h5 className="mt-3 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                {tr('posisi_tren_judul')}
              </h5>
              <ul className="space-y-1">
                {posisi.tren.map((t) => (
                  <li key={t.bulan} className="flex items-center gap-2 text-[11px] font-medium text-slate-600">
                    <span className="w-16 shrink-0">{labelBulan(t.bulan)}</span>
                    <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                      <span
                        className={`progress-bar-fill block h-full rounded-full ${t.nilai < 0 ? 'bg-danger' : 'bg-primary'}`}
                        style={{ width: `${Math.round((Math.abs(t.nilai) / maksTren) * 100)}%` }}
                      />
                    </span>
                    <span className={`shrink-0 font-mono font-bold tabular-nums ${kelasTanda(t.nilai)}`}>{rpTanda(t.nilai)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('posisi_tren_catatan')}</p>
            </>
          )}
        />

        <Kartu
          id="arus" ikon="swap_horiz" judul={tr('arus_judul')}
          angkaUtama={arus.tren[3].rate === null ? tr('data_belum_cukup') : `${persen(arus.tren[3].rate)} · ${rpTanda(arus.tren[3].pemasukan - arus.tren[3].konsumsi - arus.tren[3].biaya)}`}
          kelasAngka={kelasTanda(arus.tren[3].rate)}
          subjudul={arus.tren[3].rate === null ? tr('data_belum_cukup_detail') : tr('savings_rate_label')}
          buka={buka === 'arus'} onToggle={() => toggle('arus')} tr={tr}
          detail={(
            <>
              <p className="mb-2 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('arus_rumus')}</p>
              <dl className="space-y-1.5 text-xs font-medium text-slate-600">
                {[3, 6, 12].map((n) => (
                  <BarisKomponen
                    key={n}
                    label={`${tr('arus_tren_bulan', { n })} · ${tr('arus_tren_detail', {
                      bulan: arus.tren[n].bulanAda,
                      pemasukan: formatRupiah(arus.tren[n].pemasukan),
                      konsumsi: formatRupiah(arus.tren[n].konsumsi),
                    })}`}
                    nilai={persen(arus.tren[n].rate)} kelasNilai={kelasTanda(arus.tren[n].rate)}
                  />
                ))}
                <BarisKomponen label={tr('biaya_keuangan_label')} nilai={formatRupiah(arus.tren[3].biaya)} kelasNilai="text-expenseText" />
                <BarisKomponen
                  label={tr('neraca_label')}
                  nilai={`${formatRupiah(arus.tren[3].neracaMasuk)} / ${formatRupiah(arus.tren[3].neracaKeluar)}`}
                />
                <BarisKomponen
                  label={`${tr('arus_bulan_berjalan_label')} · ${tr('arus_tren_detail', {
                    bulan: 1,
                    pemasukan: formatRupiah(arus.bulanBerjalan.pemasukan),
                    konsumsi: formatRupiah(arus.bulanBerjalan.konsumsi),
                  })}`}
                  nilai={persen(arus.bulanBerjalan.rate)} kelasNilai={kelasTanda(arus.bulanBerjalan.rate)}
                />
                {arus.biayaBayarLebih3Bulan > 0 && (
                  <BarisKomponen label={tr('biaya_bayar_lebih_label')} nilai={formatRupiah(arus.biayaBayarLebih3Bulan)} kelasNilai="text-expenseText" />
                )}
              </dl>
              <p className="mt-2 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('biaya_keuangan_catatan')}</p>
              <p className="mt-2 text-xs font-semibold text-slate-700">
                {arus.baseline === null
                  ? tr('arus_baseline_kosong')
                  : tr('arus_baseline', { nominal: formatRupiah(arus.baseline) })}
              </p>
              {arus.baseline !== null && (
                <p className="mt-0.5 text-[11px] italic leading-relaxed font-medium text-slate-500">
                  {tr('arus_baseline_detail', { n: arus.baselineBulan.length })}
                </p>
              )}
              <p className="mt-2 text-[11px] italic leading-relaxed font-medium text-slate-500">
                {tr('kewajiban_pasti_detail', {
                  bulanIni: formatRupiah(arus.kewajibanBulanIni),
                  bulanDepan: formatRupiah(arus.kewajibanBulanDepan),
                })}
              </p>
            </>
          )}
        />

        <Kartu
          id="ketahanan" ikon="savings" judul={tr('ketahanan_judul')}
          angkaUtama={rentangBulan(tr, ketahanan.bulan)}
          kelasAngka={ketahanan.bulan === null ? 'text-slate-500' : 'text-incomeText'}
          subjudul={ketahanan.bulan === null ? tr('data_belum_cukup_detail') : tr('dana_darurat_label')}
          buka={buka === 'ketahanan'} onToggle={() => toggle('ketahanan')} tr={tr}
          detail={(
            <>
              <p className="mb-2 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('ketahanan_rumus')}</p>
              {ketahanan.wajibBulanan === null ? (
                <p className="text-xs font-semibold text-slate-700">{tr('wajib_belum_cukup')}</p>
              ) : (
                <dl className="space-y-1.5 text-xs font-medium text-slate-600">
                  <BarisKomponen label={tr('tunai_tercatat')} nilai={rpTanda(ketahanan.tunai)} kelasNilai={kelasTanda(ketahanan.tunai)} />
                  <BarisKomponen label={`− ${tr('komponen_kewajiban_bulan_ini')}`} nilai={formatRupiah(ketahanan.kewajibanBulanIni)} kelasNilai="text-expenseText" />
                  <BarisKomponen label={`= ${tr('tunai_bebas_label')}`} nilai={formatRupiah(ketahanan.tunaiBebas)} kelasNilai={kelasTanda(ketahanan.tunaiBebas)} />
                  <BarisKomponen label={tr('wajib_per_bulan')} nilai={formatRupiah(ketahanan.wajibBulanan)} />
                  <BarisKomponen label={`+ ${tr('kewajiban_rutin_label')}`} nilai={formatRupiah(ketahanan.kewajibanRutin)} kelasNilai="text-expenseText" />
                  <BarisKomponen label={`= ${tr('penyebut_ketahanan_label')}`} nilai={formatRupiah(ketahanan.penyebut ?? 0)} />
                  <BarisKomponen
                    label={ketahanan.periodeWajib.map(labelBulan).join(', ')}
                    nilai={tr('dana_darurat_bulan', { n: desimal(ketahanan.bulan) })}
                  />
                </dl>
              )}
              <p className="mt-2 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('rentang_ojk_darurat')}</p>
              <h5 className="mt-3 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                {tr('kategori_wajib_judul')}
              </h5>
              <ul className="space-y-1">
                {ketahanan.kategoriWajib.map((k) => (
                  <li key={k.id}>
                    <button
                      type="button"
                      aria-pressed={k.wajib}
                      onClick={() => ubahWajib(k, !k.wajib)}
                      className="clay-chip clay-key-neutral flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-left text-xs font-bold text-slate-700"
                    >
                      <span className="material-symbols-outlined icon-sm shrink-0" aria-hidden="true">
                        {k.wajib ? 'check_circle' : 'add_circle'}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{k.nama}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('kategori_wajib_catatan')}</p>
            </>
          )}
        />

        <Kartu
          id="beban" ikon="payments" judul={tr('beban_judul')}
          angkaUtama={formatRupiah(beban.bebanBulanDepan)}
          kelasAngka={beban.bebanBulanDepan > 0 ? 'text-expenseText' : 'text-slate-900'}
          subjudul={beban.penghasilanRata > 0
            ? `${tr('rasio_cicilan_label')} ${tr('tagihan_persen_pemasukan', { persen: persen(beban.bebanBulanDepan / beban.penghasilanRata) })}`
            : `${tr('rasio_cicilan_label')} ${tr('tagihan_persen_belum')}`}
          buka={buka === 'beban'} onToggle={() => toggle('beban')} tr={tr}
          detail={(
            <>
              <p className="mb-2 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('beban_rumus')}</p>
              <dl className="space-y-1.5 text-xs font-medium text-slate-600">
                <BarisKomponen label={tr('cicilan_bulan_ini_label')} nilai={formatRupiah(beban.cicilanBulanIni)} kelasNilai="text-expenseText" />
                <BarisKomponen label={tr('utang_jatuh_tempo_bulan_ini_label')} nilai={formatRupiah(beban.utangBulanIni)} kelasNilai="text-expenseText" />
                <BarisKomponen label={tr('beban_bulan_ini_label')} nilai={formatRupiah(beban.bebanBulanIni)} kelasNilai="text-expenseText" />
                {beban.rasio !== null && (
                  <>
                    <BarisKomponen label={tr('penghasilan_tercatat_rata')} nilai={formatRupiah(beban.penghasilanRata)} kelasNilai="text-incomeText" />
                    <BarisKomponen label={beban.periodePenghasilan.map(labelBulan).join(', ')} nilai={persen(beban.rasio)} />
                  </>
                )}
                <BarisKomponen label={tr('cicilan_bulan_depan_label')} nilai={formatRupiah(beban.cicilanBulanDepan)} kelasNilai="text-expenseText" />
                <BarisKomponen label={tr('utang_jatuh_tempo_bulan_depan_label')} nilai={formatRupiah(beban.utangBulanDepan)} kelasNilai="text-expenseText" />
                <BarisKomponen label={tr('beban_bulan_depan_label')} nilai={formatRupiah(beban.bebanBulanDepan)} kelasNilai="text-expenseText" />
              </dl>
              {beban.rasio === null && (
                <p className="mt-2 text-xs font-semibold text-slate-700">{tr('rasio_belum_cukup')}</p>
              )}
              <p className="mt-2 text-[11px] italic leading-relaxed font-medium text-slate-500">{tr('batas_atas_ojk')}</p>
              <p className="mt-1.5 text-[11px] italic leading-relaxed font-medium text-slate-500">
                {beban.konsumtifTerdeteksi.length
                  ? tr('konsumtif_terdeteksi', {
                      daftar: beban.konsumtifTerdeteksi.join(', '),
                      nominal: formatRupiah(beban.cicilanKonsumtif),
                    })
                  : tr('konsumtif_tidak_terdeteksi')}
              </p>
              {beban.belumTerjadwalJumlah > 0 && (
                <p className="mt-1.5 text-[11px] italic leading-relaxed font-medium text-slate-500">
                  {tr('utang_belum_terjadwal_detail', {
                    n: beban.belumTerjadwalJumlah,
                    nominal: formatRupiah(beban.belumTerjadwalSisa),
                  })}
                </p>
              )}
              <h5 className="mt-3 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                {tr('kendali_judul')}
              </h5>
              <ul className="space-y-1.5 text-xs font-medium text-slate-600">
                <li>
                  {kendali.totalBayar > 0
                    ? tr('tepat_waktu_label', { tepat: kendali.tepat, total: kendali.totalBayar })
                    : tr('tepat_waktu_kosong')}
                  {kendali.totalBayar > 0 && (
                    <span className="block text-[11px] text-slate-500">{tr('tepat_waktu_definisi')}</span>
                  )}
                </li>
                <li>
                  {kendali.hariTanpaUtangBaru === null
                    ? tr('hari_tanpa_utang_baru_kosong')
                    : tr('hari_tanpa_utang_baru', {
                        n: kendali.hariTanpaUtangBaru,
                        tanggal: tanggalPendek(kendali.utangBaruTerakhir),
                      })}
                </li>
                {kendali.lewatTempo > 0 && <li>{tr('lewat_tempo_label', { n: kendali.lewatTempo })}</li>}
              </ul>
            </>
          )}
        />
      </div>
    </section>
  )
}
