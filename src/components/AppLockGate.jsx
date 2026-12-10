import { useEffect, useRef, useState } from 'react'
import { portalBody } from '../lib/portal.js'
import { useBahasa } from '../lib/i18n.js'
import {
  aktifkanAppLock,
  hapusAppLockPaksa,
  metodeAppLock,
  nonaktifkanAppLock,
  verifikasiPinAppLock,
} from '../lib/appLock.js'

function KeypadGrid({ pin, onDigit, onBackspace, disabled }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
  return (
    <div className="mx-auto w-full max-w-[260px] select-none">
      {/* Dots */}
      <div className="mb-5 flex items-center justify-center gap-3" aria-label={`PIN ${pin.length} / 6`}>
        {Array.from({ length: 6 }).map((_, i) => (
          <span
            key={i}
            className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
              i < pin.length
                ? 'scale-110 bg-[#36AE7C] shadow-[0_2px_6px_rgba(54,174,124,0.45)]'
                : 'neu-inset bg-[#E5E5E5]'
            }`}
          />
        ))}
      </div>

      {/* Pad */}
      <div className="grid grid-cols-3 gap-2.5">
        {keys.map((d) => (
          <button
            key={d}
            type="button"
            disabled={disabled}
            onClick={() => onDigit(d)}
            className="clay-btn clay-key-neutral h-12 rounded-2xl font-mono text-lg font-extrabold text-slate-800 active:scale-95 disabled:opacity-50"
          >
            {d}
          </button>
        ))}
        <div />
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('0')}
          className="clay-btn clay-key-neutral h-12 rounded-2xl font-mono text-lg font-extrabold text-slate-800 active:scale-95 disabled:opacity-50"
        >
          0
        </button>
        <button
          type="button"
          disabled={disabled || pin.length === 0}
          onClick={onBackspace}
          aria-label="Backspace"
          className="clay-btn clay-key-neutral flex h-12 items-center justify-center rounded-2xl text-slate-600 active:scale-95 disabled:opacity-40"
        >
          <span className="material-symbols-outlined icon-lg">backspace</span>
        </button>
      </div>
    </div>
  )
}


// Pola 3x3 smooth (referensi Animorio/pattern-lock-js, implementasi sendiri):
// garis trailing mengikuti jari via ref+rAF (tanpa re-render per gerakan),
// deteksi segmen agar swipe cepat tidak melewatkan titik, radius tangkap
// besar, ring+titik spring, vibrate, merah+shake saat salah, hijau saat sukses.
function PatternGrid({ disabled, onComplete, label, labelSelesai }) {
  const [urutan, setUrutan] = useState([])
  const [fase, setFase] = useState('idle') // idle | gambar | sukses | gagal
  const urutanRef = useRef([])
  const aktif = useRef(false)
  const bergerak = useRef(false)
  const abaikanKlik = useRef(0)
  const ref = useRef(null)
  const garisRef = useRef(null)
  const rectRef = useRef(null)
  const pendingRef = useRef(null)
  const pointerRef = useRef(null)
  const rafRef = useRef(0)
  const pos = (i) => ({ x: 40 + (i % 3) * 80, y: 40 + Math.floor(i / 3) * 80 })
  const warna = fase === 'gagal' ? '#DC2626' : '#1E6B48'

  function gambarGaris() {
    const pts = urutanRef.current.map((i) => `${pos(i).x},${pos(i).y}`)
    if (aktif.current && pointerRef.current && pts.length) pts.push(`${pointerRef.current.x},${pointerRef.current.y}`)
    garisRef.current?.setAttribute('points', pts.join(' '))
  }
  function jadwalGambar() {
    if (rafRef.current) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0
      // Coalesce pointermove: hanya posisi terakhir per frame yang diproses;
      // deteksi segmen tetap menangkap titik yang terlewati di antaranya.
      if (pendingRef.current && aktif.current) {
        const k = pendingRef.current; pendingRef.current = null
        tangkapSegmen(pointerRef.current || k, k); pointerRef.current = k
      }
      gambarGaris()
    })
  }
  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])
  useEffect(() => { gambarGaris() }, [urutan, fase])

  let berubah = false
  function tambah(i) {
    const daftar = urutanRef.current
    if (daftar.includes(i)) return
    const out = [...daftar]
    const last = out[out.length - 1]
    if (last !== undefined) {
      const a = pos(last), b = pos(i)
      const tengah = [0,1,2,3,4,5,6,7,8].find((j) => j !== last && j !== i && !out.includes(j) &&
        pos(j).x === (a.x + b.x) / 2 && pos(j).y === (a.y + b.y) / 2)
      if (tengah !== undefined) out.push(tengah)
    }
    out.push(i)
    urutanRef.current = out
    berubah = true
  }
  function flushUrutan() {
    if (!berubah) return
    berubah = false
    setUrutan(urutanRef.current)
    navigator.vibrate?.(8)
  }
  function koordinat(e) {
    const r = rectRef.current || ref.current?.getBoundingClientRect()
    if (!r) return null
    return { x: ((e.clientX - r.left) / r.width) * 240, y: ((e.clientY - r.top) / r.height) * 240 }
  }
  // Sapu segmen titik-sebelumnya -> sekarang tiap ~8 unit: swipe cepat yang
  // melompat melewati titik tetap menangkapnya (radius tangkap 36).
  function tangkapSegmen(dari, ke) {
    const jarak = Math.hypot(ke.x - dari.x, ke.y - dari.y)
    const langkah = Math.max(1, Math.ceil(jarak / 8))
    for (let s = 0; s <= langkah; s++) {
      const x = dari.x + ((ke.x - dari.x) * s) / langkah
      const y = dari.y + ((ke.y - dari.y) * s) / langkah
      for (let i = 0; i < 9; i++) {
        const c = pos(i)
        if (Math.hypot(x - c.x, y - c.y) < 36) tambah(i)
      }
    }
    flushUrutan()
  }
  async function selesai() {
    const daftar = urutanRef.current
    aktif.current = false
    bergerak.current = false
    pointerRef.current = null
    abaikanKlik.current = Date.now() + 350
    if (daftar.length < 4) { urutanRef.current = []; setUrutan([]); setFase('idle'); return }
    const hasil = await onComplete(daftar.join(''))
    if (hasil === false) {
      setFase('gagal'); navigator.vibrate?.([40, 40, 40])
      setTimeout(() => { urutanRef.current = []; setUrutan([]); setFase('idle') }, 550)
    } else {
      setFase('sukses'); navigator.vibrate?.(20)
      setTimeout(() => { urutanRef.current = []; setUrutan([]); setFase('idle') }, 350)
    }
  }
  return (
    <>
    <div ref={ref} role="group" aria-label={label}
      className={`relative mx-auto h-64 w-64 max-w-full touch-none select-none [contain:layout_paint] ${fase === 'gagal' ? 'pola-shake' : ''}`}
      onPointerDown={(e) => { if (disabled || fase === 'gagal') return; rectRef.current = ref.current?.getBoundingClientRect() || null; aktif.current = true; bergerak.current = false; setFase('gambar'); e.currentTarget.setPointerCapture?.(e.pointerId); const k = koordinat(e); if (k) { pointerRef.current = k; tangkapSegmen(k, k); jadwalGambar() } }}
      onPointerMove={(e) => { if (!aktif.current || disabled) return; const k = koordinat(e); if (!k) return; if (Math.hypot(k.x - (pointerRef.current?.x ?? k.x), k.y - (pointerRef.current?.y ?? k.y)) > 4) bergerak.current = true; pendingRef.current = k; jadwalGambar() }}
      onPointerUp={() => { if (pendingRef.current) { tangkapSegmen(pointerRef.current || pendingRef.current, pendingRef.current); pointerRef.current = pendingRef.current; pendingRef.current = null } if (aktif.current && bergerak.current) void selesai(); else { aktif.current = false; pointerRef.current = null; jadwalGambar() } }}
      onPointerCancel={() => { aktif.current = false; pointerRef.current = null; urutanRef.current = []; setUrutan([]); setFase('idle') }}>
      <svg viewBox="0 0 240 240" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <polyline ref={garisRef} fill="none" stroke={warna} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" points="" />
      </svg>
      {[0,1,2,3,4,5,6,7,8].map((i) => {
        const terpilih = urutan.includes(i)
        return (
        <button key={i} type="button" disabled={disabled} aria-label={`${label} ${i + 1}`} aria-pressed={terpilih}
          onClick={() => { if (!disabled && Date.now() > abaikanKlik.current) { setFase('gambar'); tambah(i); flushUrutan() } }}
          className="pola-titik absolute flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
          style={{ left: `${(pos(i).x / 240) * 100}%`, top: `${(pos(i).y / 240) * 100}%` }}>
          <span className="flex items-center justify-center rounded-full"
            style={{ width: 46, height: 46, background: '#E5E5E5',
              border: `2px solid ${terpilih ? warna : 'rgba(0,0,0,0.08)'}`,
              boxShadow: 'inset 2px 2px 5px rgba(0,0,0,0.10), inset -2px -2px 5px rgba(255,255,255,0.85)' }}>
            <span className="rounded-full" style={{
              width: 14, height: 14,
              background: terpilih ? warna : '#94A3B8',
              transform: terpilih ? 'scale(1.45)' : 'scale(1)',
              transition: 'transform 260ms cubic-bezier(0.34,1.8,0.64,1), background 140ms ease',
            }} />
          </span>
        </button>
        )
      })}
    </div>
    {urutan.length >= 4 && fase !== 'gagal' && (
      <button type="button" disabled={disabled} onClick={() => void selesai()}
        className="clay-btn clay-key-primary solid-primary mx-auto mt-2 block h-10 rounded-2xl px-5 text-sm font-extrabold text-white disabled:opacity-50">
        {labelSelesai}
      </button>
    )}
    </>
  )
}

export function AppLockScreen({ onUnlocked, onForgotSignOut }) {
  const { t } = useBahasa()
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const metode = metodeAppLock() === 'pola' ? 'pola' : 'pin'

  useEffect(() => {
    const onKey = (e) => {
      if (busy || metode === 'pola') return
      if (/^[0-9]$/.test(e.key)) handleDigit(e.key)
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function handleDigit(d) {
    if (busy || pin.length >= 6) return
    const next = pin + d
    setPin(next)
    setError('')
    if (next.length === 6) await cobaBuka(next)
  }

  async function cobaBuka(rahasia) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await verifikasiPinAppLock(rahasia)
      if (res.ok) { onUnlocked?.(); return true }
      else if (res.terkunciSementara) { setError(t('pin_cooldown', { detik: res.sisaDetik })); setPin('') }
      else { setError(t(metode === 'pola' ? 'pola_salah' : 'pin_salah', { sisa: res.sisaPercobaan })); setPin('') }
      return false
    } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-[10050] flex flex-col items-center justify-center bg-surface p-6">
      <div className="clay-card clay-key-primary w-full max-w-sm rounded-[32px] p-7 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl solid-primary text-white shadow-md">
          <span className="material-symbols-outlined icon-2xl">lock</span>
        </div>
        <h2 className="text-xl font-extrabold text-slate-800">{t('pin_judul_buka')}</h2>
        <p className="mt-1 mb-5 text-xs font-medium text-slate-500">{t(metode === 'pola' ? 'pola_desc_buka' : 'pin_desc_buka')}</p>

        {metode === 'pola' ? (
          <PatternGrid disabled={busy} onComplete={cobaBuka} label={t('pola_label')} labelSelesai={t('pola_selesai')} />
        ) : (
          <KeypadGrid pin={pin} disabled={busy} onDigit={handleDigit} onBackspace={() => setPin((p) => p.slice(0, -1))} />
        )}

        {error && (
          <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-danger">
            {error}
          </p>
        )}

        {onForgotSignOut && (
          <button
            type="button"
            onClick={() => {
              hapusAppLockPaksa()
              onForgotSignOut()
            }}
            className="mt-5 text-xs font-bold text-slate-500 underline-offset-4 hover:text-danger hover:underline"
          >
            {t('pin_lupa_keluar')}
          </button>
        )}
      </div>
    </div>
  )
}

export function AppLockSetupModal({ open, mode = 'enable', onClose, onStatusChange }) {
  const { t } = useBahasa()
  const [step, setStep] = useState(mode === 'disable' ? 'verify' : 'create')
  const [firstPin, setFirstPin] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [metodePilih, setMetodePilih] = useState('pin')
  const [tujuan, setTujuan] = useState('disable')
  const metodeAktif = metodeAppLock() === 'pola' ? 'pola' : 'pin'
  const metodeTampil = step === 'verify' ? metodeAktif : metodePilih

  useEffect(() => {
    if (!open) return
    setMetodePilih('pin')
    setTujuan('disable')
    setStep(mode === 'disable' ? 'verify' : 'create')
    setFirstPin('')
    setPin('')
    setError('')
    setBusy(false)
  }, [open, mode])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (busy) return
      if (e.key === 'Escape') onClose()
      else if (metodeTampil === 'pin' && /^[0-9]$/.test(e.key)) handleDigit(e.key)
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!open) return null

  async function handleDigit(d) {
    if (busy || pin.length >= 6) return
    const next = pin + d
    setPin(next)
    setError('')
    if (next.length === 6) await submit(next)
  }

  async function submit(rahasia) {
    if (busy) return
    setError('')
    if (step === 'create') {
      setFirstPin(rahasia)
      setPin('')
      setStep('confirm')
      return true
    }
    if (step === 'confirm') {
      if (rahasia !== firstPin) {
        setError(t(metodePilih === 'pola' ? 'pola_tidak_cocok' : 'pin_tidak_cocok'))
        setFirstPin('')
        setPin('')
        setStep('create')
        return false
      }
      setBusy(true)
      try {
        const res = await aktifkanAppLock(rahasia, undefined, metodePilih)
        if (res.ok) { onStatusChange?.(true); onClose(); return true } return false
      } finally { setBusy(false) }
    }
    // verify: matikan atau ganti (verifikasi dulu, kunci lama tetap sampai yang baru tersimpan)
    setBusy(true)
    try {
      const res = tujuan === 'change'
        ? await verifikasiPinAppLock(rahasia)
        : await nonaktifkanAppLock(rahasia)
      if (res.ok) {
        if (tujuan === 'change') { setStep('create'); setPin(''); setFirstPin(''); return true }
        else { onStatusChange?.(false); onClose(); return true }
      } else if (res.terkunciSementara) {
        setError(t('pin_cooldown', { detik: res.sisaDetik })); setPin('')
      } else {
        setError(t(metodeAktif === 'pola' ? 'pola_salah' : 'pin_salah', { sisa: res.sisaPercobaan })); setPin('')
      }
      return false
    } finally { setBusy(false) }
  }

  const judul = t(
    step === 'verify'
      ? (metodeAktif === 'pola' ? 'pola_judul_matikan' : 'pin_judul_matikan')
      : step === 'confirm'
        ? (metodePilih === 'pola' ? 'pola_judul_konfirm' : 'pin_judul_konfirm')
        : (metodePilih === 'pola' ? 'pola_judul_setup' : 'pin_judul_setup'),
  )

  return portalBody(
    <div
      className="modal-backdrop-wrap fixed inset-0 z-[10060] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
    >
      <div
        className="clay-card clay-sheet w-full max-w-sm rounded-[28px] p-6 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-slate-800">{judul}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('tutup')}
            className="clay-chip clay-key-neutral flex h-8 w-8 items-center justify-center rounded-full text-slate-500"
          >
            <span className="material-symbols-outlined icon-md">close</span>
          </button>
        </div>

        {step === 'create' && (
          <div className="mb-4 flex justify-center gap-2" role="group" aria-label={t('pin_label')}>
            {['pin', 'pola'].map((m) => (
              <button key={m} type="button" disabled={busy}
                onClick={() => { setMetodePilih(m); setPin(''); setError('') }}
                className={`neu-chip h-9 rounded-full px-4 text-xs font-extrabold ${metodePilih === m ? 'solid-primary text-white' : 'text-slate-600'}`}>
                {t(m === 'pola' ? 'pola_pilih_pola' : 'pola_pilih_pin')}
              </button>
            ))}
          </div>
        )}
        {step === 'verify' && (
          <div className="mb-4 flex justify-center gap-2">
            {[['disable', t('pin_matikan')], ['change', t('kunci_ganti')]].map(([v, label]) => (
              <button key={v} type="button" disabled={busy}
                onClick={() => { setTujuan(v); setPin(''); setError('') }}
                className={`neu-chip h-9 rounded-full px-4 text-xs font-extrabold ${tujuan === v ? 'solid-primary text-white' : 'text-slate-600'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
        {metodeTampil === 'pola' ? (
          <PatternGrid disabled={busy} onComplete={submit} label={t('pola_label')} labelSelesai={t('pola_selesai')} />
        ) : (
          <KeypadGrid pin={pin} disabled={busy} onDigit={handleDigit} onBackspace={() => setPin((p) => p.slice(0, -1))} />
        )}

        {error && (
          <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-danger">
            {error}
          </p>
        )}
      </div>
    </div>,
  )
}

