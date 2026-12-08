// Screenshot Play Store MyDuit dari app ASLI (build dist/, mode demo) via CDP.
// Jalankan: node shot.mjs  (server lokal 127.0.0.1:8931 harus jalan)
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-shot-profile'
const APP = 'http://127.0.0.1:8932/'
const OUT = '/home/hatch/workspace/MyDuit/mobile/twa/store-assets'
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
  '--window-size=1080,1920',
  '--hide-scrollbars',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--lang=id',
  '--no-first-run',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
chrome.stdout.on('data', (d) => process.stderr.write('[chrome] ' + d))
chrome.stderr.on('data', (d) => process.stderr.write('[chrome] ' + d))

try {
  await getJson('/json/version')
  const target = await getJson('/json/new?' + encodeURIComponent(APP), 'PUT')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  const events = []
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
    else if (d.method) events.push(d)
  }
  const send = (method, params = {}) => new Promise((resolve) => {
    const mid = ++id
    pending.set(mid, resolve)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error('JS gagal: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300))
    return r.result?.result?.value
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 540, height: 960, deviceScaleFactor: 2, mobile: true })
  await sleep(1500)
  // Aktifkan mode demo lalu muat ulang
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)
  const cek = await evalJs(`JSON.stringify({
    judul: document.title,
    adaAyam: document.body.innerText.includes('ayam geprek'),
    adaGaji: document.body.innerText.includes('Gaji bulan'),
    teks: document.body.innerText.slice(0, 200),
  })`)
  console.log('CEK TRANSAKSI:', cek)
  const shot = async (nama) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}/${nama}`, Buffer.from(r.result.data, 'base64'))
    console.log('tersimpan:', nama)
  }
  await shot('screenshot-transaksi.png')
  for (const [label, nama] of [['Statistik', 'screenshot-statistik.png'], ['Budget', 'screenshot-budget.png']]) {
    const ketemu = await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().includes('${label}')); if(!b) return 'TIDAK KETEMU'; b.click(); return 'klik '+ '${label}'; })()`)
    console.log(label, '->', ketemu)
    await sleep(5000)
    if (label === 'Budget') {
      // Pindah ke sub-tab Budget (bukan Rekening): pill di bagian atas, bukan nav bawah
      const sub = await evalJs(`(() => { const bs=[...document.querySelectorAll('button')].filter(x=>{ const r=x.getBoundingClientRect(); return x.textContent.includes('Budget') && r.width>0 && r.height>0 && r.top < 300; }); if(!bs.length) return 'SUB TIDAK KETEMU'; bs[0].click(); return 'klik sub Budget'; })()`)
      console.log('sub-Budget ->', sub)
      await sleep(3000)
    }
    await shot(nama)
  }
  const utang = await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().includes('Utang')); if(!b) return 'TIDAK KETEMU'; b.click(); return 'klik Utang'; })()`)
  console.log('Utang ->', utang)
  await sleep(5000)
  await shot('screenshot-utang.png')
  ws.close()
} finally {
  chrome.kill('SIGKILL')
}
console.log('SELESAI')
