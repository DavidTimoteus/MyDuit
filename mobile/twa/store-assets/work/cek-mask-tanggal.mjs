// Verifikasi mask ketik tanggal di komponen ASLI (bukan tiruan):
// ketik "01122026" di #tx-tanggal harus tampil "01/12/2026" selagi
// diketik; backspace di belakang "/" tidak memakan digit; ketik "/"
// sendiri ("1/2/2026") jadi "01/02/2026"; Enter tetap meng-commit.
// Jalankan: node cek-mask-tanggal.mjs (server lokal 8932 harus jalan)
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-mask-tanggal-profile'
const APP = 'http://127.0.0.1:8932/'
const OUT = '/home/hatch/workspace/MyDuit/mobile/twa/store-assets/work'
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
  const shot = async (nama) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}/${nama}`, Buffer.from(r.result.data, 'base64'))
    console.log('tersimpan:', nama)
  }
  const tekan = async (key, code, vk, modifiers = 0) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, modifiers })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers })
    await sleep(250)
  }
  const ketik = async (teks) => {
    for (const ch of teks) {
      await send('Input.insertText', { text: ch })
      await sleep(120)
    }
  }
  const nilaiTanggal = () => evalJs(`document.querySelector('#tx-tanggal')?.value ?? null`)
  const caretTanggal = () => evalJs(`document.querySelector('#tx-tanggal')?.selectionStart ?? null`)
  const bersihkanTanggal = async () => {
    await evalJs(`document.querySelector('#tx-tanggal')?.focus()`)
    await sleep(300)
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
    await sleep(200)
    await tekan('Backspace', 'Backspace', 8)
    await sleep(300)
    // Cadangan bila Ctrl+A tidak jalan di headless-shell: kosongkan via setter.
    if ((await nilaiTanggal()) !== '') {
      await evalJs(`(() => { const el = document.querySelector('#tx-tanggal'); const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok' })()`)
      await sleep(300)
    }
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1200)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)

  // Buka form Catat Pengeluaran (Ctrl+Alt+E).
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
  await sleep(1200)
  cek('form Catat Pengeluaran terbuka', await evalJs(`!!document.querySelector('[role="dialog"]')`))

  // ---------- A. ketik angka rapat ----------
  console.log('A. ketik angka rapat 01122026')
  await bersihkanTanggal()
  cek('kolom tanggal kosong setelah dibersihkan', (await nilaiTanggal()) === '')
  const langkah = ['0', '01', '01/1', '01/12', '01/12/2', '01/12/20', '01/12/202', '01/12/2026']
  for (let i = 0; i < 8; i++) {
    await ketik('01122026'[i])
    const v = await nilaiTanggal()
    cek(`ketik digit ke-${i + 1} -> "${langkah[i]}"`, v === langkah[i], `dapat "${v}"`)
  }
  cek('caret di ujung setelah 8 digit', (await caretTanggal()) === 10)

  // ---------- B. backspace ----------
  console.log('B. backspace')
  await tekan('Backspace', 'Backspace', 8)
  cek('backspace hapus digit tahun (2026 -> 202)', (await nilaiTanggal()) === '01/12/202', await nilaiTanggal())
  // Caret tepat di belakang "/" pertama, backspace: "/" muncul lagi, digit utuh.
  await evalJs(`(() => { const el = document.querySelector('#tx-tanggal'); el.focus(); el.setSelectionRange(3, 3); return 'ok' })()`)
  await sleep(200)
  await tekan('Backspace', 'Backspace', 8)
  cek('backspace di belakang / tidak memakan digit', (await nilaiTanggal()) === '01/12/202', await nilaiTanggal())
  cek('caret berhenti sebelum /', (await caretTanggal()) === 2, String(await caretTanggal()))

  // ---------- C. ketik "/" sendiri ----------
  console.log('C. ketik garis miring sendiri')
  await bersihkanTanggal()
  await ketik('1/2/2026')
  cek('ketik 1/2/2026 -> 01/02/2026', (await nilaiTanggal()) === '01/02/2026', await nilaiTanggal())

  // ---------- D. Enter meng-commit ----------
  console.log('D. Enter meng-commit tanggal')
  await bersihkanTanggal()
  await ketik('01122026')
  await tekan('Enter', 'Enter', 13)
  await sleep(500)
  cek('Enter: nilai tetap 01/12/2026 + kalender tertutup',
    (await nilaiTanggal()) === '01/12/2026' && !(await evalJs(`!!document.querySelector('.flatpickr-calendar.open')`)),
    await nilaiTanggal())
  await shot('cek-mask-tanggal.png')

  console.log(`\ncek-mask-tanggal: ${lulus} lulus, ${gagal} gagal`)
  if (gagal > 0) process.exitCode = 1
} finally {
  chrome.kill()
}
