// Verifikasi perilaku baru panah tanggal: panah mengganti TANGGAL LANGSUNG
// (kanan/kiri ±1 hari, bawah/atas ±7 hari), fokus tetap di kolom teks,
// kalender mengikuti. Kalender tertutup = mode ketik (panah = kursor).
import { spawn } from 'node:child_process'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-panah-langsung-profile'
const APP = 'http://127.0.0.1:8932/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let lulus = 0
let gagal = 0
function cek(nama, kondisi, info = '') {
  if (kondisi) { lulus += 1; console.log(`  ok    ${nama}`) }
  else { gagal += 1; console.log(`  GAGAL ${nama} ${info}`) }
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
  const tekan = async (key, code, vk) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk })
    await sleep(250)
  }
  const nilai = () => evalJs(`document.querySelector('#tx-tanggal').value`)
  const hariTerpilih = () => evalJs(`document.querySelector('.flatpickr-day.selected')?.textContent || '-'`)
  const fokusDiInput = () => evalJs(`document.activeElement?.id === 'tx-tanggal'`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1200)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
  await sleep(1200)

  console.log('Panah mengganti tanggal langsung')
  await evalJs(`document.querySelector('#tx-tanggal').focus()`)
  await sleep(600)
  cek('kalender terbuka saat fokus', await evalJs(`!!document.querySelector('.flatpickr-calendar.open')`))
  cek('nilai awal 04/12/2026', (await nilai()) === '04/12/2026', await nilai())
  await tekan('ArrowRight', 'ArrowRight', 39)
  cek('Panah Kanan +1 hari -> 05/12/2026', (await nilai()) === '05/12/2026', await nilai())
  cek('fokus tetap di kolom tanggal', await fokusDiInput())
  cek('kalender mengikuti (hari terpilih 5)', (await hariTerpilih()) === '5', await hariTerpilih())
  await tekan('ArrowLeft', 'ArrowLeft', 37)
  cek('Panah Kiri -1 hari -> 04/12/2026', (await nilai()) === '04/12/2026', await nilai())
  await tekan('ArrowDown', 'ArrowDown', 40)
  cek('Panah Bawah +7 hari -> 11/12/2026', (await nilai()) === '11/12/2026', await nilai())
  cek('kalender mengikuti (hari terpilih 11)', (await hariTerpilih()) === '11', await hariTerpilih())
  await tekan('ArrowUp', 'ArrowUp', 38)
  cek('Panah Atas -7 hari -> 04/12/2026', (await nilai()) === '04/12/2026', await nilai())

  console.log('Mode ketik saat kalender tertutup')
  await tekan('Escape', 'Escape', 27)
  await sleep(300)
  cek('Escape menutup kalender, form tetap terbuka', await evalJs(`!document.querySelector('.flatpickr-calendar.open') && !!document.querySelector('[role="dialog"]')`))
  await tekan('ArrowRight', 'ArrowRight', 39)
  cek('Panah Kanan saat kalender tertutup TIDAK mengubah tanggal', (await nilai()) === '04/12/2026', await nilai())
  await tekan('ArrowDown', 'ArrowDown', 40)
  cek('Panah Bawah membuka lagi kalender tanpa ubah tanggal', (await evalJs(`!!document.querySelector('.flatpickr-calendar.open')`)) && (await nilai()) === '04/12/2026', await nilai())
  await tekan('ArrowRight', 'ArrowRight', 39)
  cek('Panah Kanan sesudah dibuka lagi -> 05/12/2026', (await nilai()) === '05/12/2026', await nilai())

  console.log('Enter + petunjuk')
  await tekan('Enter', 'Enter', 13)
  cek('Enter menutup kalender, nilai tetap 05/12/2026', (await evalJs(`!document.querySelector('.flatpickr-calendar.open')`)) && (await nilai()) === '05/12/2026', await nilai())
  cek('petunjuk baru terpasang', await evalJs(`document.querySelector('#tx-tanggal').title.includes('tombol panah')`), await evalJs(`document.querySelector('#tx-tanggal').title`))

  ws.close()
} finally {
  chrome.kill('SIGKILL')
}
console.log(`\nPANAH LANGSUNG: ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
