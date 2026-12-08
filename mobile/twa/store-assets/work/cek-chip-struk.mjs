// Cek visual chip kandidat + kotak duplikat: buka halaman uji (markup chip
// persis seperti di FormTransaksiModal, CSS build asli), screenshot.
import { spawn } from 'node:child_process'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-chip-profile'
const APP = 'http://127.0.0.1:8932/cek-chip-struk.html'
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
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1500)

  const chips = await evalJs(`[...document.querySelectorAll('[role="group"] button')].map(b => b.textContent.trim())`)
  console.log('chip:', JSON.stringify(chips))
  const chipTerlihat = await evalJs(`[...document.querySelectorAll('[role="group"] button')].every(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 })`)
  console.log('semua chip terlihat:', chipTerlihat)
  const kotak = await evalJs(`!!document.querySelector('[role="alert"]') && document.querySelector('[role="alert"]').textContent.includes('Pesanan ini sudah dicatat')`)
  console.log('kotak duplikat tampil:', kotak)
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  const { writeFileSync } = await import('node:fs')
  writeFileSync('/home/hatch/workspace/MyDuit/mobile/twa/store-assets/work/cek-chip-struk.png', Buffer.from(shot.result.data, 'base64'))
  console.log('screenshot: work/cek-chip-struk.png')
  ws.close()
} finally {
  chrome.kill('SIGKILL')
}
