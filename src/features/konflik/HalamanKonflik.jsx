import { useCallback, useEffect, useState } from 'react'
import { daftarKonflik } from '../../lib/outbox.js'
import { ringkasKonflik } from '../../lib/konflikInfo.js'
import { buatAdaptorSupabase, konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { bacaSesi } from '../../lib/supabaseAuth.js'
import { buangKonflikPulihkanServer, pakaiVersiSayaKonflik } from '../../lib/supabaseSync.js'
import { useBahasa } from '../../lib/i18n.js'

function waktuTampil(ms, bahasa) {
  if (!ms) return ''
  return new Date(ms).toLocaleString(bahasa === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

// Halaman khusus penanganan konflik sinkronisasi: penjelasan ringkas per
// konflik + pilihan user (versi saya / versi server / nanti). Tidak ada
// penghapusan otomatis; konflik persisten sampai user memutuskan.
export default function HalamanKonflik({ uid, onKembali }) {
  const { bahasa, t: tr } = useBahasa()
  const [konflik, setKonflik] = useState(null)
  const [sibukId, setSibukId] = useState(null)
  const [galat, setGalat] = useState('')

  const muat = useCallback(async () => {
    setKonflik(await daftarKonflik(uid).catch(() => []))
  }, [uid])
  useEffect(() => { muat() }, [muat])

  async function putuskan(op, pilihan) {
    setSibukId(op.opId)
    setGalat('')
    try {
      const cfg = konfigurasiSupabase()
      const sesi = bacaSesi()
      if (!cfg.aktif || !sesi?.access_token) throw new Error(tr('konflik_sesi_tidak_aktif'))
      const adaptor = buatAdaptorSupabase({ url: cfg.url, anonKey: cfg.anonKey, token: sesi.access_token })
      if (pilihan === 'saya') await pakaiVersiSayaKonflik(adaptor, uid, op.opId)
      else await buangKonflikPulihkanServer(adaptor, uid, op.opId)
      await muat()
    } catch (e) {
      setGalat(e?.message || tr('konflik_gagal_menyelesaikan'))
      await muat()
    } finally { setSibukId(null) }
  }

  return (
    <section className="mx-auto w-full max-w-3xl px-4 py-4 md:px-6" aria-label={tr('konflik_judul')}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={onKembali} aria-label={tr('konflik_kembali')}
          className="clay-chip clay-key-neutral flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600">
          <span className="material-symbols-outlined icon-md">chevron_left</span>
        </button>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <span className="material-symbols-outlined icon-md">sync_problem</span>
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-extrabold text-slate-800">{tr('konflik_judul')}</h2>
          <p className="text-xs leading-relaxed text-slate-500">{tr('konflik_intro')}</p>
        </div>
      </div>

      {galat && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{galat}</p>}
      {konflik === null && <p className="mt-6 text-sm font-semibold text-slate-500">…</p>}
      {konflik?.length === 0 && (
        <div className="clay-card-soft mt-6 flex flex-col items-center px-6 py-10 text-center">
          <span className="material-symbols-outlined mb-2 text-4xl text-primary">check_circle</span>
          <p className="text-sm font-bold text-slate-700">{tr('konflik_kosong')}</p>
        </div>
      )}

      <div className="mt-4 space-y-3">
        {(konflik || []).map((op) => {
          const info = ringkasKonflik(op)
          const sibuk = sibukId === op.opId
          return (
            <article key={op.opId} className="neu-card rounded-2xl bg-[var(--color-neu-bg)] p-4">
              <h3 className="text-sm font-extrabold text-slate-800">{info.judul}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{info.penjelasan}</p>
              <div className="neu-inset mt-3 rounded-xl p-3">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">{tr('konflik_versi_saya')}</p>
                {info.rincian.length > 0 ? (
                  <dl className="mt-1.5 space-y-1">
                    {info.rincian.map((r) => (
                      <div key={r.label} className="flex items-baseline justify-between gap-3 text-xs">
                        <dt className="shrink-0 font-semibold text-slate-500">{r.label}</dt>
                        <dd className="min-w-0 truncate text-right font-bold text-slate-800">{r.nilai}</dd>
                      </div>
                    ))}
                  </dl>
                ) : <p className="mt-1 text-xs font-semibold text-slate-600">{info.judul}</p>}
                <p className="mt-2 text-[11px] font-medium text-slate-500">
                  {info.dibuat ? `${tr('konflik_dibuat')} ${waktuTampil(info.dibuat, bahasa)}` : ''}
                  {info.terdeteksi ? ` · ${tr('konflik_terdeteksi')} ${waktuTampil(info.terdeteksi, bahasa)}` : ''}
                </p>
              </div>
              {info.alasanTidakBisa && (
                <p className="mt-2 text-[11px] font-semibold text-amber-700">{info.alasanTidakBisa}</p>
              )}
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button type="button" disabled={sibuk || !info.bisaPakaiSaya} onClick={() => putuskan(op, 'saya')}
                  className="clay-btn clay-key-blue solid-blue btn-md text-xs font-extrabold text-white disabled:opacity-40">
                  {sibuk ? tr('konflik_menyelesaikan') : tr('pakai_versi_saya')}
                </button>
                <button type="button" disabled={sibuk} onClick={() => putuskan(op, 'server')}
                  className="clay-btn clay-btn-secondary btn-md text-xs font-extrabold text-slate-700 disabled:opacity-40">
                  {tr('pakai_versi_server')}
                </button>
                <button type="button" disabled={sibuk} onClick={onKembali}
                  className="clay-btn clay-btn-secondary btn-md text-xs font-bold text-slate-500 disabled:opacity-40">
                  {tr('konflik_nanti')}
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
