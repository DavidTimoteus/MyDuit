// Verifikasi penghapusan dot pagination di Utang mobile (7 Des 2026).
// Harapan: tidak ada lagi tombol dot ("Ke kartu N") / [role=tablist] di
// tab Utang; pill "N dari total" + panah < > tetap ada dan navigasi jalan.
// Jalankan: node mobile/twa/store-assets/work/cek-utang-tanpa-dot.mjs
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-utang-profile'
const APP = 'http://127.0.0.1:8932/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let lulus = 0
let gagal = 0
const gagalNama = []
function cek(nama, ok, info = '') {
  if (ok) { lulus++; console.log(`  ok    ${nama}`) }
  else { gagal++; gagalNama.push(nama); console.log(`  GAGAL ${nama} ${info}`) }
}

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
  const klikTombol = async (teks) => evalJs(`(() => {
    const kunci = ${JSON.stringify(teks)}.replace(/\\s/g, '')
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.replace(/\\s/g, '').endsWith(kunci))
    if (!b) return false
    b.click()
    return true
  })()`)
  const klikAria = async (label) => evalJs(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === ${JSON.stringify(label)})
    if (!b) return false
    b.click()
    return true
  })()`)
  const shot = async (nama) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`/home/hatch/workspace/MyDuit/mobile/twa/store-assets/work/${nama}`, Buffer.from(r.result.data, 'base64'))
    console.log('tersimpan: ' + nama)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1200)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)

  console.log('A. buka tab Utang (filter Semua, 2 item demo)')
  cek('pindah ke tab Utang', await klikTombol('Utang'))
  await sleep(2000)
  cek('judul Utang & Cicilan tampil', await evalJs(`document.body.innerText.includes('Utang & Cicilan')`))
  cek('pill 1 dari 2 tampil', await evalJs(`document.body.innerText.includes('1 dari 2')`))
  cek('panah sebelumnya ada', await evalJs(`!![...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Kartu sebelumnya')`))
  cek('panah berikutnya ada', await evalJs(`!![...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Kartu berikutnya')`))
  cek('TIDAK ada dot pagination (tablist)', await evalJs(`!document.querySelector('[role="tablist"]')`))
  cek('TIDAK ada tombol Ke kartu N', await evalJs(`![...document.querySelectorAll('button')].some((b) => (b.getAttribute('aria-label') || '').startsWith('Ke kartu'))`))
  await shot('cek-utang-tanpa-dot.png')

  console.log('B. navigasi pager tetap jalan')
  cek('klik panah berikutnya', await klikAria('Kartu berikutnya'))
  await sleep(800)
  cek('pill jadi 2 dari 2', await evalJs(`document.body.innerText.includes('2 dari 2')`))
  cek('kartu kedua tampil (Spaylater)', await evalJs(`document.body.innerText.includes('Spaylater')`))
  cek('klik panah sebelumnya', await klikAria('Kartu sebelumnya'))
  await sleep(800)
  cek('pill kembali 1 dari 2', await evalJs(`document.body.innerText.includes('1 dari 2')`))

  console.log('C. filter Aktif (1 item demo) — pager memang tidak tampil')
  cek('pilih filter Aktif', await klikTombol('Aktif'))
  await sleep(1200)
  cek('tidak ada pill saat 1 item', await evalJs(`!document.body.innerText.includes('1 dari 1')`))
  cek('tidak ada dot di filter Aktif', await evalJs(`!document.querySelector('[role="tablist"]')`))

  console.log(`\ncek-utang-tanpa-dot: ${lulus} lulus, ${gagal} gagal`)
  if (gagal) console.log('gagal: ' + gagalNama.join(' | '))
} finally {
  chrome.kill()
}
