// REPRO: ketuk SATU KALI di kolom tanggal & pemicu jam (versi HP) —
// apakah dropdown langsung muncul, atau memang butuh ketuk kedua?
// Memakai Input.dispatchTouchEvent (sentuhan asli, bukan klik mouse).
// Jalankan: node cek-ketuk-sekali.mjs (server lokal 8932 harus jalan)
import { spawn } from 'node:child_process'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-ketuk-profile'
const APP = 'http://127.0.0.1:8932/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getJson(path, method = 'GET') {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:9222${path}`, { method })
      if (res.ok) return await res.json()
    } catch { /* belum siap */ }
    await sleep(300)
  }
  throw new Error('DevTools tidak menjawab: ' + path)
}

const chrome = spawn(CHROME, [
  '--remote-debugging-port=9222',
  `--user-data-dir=${PROFILE}`,
  '--window-size=390,844',
  '--hide-scrollbars',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--lang=id',
  '--no-first-run',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
chrome.stderr.on('data', () => {})

try {
  await getJson('/json/version')
  const target = await getJson('/json/new?' + encodeURIComponent(APP), 'PUT')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
  }
  const send = (method, params = {}) => new Promise((resolve) => {
    const mid = ++id
    pending.set(mid, resolve)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error('JS gagal: ' + JSON.stringify(r.result.exceptionDetails))
    return r.result?.result?.value
  }
  const ketuk = async (x, y) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(700)
  }
  const tengah = (sel) => evalJs(`(() => { const el = document.querySelector('${sel}'); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
  const keadaan = () => evalJs(`JSON.stringify({
    kalender: !!document.querySelector('.flatpickr-calendar.open'),
    popoverJam: !!document.querySelector('[data-lapisan-popover]'),
    fokus: (() => { const el = document.activeElement; return el ? (el.tagName + '#' + (el.id || '-') + ' ' + (el.innerText || el.value || '').toString().trim().slice(0, 14)) : 'TIDAK ADA' })(),
    tgl: document.querySelector('#tx-tanggal')?.value ?? null,
  })`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1200)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)

  // Buka form (Ctrl+Alt+E).
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
  await sleep(1200)
  console.log('form terbuka:', await evalJs(`!!document.querySelector('[role="dialog"]')`))

  // --- A. ketuk kolom tanggal SEKALI ---
  console.log('\nA. ketuk #tx-tanggal sekali (sentuhan)')
  const [xt, yt] = await tengah('#tx-tanggal')
  await ketuk(xt, yt)
  console.log('  setelah ketuk 1:', await keadaan())
  await ketuk(xt, yt)
  console.log('  setelah ketuk 2:', await keadaan())

  // Tutup kalender (Escape) lalu ketuk pemicu jam SEKALI.
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(500)
  console.log('\n  kalender setelah Escape:', await keadaan())

  console.log('\nB. ketuk pemicu jam sekali (sentuhan)')
  const [xj, yj] = await tengah('#tx-jam')
  await ketuk(xj, yj)
  console.log('  setelah ketuk 1:', await keadaan())
  await ketuk(xj, yj)
  console.log('  setelah ketuk 2:', await keadaan())
} finally {
  chrome.kill()
}
