// Verifikasi visual pintasan keyboard tambah transaksi (Ctrl+Alt+I / E)
// dari app ASLI (build dist/, mode demo) via CDP — bukan tiruan.
// Jalankan: node cek-shortcut.mjs  (server lokal 127.0.0.1:8932 harus jalan,
// dan dist/ harus hasil build terbaru — jalankan `npm run build` dulu)
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-shortcut-profile'
const APP = 'http://127.0.0.1:8932/'
const OUT = '/home/hatch/workspace/MyDuit/mobile/twa/store-assets/work'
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
  '--window-size=1440,900',
  '--hide-scrollbars',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--lang=id',
  '--no-first-run',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
chrome.stderr.on('data', (d) => process.stderr.write('[chrome] ' + d))

const galat = []
function cek(nama, kondisi) {
  if (kondisi) console.log(`  ok    ${nama}`)
  else { galat.push(nama); console.log(`  GAGAL ${nama}`) }
}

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
    if (r.result?.exceptionDetails) throw new Error('JS gagal: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300))
    return r.result?.result?.value
  }
  const shot = async (nama) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}/${nama}`, Buffer.from(r.result.data, 'base64'))
    console.log('tersimpan:', nama)
  }
  // Tekan tombol via CDP: modifiers 1=Alt, 2=Ctrl, 4=Meta, 8=Shift.
  const tekan = async (code, key, vk, modifiers) => {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, modifiers })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, modifiers })
  }
  const judulDialog = () => evalJs(`(() => {
    const d = document.querySelector('[role="dialog"]')
    return d ? d.getAttribute('aria-label') : null
  })()`)
  const jumlahBackdrop = () => evalJs(`document.querySelectorAll('.modal-backdrop-wrap').length`)
  const tutupModal = async () => {
    await evalJs(`(() => { const b = document.querySelector('.modal-backdrop-wrap'); if (b) b.click(); return 'tutup'; })()`)
    await sleep(800)
  }
  const klikTab = async (nama) => evalJs(`(() => {
    const cocok = [...document.querySelectorAll('button')].filter((x) => x.textContent.includes(${JSON.stringify(nama)}))
    if (!cocok.length) return 'TAB TIDAK KETEMU'
    const b = cocok[0]
    b.click()
    return 'klik tab "' + b.textContent.trim().slice(0, 40) + '" (' + cocok.length + ' tombol cocok)'
  })()`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await sleep(1500)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)

  // 0. Petunjuk + atribut aria-keyshortcuts tampil di panel kanan (xl).
  const meta = await evalJs(`JSON.stringify({
    petunjuk: document.body.innerText.includes('Ctrl+Alt+I'),
    tombolI: !!document.querySelector('[aria-keyshortcuts="Control+Alt+I"]'),
    tombolE: !!document.querySelector('[aria-keyshortcuts="Control+Alt+E"]'),
  })`)
  console.log('META:', meta)
  const m = JSON.parse(meta)
  cek('petunjuk pintasan tampil', m.petunjuk)
  cek('tombol Pemasukan punya aria-keyshortcuts', m.tombolI)
  cek('tombol Pengeluaran punya aria-keyshortcuts', m.tombolE)

  // 1. Ctrl+Alt+I di tab Transaksi -> form Pemasukan.
  await tekan('KeyI', 'i', 73, 3)
  await sleep(1200)
  const judulI = await judulDialog()
  console.log('JUDUL setelah Ctrl+Alt+I:', judulI)
  cek('Ctrl+Alt+I membuka form Pemasukan', judulI && judulI.includes('Pemasukan'))
  await shot('cek-shortcut-pemasukan.png')

  // 2. Ctrl+Alt+E saat modal terbuka -> tidak ada modal kedua, jenis tetap.
  await tekan('KeyE', 'e', 69, 3)
  await sleep(800)
  const backdropSaatModal = await jumlahBackdrop()
  const judulTetap = await judulDialog()
  cek('pintasan saat modal terbuka tidak menumpuk modal', backdropSaatModal === 1)
  cek('jenis tidak berubah saat modal terbuka', judulTetap && judulTetap.includes('Pemasukan'))
  await tutupModal()

  // 3. Ctrl+Alt+E -> form Pengeluaran.
  await tekan('KeyE', 'e', 69, 3)
  await sleep(1200)
  const judulE = await judulDialog()
  console.log('JUDUL setelah Ctrl+Alt+E:', judulE)
  cek('Ctrl+Alt+E membuka form Pengeluaran', judulE && judulE.includes('Pengeluaran'))
  await shot('cek-shortcut-pengeluaran.png')
  await tutupModal()

  // 4. Tekan "i" tanpa modifier -> tidak terjadi apa-apa.
  await tekan('KeyI', 'i', 73, 0)
  await sleep(800)
  cek('tombol I tanpa modifier tidak membuka form', (await judulDialog()) === null)

  // 5. Dari tab Statistik, Ctrl+Alt+I -> pindah ke Transaksi + form Pemasukan.
  console.log(await klikTab('Statistik'))
  await sleep(2500)
  const diStatistik = await evalJs(`document.body.innerText.includes('Cek Pengeluaran Kata Kunci')`)
  cek('benar-benar pindah ke tab Statistik dulu', diStatistik === true)
  await tekan('KeyI', 'i', 73, 3)
  await sleep(1500)
  const judulDariStatistik = await judulDialog()
  console.log('JUDUL setelah Ctrl+Alt+I dari Statistik:', judulDariStatistik)
  cek('Ctrl+Alt+I dari tab lain membuka form Pemasukan', judulDariStatistik && judulDariStatistik.includes('Pemasukan'))
  await shot('cek-shortcut-dari-statistik.png')

  ws.close()
} finally {
  chrome.kill('SIGKILL')
}
console.log(galat.length ? `\nGAGAL: ${galat.join(' | ')}` : '\nSELESAI: semua cek visual lolos')
if (galat.length) process.exit(1)
