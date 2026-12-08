import { useEffect, useState } from 'react'
import { exportData } from './backup.js'
import { hapusTransaksi } from '../../lib/db.js'
import { formatRupiah } from '../../lib/format.js'

const KUNCI_ABAIKAN = 'myduit:periksa-abaikan'

function tandaGrup(t) {
  return [t.tanggal, t.jumlah, (t.catatan || '').toLowerCase(), t.akunId || '', t.jenis].join('|')
}

export default function PeriksaData({ uid }) {
  const [grup, setGrup] = useState(null)
  const [tanpaKategori, setTanpaKategori] = useState(0)
  const [abaikan, setAbaikan] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(KUNCI_ABAIKAN) || '[]')) } catch { return new Set() }
  })
  const [sibuk, setSibuk] = useState(false)

  async function muat() {
    const json = await exportData(uid)
    const tx = (json.data.transaksi || []).filter((t) => !t.deleted)
    const perTanda = new Map()
    for (const t of tx) {
      const k = tandaGrup(t)
      perTanda.set(k, [...(perTanda.get(k) || []), t])
    }
    setGrup([...perTanda.entries()].filter(([, v]) => v.length > 1))
    setTanpaKategori(tx.filter((t) => !t.kategoriId).length)
  }

  useEffect(() => { muat().catch(() => setGrup([])) }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps

  async function hapusSatu(daftar) {
    setSibuk(true)
    try {
      await hapusTransaksi(uid, daftar[daftar.length - 1])
      await muat()
    } finally { setSibuk(false) }
  }

  function abaikanGrup(tanda) {
    const baru = new Set(abaikan)
    baru.add(tanda)
    setAbaikan(baru)
    try { localStorage.setItem(KUNCI_ABAIKAN, JSON.stringify([...baru])) } catch { /* abaikan */ }
  }

  if (!grup) return null
  const tampil = grup.filter(([tanda]) => !abaikan.has(tanda))
  if (tampil.length === 0 && tanpaKategori === 0) return null

  return (
    <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <h4 className="text-xs font-extrabold text-amber-800">Periksa Data</h4>
      {tanpaKategori > 0 && (
        <p className="mt-1 text-[11px] leading-relaxed text-amber-800/90">
          {tanpaKategori} transaksi belum punya kategori.
        </p>
      )}
      {tampil.map(([tanda, daftar]) => (
        <div key={tanda} className="mt-3 rounded-xl bg-white px-3 py-2.5">
          <p className="text-xs font-bold text-slate-800">
            {daftar[0].catatan || '(tanpa catatan)'} · {formatRupiah(daftar[0].jumlah)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {daftar[0].tanggal} · muncul {daftar.length}× dengan isi sama persis
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" disabled={sibuk} onClick={() => hapusSatu(daftar)}
              className="clay-btn clay-key-danger solid-danger btn-md text-xs font-extrabold text-white disabled:opacity-50">
              Hapus Satu
            </button>
            <button type="button" disabled={sibuk} onClick={() => abaikanGrup(tanda)}
              className="clay-btn clay-btn-secondary btn-md text-xs font-bold text-slate-600 disabled:opacity-50">
              Ini Sah, Abaikan
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
