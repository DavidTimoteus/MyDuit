import { useEffect, useMemo, useRef, useState } from 'react'
import { simpanTransaksi } from '../../lib/db.js'
import { formatRupiah, tanggalTampil } from '../../lib/format.js'
import { useBahasa } from '../../lib/i18n.js'
import { IS_DEMO_UID, MOCK_TRANSAKSI } from '../../lib/mockData.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { barisKeTransaksi } from '../../lib/supabaseDb.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'
import { useAkunKategori } from '../../lib/useAkunKategori.js'
import { exportData } from './backup.js'
import {
  BATAS_BARIS_CSV, BATAS_UKURAN_CSV, normalisasiKeterangan, parseMutasiCsv,
  rencanaImpor, tandaiDuplikat, tebakKategoriId,
} from './imporCsv.js'

const KUNCI_ATURAN = 'myduit:aturan-kategori-csv'

function bacaAturan() {
  try {
    const v = JSON.parse(localStorage.getItem(KUNCI_ATURAN) || '[]')
    return Array.isArray(v) ? v.filter((a) => a?.kata && a?.kategoriId) : []
  } catch { return [] }
}

// Transaksi yang sudah ada untuk deteksi duplikat, dari sumber lokal yang
// sama dengan layar lain (IndexedDB Supabase / mock demo / ekspor Firestore
// cache-dulu). Tidak ada unggahan berkas: CSV hanya dibaca di perangkat.
async function ambilTransaksiAda(uid) {
  if (IS_DEMO_UID(uid)) return MOCK_TRANSAKSI
  if (konfigurasiSupabase().aktif) {
    return (await daftarBarisLokal('transaksi', uid)).map(barisKeTransaksi)
  }
  return (await exportData(uid)).data.transaksi || []
}

// Panel impor mutasi CSV di dalam BackupModal: pilih berkas -> tinjau
// pemetaan kolom -> pratinjau (duplikat/gagal ditandai, default tidak
// ikut) -> impor lewat simpanTransaksi, jalur transaksi/outbox/sync yang
// sama seperti catat manual. Tanpa jalur simpan baru, tanpa migrasi.
export default function ImporCsvPanel({ uid, disabled }) {
  const { t } = useBahasa()
  const { akunList, kategoriList } = useAkunKategori(uid)
  const fileRef = useRef(null)
  const [teks, setTeks] = useState('')
  const [pemisah, setPemisah] = useState('')
  const [pemetaan, setPemetaan] = useState(null)
  const [akunId, setAkunId] = useState('')
  const [transaksiAda, setTransaksiAda] = useState([])
  const [pilihan, setPilihan] = useState({})
  const [kategoriBaris, setKategoriBaris] = useState({})
  const [lewatiPindah, setLewatiPindah] = useState({})
  const [aturan, setAturan] = useState(bacaAturan)
  const [msg, setMsg] = useState(null)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(null)

  const akun = akunList.find((a) => a.id === akunId) || akunList[0] || null
  const akunIdEfektif = akun?.id || ''

  const parse = useMemo(
    () => (teks ? parseMutasiCsv(teks, { pemisah: pemisah || undefined, pemetaan: pemetaan || undefined }) : null),
    [teks, pemisah, pemetaan],
  )
  const baris = useMemo(
    () => (parse && akunIdEfektif ? tandaiDuplikat(parse.hasil, transaksiAda, akunIdEfektif) : []),
    [parse, transaksiAda, akunIdEfektif],
  )

  // Pratinjau baru (berkas/pemisah/pemetaan/rekening berubah): pilihan
  // kembali ke default aman — duplikat tidak ikut, kategori dari aturan
  // lokal atau kosong.
  const kunciPratinjau = `${teks.length}|${pemisah}|${JSON.stringify(pemetaan)}|${akunIdEfektif}|${transaksiAda.length}`
  const kunciTerakhir = useRef('')
  useEffect(() => {
    if (!parse || kunciTerakhir.current === kunciPratinjau) return
    kunciTerakhir.current = kunciPratinjau
    const p = {}
    const k = {}
    for (const b of baris) {
      p[b.no] = !b.duplikat
      k[b.no] = tebakKategoriId(b.keterangan, b.jenis, aturan, kategoriList)
    }
    setPilihan(p)
    setKategoriBaris(k)
    setLewatiPindah({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kunciPratinjau, parse])

  const terpilih = baris.filter((b) => pilihan[b.no] && !lewatiPindah[b.no])
  const rencana = rencanaImpor(terpilih, akun?.saldo)
  const terlaluBanyak = (parse?.hasil.length || 0) > BATAS_BARIS_CSV

  async function pilihFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setMsg(null)
    if (file.size > BATAS_UKURAN_CSV) {
      setMsg({ type: 'err', text: t('impor_csv_terlalu_besar', { mb: BATAS_UKURAN_CSV / 1024 / 1024 }) })
      return
    }
    if (!/\.csv$/i.test(file.name) && !/csv|text/.test(file.type)) {
      setMsg({ type: 'err', text: t('impor_csv_bukan_csv') })
      return
    }
    try {
      const isi = await file.text()
      setPemisah('')
      setPemetaan(null)
      kunciTerakhir.current = ''
      setTeks(isi)
      setTransaksiAda(await ambilTransaksiAda(uid))
    } catch (err) {
      setMsg({ type: 'err', text: err?.message ?? t('impor_csv_tidak_terbaca') })
    }
  }

  function ubahPemetaan(kunci, nilai) {
    const dasar = pemetaan || parse.pemetaan
    setPemetaan({ ...dasar, [kunci]: kunci === 'mode' ? nilai : Number(nilai) })
  }

  function ubahKategori(b, kategoriId) {
    setKategoriBaris((k) => {
      const baru = { ...k, [b.no]: kategoriId }
      // Baris berketerangan sama ikut, supaya tinjauan tidak diulang.
      const ket = normalisasiKeterangan(b.keterangan)
      for (const lain of baris) {
        if (lain.jenis === b.jenis && normalisasiKeterangan(lain.keterangan) === ket) baru[lain.no] = kategoriId
      }
      return baru
    })
    // Aturan kata kunci tersimpan lokal di perangkat (tanpa migrasi).
    const kata = normalisasiKeterangan(b.keterangan).slice(0, 40)
    if (kata && kategoriId) {
      const baru = [{ kata, kategoriId }, ...aturan.filter((a) => a.kata !== kata)].slice(0, 100)
      setAturan(baru)
      try { localStorage.setItem(KUNCI_ATURAN, JSON.stringify(baru)) } catch { /* abaikan */ }
    }
  }

  async function impor() {
    if (!akun || !terpilih.length || !rencana.aman || terlaluBanyak || loading) return
    setLoading(true)
    setMsg(null)
    let done = 0
    try {
      // Pemasukan dulu (rencanaImpor): saldo tidak minus di tengah impor,
      // guard saldo lokal+server tetap berlaku apa adanya per transaksi.
      for (const b of rencana.urutan) {
        try {
          const idBaru = await simpanTransaksi(uid, {
            jumlah: b.jumlah,
            jenis: b.jenis,
            akunId: akun.id,
            kategoriId: kategoriBaris[b.no] || '',
            tanggal: b.tanggal,
            jam: b.jam || '00:00',
            catatan: b.keterangan,
          })
          // Pola yang sama dengan catat cepat/form: riwayat + saldo UI
          // langsung segar tanpa menunggu pull berikutnya.
          window.dispatchEvent(new CustomEvent('myduit:transaksi-added', {
            detail: {
              item: {
                id: idBaru, jumlah: b.jumlah, jenis: b.jenis, akunId: akun.id,
                akunNama: akun.nama, kategoriId: kategoriBaris[b.no] || '',
                tanggal: b.tanggal, jam: b.jam || '00:00', catatan: b.keterangan,
                deleted: false, createdAt: new Date().toISOString(),
              },
            },
          }))
        } catch (err) {
          setMsg({
            type: 'err',
            text: t('impor_csv_gagal_tengah', { no: b.no, error: err?.message ?? err, n: done }),
          })
          setTransaksiAda(await ambilTransaksiAda(uid).catch(() => transaksiAda))
          return
        }
        done++
        setProgress({ done, total: rencana.urutan.length })
      }
      setMsg({
        type: 'ok',
        text: t('impor_csv_selesai', {
          n: done,
          nama: akun.nama,
          net: `${rencana.net < 0 ? '−' : '+'}${formatRupiah(Math.abs(rencana.net))}`,
        }),
      })
      setTeks('')
      setPemetaan(null)
      kunciTerakhir.current = ''
    } finally {
      setLoading(false)
      setProgress(null)
    }
  }

  const kolomOptions = (parse?.kolom || []).map((nama, i) => ({ value: i, label: nama }))
  const selectKolom = (label, kunci, nilai) => (
    <label className="min-w-0 text-[11px] font-bold text-slate-600">
      {label}
      <select
        value={nilai}
        onChange={(e) => ubahPemetaan(kunci, e.target.value)}
        className="clay-input mt-1 w-full border-none px-2.5 py-2 text-xs rounded-[12px] touch-manipulation"
      >
        {kolomOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )

  return (
    <section aria-label={t('impor_csv_judul')} className="mt-4 border-t border-slate-200/80 pt-3.5">
      <h4 className="text-sm font-extrabold text-slate-800">{t('impor_csv_judul')}</h4>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">{t('impor_csv_desc')}</p>
      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
        {t('impor_csv_batas', { mb: BATAS_UKURAN_CSV / 1024 / 1024, baris: BATAS_BARIS_CSV })}
      </p>

      <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={pilihFile} className="hidden" />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={disabled || loading || !akunList.length}
        className="clay-btn clay-btn-secondary btn-md mt-2 w-full text-slate-700 disabled:opacity-60"
      >
        <span className="material-symbols-outlined icon-md">upload_file</span>
        {t('impor_csv_pilih')}
      </button>
      {!akunList.length && (
        <p className="mt-2 text-xs font-semibold text-amber-700">{t('impor_csv_tanpa_rekening')}</p>
      )}

      {parse && (
        <div className="mt-3 rounded-xl bg-slate-50 p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="min-w-0 text-[11px] font-bold text-slate-600">
              {t('impor_csv_rekening')}
              <select
                value={akunIdEfektif}
                onChange={(e) => setAkunId(e.target.value)}
                className="clay-input mt-1 w-full border-none px-2.5 py-2 text-xs rounded-[12px] touch-manipulation"
              >
                {akunList.map((a) => (
                  <option key={a.id} value={a.id}>{a.nama} · {formatRupiah(Number(a.saldo) || 0)}</option>
                ))}
              </select>
            </label>
            <label className="min-w-0 text-[11px] font-bold text-slate-600">
              {t('impor_csv_pemisah')}
              <select
                value={pemisah || parse.pemisah}
                onChange={(e) => { setPemisah(e.target.value); setPemetaan(null) }}
                className="clay-input mt-1 w-full border-none px-2.5 py-2 text-xs rounded-[12px] touch-manipulation"
              >
                <option value=";">{t('impor_csv_pemisah_titik_koma')}</option>
                <option value=",">{t('impor_csv_pemisah_koma')}</option>
                <option value={'\t'}>{t('impor_csv_pemisah_tab')}</option>
              </select>
            </label>
            {selectKolom(t('impor_csv_kolom_tanggal'), 'tanggal', (pemetaan || parse.pemetaan).tanggal)}
            {selectKolom(t('impor_csv_kolom_keterangan'), 'keterangan', (pemetaan || parse.pemetaan).keterangan)}
            <label className="col-span-2 min-w-0 text-[11px] font-bold text-slate-600">
              {t('impor_csv_mode')}
              <select
                value={(pemetaan || parse.pemetaan).mode}
                onChange={(e) => ubahPemetaan('mode', e.target.value)}
                className="clay-input mt-1 w-full border-none px-2.5 py-2 text-xs rounded-[12px] touch-manipulation"
              >
                <option value="debitkredit">{t('impor_csv_mode_debitkredit')}</option>
                <option value="bertanda">{t('impor_csv_mode_bertanda')}</option>
              </select>
            </label>
            {(pemetaan || parse.pemetaan).mode === 'debitkredit' ? (
              <>
                {selectKolom(t('impor_csv_kolom_debit'), 'debit', (pemetaan || parse.pemetaan).debit)}
                {selectKolom(t('impor_csv_kolom_kredit'), 'kredit', (pemetaan || parse.pemetaan).kredit)}
              </>
            ) : (
              selectKolom(t('impor_csv_kolom_nominal'), 'nominal', (pemetaan || parse.pemetaan).nominal)
            )}
          </div>

          <p className="mt-3 text-[11px] font-semibold text-slate-600" role="status">
            {t('impor_csv_ringkasan', {
              siap: baris.filter((b) => !b.duplikat).length,
              duplikat: baris.filter((b) => b.duplikat).length,
              gagal: parse.gagal.length,
              awal: parse.dilewatiAwal,
            })}
          </p>
          {terlaluBanyak && (
            <p className="mt-1 text-xs font-semibold text-expense">
              {t('impor_csv_terlalu_banyak', { n: parse.hasil.length, baris: BATAS_BARIS_CSV })}
            </p>
          )}
          {!parse.hasil.length && (
            <p className="mt-1 text-xs font-semibold text-amber-700">{t('impor_csv_tidak_terbaca')}</p>
          )}
          {akun && terpilih.length > 0 && (
            <>
              <p className="mt-1 text-xs font-bold text-slate-700">
                {t('impor_csv_saldo', {
                  nama: akun.nama,
                  sebelum: formatRupiah(Number(akun.saldo) || 0),
                  sesudah: formatRupiah(rencana.saldoAkhir),
                  net: `${rencana.net < 0 ? '−' : '+'}${formatRupiah(Math.abs(rencana.net))}`,
                })}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{t('impor_csv_peringatan_saldo')}</p>
              {!rencana.aman && (
                <p className="mt-1 text-xs font-semibold text-expense">{t('impor_csv_saldo_minus')}</p>
              )}
            </>
          )}

          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => setPilihan(Object.fromEntries(baris.map((b) => [b.no, !b.duplikat])))}
              className="clay-btn clay-btn-secondary btn-sm flex-1 text-[11px] font-bold text-slate-600"
            >
              {t('impor_csv_pilih_semua')}
            </button>
            <button
              type="button"
              onClick={() => setPilihan({})}
              className="clay-btn clay-btn-secondary btn-sm flex-1 text-[11px] font-bold text-slate-600"
            >
              {t('impor_csv_batal_semua')}
            </button>
          </div>

          <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-0.5" aria-label={t('impor_csv_judul')}>
            {baris.map((b) => (
              <li key={b.no} className={`rounded-xl bg-white p-2.5 ${b.duplikat ? 'opacity-70' : ''}`}>
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(pilihan[b.no]) && !lewatiPindah[b.no]}
                    disabled={Boolean(lewatiPindah[b.no])}
                    onChange={(e) => setPilihan((p) => ({ ...p, [b.no]: e.target.checked }))}
                    className="mt-0.5"
                    aria-label={`${b.keterangan || tanggalTampil(b.tanggal)} ${formatRupiah(b.jumlah)}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold text-slate-700">{b.keterangan || '—'}</span>
                    <span className="block text-[11px] text-slate-500">
                      {tanggalTampil(b.tanggal)}{b.jam && b.jam !== '00:00' ? ` ${b.jam}` : ''}
                      {b.duplikat && (
                        <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                          {t(b.duplikat === 'ada' ? 'impor_csv_duplikat_ada' : 'impor_csv_duplikat_file')}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className={`shrink-0 text-xs font-extrabold ${b.jenis === 'pemasukan' ? 'text-income' : 'text-expense'}`}>
                    {b.jenis === 'pemasukan' ? '+' : '−'}{formatRupiah(b.jumlah)}
                  </span>
                </label>
                <div className="mt-1.5 flex items-center gap-2 pl-6">
                  <select
                    value={kategoriBaris[b.no] || ''}
                    onChange={(e) => ubahKategori(b, e.target.value)}
                    aria-label={t('kategori')}
                    className="clay-input min-w-0 flex-1 border-none px-2 py-1.5 text-[11px] rounded-[10px] touch-manipulation"
                  >
                    <option value="">{t('impor_csv_kategori_kosong')}</option>
                    {kategoriList.filter((k) => k.jenis === b.jenis && !k.deleted).map((k) => (
                      <option key={k.id} value={k.id}>{k.nama}</option>
                    ))}
                  </select>
                  <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[10px] font-semibold text-slate-500">
                    <input
                      type="checkbox"
                      checked={Boolean(lewatiPindah[b.no])}
                      onChange={(e) => setLewatiPindah((s) => ({ ...s, [b.no]: e.target.checked }))}
                    />
                    {t('impor_csv_lewati_pindah')}
                  </label>
                </div>
              </li>
            ))}
          </ul>

          {parse.gagal.length > 0 && (
            <ul className="mt-2 space-y-1">
              {parse.gagal.slice(0, 10).map((g) => (
                <li key={g.no} className="truncate text-[10px] font-semibold text-slate-500">
                  {t('impor_csv_gagal_baris', {
                    no: g.no,
                    alasan: t(`impor_csv_alasan_${g.alasan}`),
                    mentah: g.mentah,
                  })}
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={impor}
            disabled={disabled || loading || !terpilih.length || !rencana.aman || terlaluBanyak}
            className="clay-btn clay-key-primary solid-primary btn-md mt-3 w-full text-white disabled:opacity-60"
          >
            <span className="material-symbols-outlined icon-md">check_circle</span>
            {loading && progress
              ? t('impor_csv_mengimpor', progress)
              : t('impor_csv_tombol', { n: terpilih.length })}
          </button>
        </div>
      )}

      {msg && (
        <p
          role="status"
          className={`mt-3 rounded-xl px-3 py-2 text-xs font-semibold ${
            msg.type === 'ok' ? 'bg-emerald-50 text-income' : 'bg-red-50 text-expense'
          }`}
        >
          {msg.text}
        </p>
      )}
    </section>
  )
}
