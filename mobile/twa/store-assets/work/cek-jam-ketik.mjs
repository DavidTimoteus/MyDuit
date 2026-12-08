// Verifikasi ketik manual jam + ketuk sekali di komponen ASLI:
//  A. ketik "1430" di #tx-jam tampil "14:30" selagi diketik; "1:30"
//     jadi "01:30"; backspace di belakang ":" tidak memakan digit;
//     nilai tak valid ("93:0") kembali ke nilai terakhir saat blur.
//  B. popover jam tetap jalan: Panah Bawah dari kolom membuka popover,
//     panah + Enter menyimpan; klik ikon jam membuka; Escape menutup +
//     fokus kembali ke kolom (input, bukan tombol).
//  C. ketuk SEKALI (sentuhan) di HP: ikon jam membuka popover; kolom
//     tanggal membuka kalender — termasuk saat input tanggal SUDAH fokus
//     (kasus yang dulu butuh ketuk kedua).
// Jalankan: node cek-jam-ketik.mjs (server lokal 8932 harus jalan)
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-jam-ketik-profile'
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
  const ketuk = async (x, y) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(700)
  }
  const tengah = (sel) => evalJs(`(() => { const el = document.querySelector('${sel}'); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
  const keadaan = () => evalJs(`JSON.stringify({
    modal: !!document.querySelector('[role="dialog"]'),
    kalender: !!document.querySelector('.flatpickr-calendar.open'),
    popoverJam: document.querySelectorAll('[data-lapisan-popover] [data-nilai]').length,
    tgl: document.querySelector('#tx-tanggal')?.value ?? null,
    jam: document.querySelector('#tx-jam')?.value ?? null,
    fokus: (() => { const el = document.activeElement; if (!el || el === document.body) return 'BODY';
      return (el.tagName + '#' + (el.id || '-') + ' kolom=' + (el.dataset?.kolom || '-') + ' nilai=' + (el.dataset?.nilai || '').toString().trim().slice(0, 12)); })(),
  })`)
  const nilaiJam = () => evalJs(`document.querySelector('#tx-jam')?.value ?? null`)
  const caretJam = () => evalJs(`document.querySelector('#tx-jam')?.selectionStart ?? null`)
  const bersihkanJam = async () => {
    await evalJs(`document.querySelector('#tx-jam')?.focus()`)
    await sleep(300)
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
    await sleep(200)
    await tekan('Backspace', 'Backspace', 8)
    await sleep(300)
    // Cadangan bila Ctrl+A tidak jalan di headless-shell: kosongkan via setter.
    if ((await nilaiJam()) !== '') {
      await evalJs(`(() => { const el = document.querySelector('#tx-jam'); const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok' })()`)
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

  // ---------- A. ketik jam manual ----------
  console.log('A. ketik jam manual')
  await bersihkanJam()
  cek('kolom jam kosong setelah dibersihkan', (await nilaiJam()) === '')
  const langkah = ['1', '14', '14:3', '14:30']
  for (let i = 0; i < 4; i++) {
    await ketik('1430'[i])
    const v = await nilaiJam()
    cek(`ketik digit ke-${i + 1} -> "${langkah[i]}"`, v === langkah[i], `dapat "${v}"`)
  }
  cek('caret di ujung setelah 4 digit', (await caretJam()) === 5)
  await tekan('Enter', 'Enter', 13)
  await sleep(500)
  cek('Enter: nilai tetap 14:30 (ter-commit)', (await nilaiJam()) === '14:30', await nilaiJam())
  await bersihkanJam()
  await send('Input.insertText', { text: '1:30' })
  await sleep(300)
  cek('tempel 1:30 -> 01:30', (await nilaiJam()) === '01:30', await nilaiJam())
  await tekan('Enter', 'Enter', 13)
  await sleep(500)
  cek('Enter: nilai tetap 01:30 (ter-commit)', (await nilaiJam()) === '01:30', await nilaiJam())
  // Backspace tepat di belakang ":" tidak memakan digit.
  await evalJs(`(() => { const el = document.querySelector('#tx-jam'); el.focus(); el.setSelectionRange(3, 3); return 'ok' })()`)
  await sleep(200)
  await tekan('Backspace', 'Backspace', 8)
  cek('backspace di belakang : tidak memakan digit', (await nilaiJam()) === '01:30', await nilaiJam())
  cek('caret berhenti sebelum :', (await caretJam()) === 2, String(await caretJam()))
  // Nilai tak valid kembali ke nilai terakhir saat blur.
  await bersihkanJam()
  await ketik('930')
  cek('ketik 930 -> 93:0 (mask tidak memvalidasi rentang)', (await nilaiJam()) === '93:0', await nilaiJam())
  await tekan('Tab', 'Tab', 9)
  await sleep(500)
  cek('blur: 93:0 tak valid -> kembali ke 01:30', (await nilaiJam()) === '01:30', await nilaiJam())
  cek('petunjuk ketik jam terpasang (title)', (await evalJs(`document.querySelector('#tx-jam')?.title || ''`)).includes('1430'))
  await shot('cek-jam-ketik.png')

  // ---------- B. popover jam tetap jalan ----------
  console.log('B. popover jam via keyboard + ikon')
  await evalJs(`document.querySelector('#tx-jam')?.focus()`)
  await sleep(300)
  await tekan('ArrowDown', 'ArrowDown', 40)
  await sleep(600)
  let k = JSON.parse(await keadaan())
  cek('Panah Bawah membuka popover jam (84 opsi)', k.popoverJam === 84, JSON.stringify(k))
  cek('fokus pindah ke jam aktif (01)', k.fokus.includes('kolom=jam') && k.fokus.includes('nilai=01'), JSON.stringify(k))
  await shot('cek-jam-popover.png')
  await tekan('ArrowDown', 'ArrowDown', 40)
  k = JSON.parse(await keadaan())
  cek('Panah Bawah menggeser jam 01 -> 02', k.fokus.includes('nilai=02'), JSON.stringify(k))
  await tekan('Enter', 'Enter', 13)
  await sleep(600)
  k = JSON.parse(await keadaan())
  cek('Enter menyimpan jam 02:30 + popover tertutup', k.jam === '02:30' && k.popoverJam === 0, JSON.stringify(k))
  cek('fokus kembali ke kolom jam (input)', k.fokus.includes('#tx-jam'), JSON.stringify(k))
  // Klik ikon jam (mouse) membuka popover; Escape menutupnya.
  await evalJs(`document.querySelector('button[aria-label="Jam"]')?.click()`)
  await sleep(600)
  k = JSON.parse(await keadaan())
  cek('klik ikon jam membuka popover', k.popoverJam === 84, JSON.stringify(k))
  await tekan('Escape', 'Escape', 27)
  await sleep(500)
  k = JSON.parse(await keadaan())
  cek('Escape menutup popover SAJA (form tetap terbuka)', k.popoverJam === 0 && k.modal, JSON.stringify(k))
  cek('fokus kembali ke kolom jam setelah Escape', k.fokus.includes('#tx-jam'), JSON.stringify(k))

  // ---------- C. ketuk sekali (sentuhan) ----------
  console.log('C. ketuk sekali (sentuhan)')
  const [xi, yi] = await tengah('button[aria-label="Jam"]')
  await ketuk(xi, yi)
  k = JSON.parse(await keadaan())
  cek('ketuk ikon jam SEKALI membuka popover', k.popoverJam === 84, JSON.stringify(k))
  await tekan('Escape', 'Escape', 27)
  await sleep(500)
  const [xt, yt] = await tengah('#tx-tanggal')
  await ketuk(xt, yt)
  k = JSON.parse(await keadaan())
  cek('ketuk kolom tanggal SEKALI membuka kalender', k.kalender, JSON.stringify(k))
  // Kalender ditutup (Escape) sementara input tanggal MASIH fokus —
  // ketuk kedua tetap harus membuka (dulu butuh ketuk kedua).
  await tekan('Escape', 'Escape', 27)
  await sleep(500)
  k = JSON.parse(await keadaan())
  cek('kalender tertutup, fokus masih di tanggal', !k.kalender && k.fokus.includes('#tx-tanggal'), JSON.stringify(k))
  await ketuk(xt, yt)
  k = JSON.parse(await keadaan())
  cek('ketuk tanggal SEKALI (saat sudah fokus) membuka kalender lagi', k.kalender, JSON.stringify(k))

  // ---------- D. lebar kolom jam cukup untuk "HH:MM" ----------
  // (Regresi: kolom 96px + tombol hapus membuat input cuma 8px sehingga
  // "01:30" tampil "0". Sekarang tombol hapus dihapus, kolom 104px.)
  console.log('D. lebar kolom jam')
  k = JSON.parse(await keadaan())
  const ukurJam = JSON.parse(await evalJs(`(() => { const el = document.querySelector('#tx-jam'); return JSON.stringify({ client: el.clientWidth, scroll: el.scrollWidth }) })()`))
  cek('kolom jam muat "HH:MM" tanpa terpotong', ukurJam.client >= ukurJam.scroll, JSON.stringify(ukurJam))
  cek('nilai jam masih tampil penuh', k.jam === '02:30', JSON.stringify(k))

  console.log(`\ncek-jam-ketik: ${lulus} lulus, ${gagal} gagal`)
  if (gagal > 0) process.exitCode = 1
} finally {
  chrome.kill()
}
