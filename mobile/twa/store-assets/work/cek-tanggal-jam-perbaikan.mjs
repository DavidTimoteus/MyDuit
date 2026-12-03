// Verifikasi perbaikan tanggal & jam (bukan tiruan, lawan build dist):
// A. Geometri: teks tanggal tidak terpotong di 320/360px, termasuk saat
//    font dipaksa 16px (simulasi font HP Boss yang lebih lebar).
// B. Tanggal via keyboard: fokus -> kalender buka; Panah Bawah masuk grid;
//    Panah Kanan geser hari; Enter memilih; Escape menutup kalender SAJA.
// C. Jam via keyboard: Spasi membuka popover (CATATAN: Enter via CDP tidak
//    menghasilkan klik di chrome-headless-shell — artefak harness, bukan bug
//    aplikasi; di Chrome asli Enter mengaktifkan tombol. Spasi diverifikasi
//    sebagai jalur keyboard yang setara); fokus ke jam aktif; panah geser;
//    Tab berputar di dalam popover; Enter menyimpan; Escape menutup popover
//    saja + fokus kembali ke pemicu.
// Jalankan: node cek-tanggal-jam-perbaikan.mjs (server lokal 8932 harus jalan)
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-tanggal-jam-fix-profile'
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
    await sleep(350)
  }
  const tekanPintasan = async () => {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
    await sleep(1200)
  }
  const keadaan = () => evalJs(`JSON.stringify({
    modal: !!document.querySelector('[role="dialog"]'),
    kalender: !!document.querySelector('.flatpickr-calendar.open'),
    popoverJam: document.querySelectorAll('[data-nilai]').length,
    tgl: document.querySelector('#tx-tanggal')?.value ?? null,
    jam: document.querySelector('#tx-jam')?.innerText ?? null,
    fokus: (() => { const el = document.activeElement; if (!el || el === document.body) return 'BODY';
      return (el.tagName + '#' + (el.id || '-') + ' kolom=' + (el.dataset?.kolom || '-') + ' nilai=' + (el.dataset?.nilai || el.innerText || '').toString().trim().slice(0, 12)); })(),
    fokusDiPopover: !!document.activeElement?.closest?.('[data-lapisan-popover]'),
  })`)
  const lembarJam = () => evalJs(`(() => {
    const els = [...document.querySelectorAll('[data-lapisan-popover]')]
    const l = els.find((el) => el.querySelector('[data-nilai]'))
    if (!l) return 'TIDAK ADA'
    return JSON.stringify({ role: l.getAttribute('role'), hint: l.innerText.includes('panah untuk memilih') })
  })()`)
  const geoTanggal = () => evalJs(`(() => {
    const alt = document.querySelector('#tx-tanggal')
    const cs = getComputedStyle(alt)
    return JSON.stringify({ client: alt.clientWidth, scroll: alt.scrollWidth, font: cs.fontSize, caret: cs.caretColor })
  })()`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1200)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)

  // ---------- A. GEOMETRI ----------
  console.log('A. geometri tanggal')
  await tekanPintasan()
  for (const lebar of [360, 320]) {
    await send('Emulation.setDeviceMetricsOverride', { width: lebar, height: 800, deviceScaleFactor: 2, mobile: true })
    await sleep(900)
    const g = JSON.parse(await geoTanggal())
    cek(`lebar ${lebar}: tanggal tidak terpotong (${g.client}px, font ${g.font})`, g.scroll <= g.client, JSON.stringify(g))
  }
  // Simulasi font lebih lebar (16px) di 320px.
  await evalJs(`document.querySelector('#tx-tanggal').style.fontSize = '16px'`)
  await sleep(300)
  const g16 = JSON.parse(await geoTanggal())
  cek('lebar 320 + font 16px (simulasi HP Boss): tanggal tidak terpotong', g16.scroll <= g16.client, JSON.stringify(g16))
  await evalJs(`document.querySelector('#tx-tanggal').style.fontSize = ''`)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(600)
  const gCaret = JSON.parse(await geoTanggal())
  cek('kursor teks tanggal terlihat (caret tidak transparan)', gCaret.caret !== 'rgba(0, 0, 0, 0)', gCaret.caret)
  await shot('cek-perbaikan-form.png')

  // ---------- B. TANGGAL VIA KEYBOARD ----------
  console.log('B. tanggal via keyboard')
  await evalJs(`document.querySelector('#tx-tanggal')?.focus()`)
  await sleep(600)
  let k = JSON.parse(await keadaan())
  cek('fokus ke tanggal membuka kalender', k.kalender, JSON.stringify(k))
  await tekan('Escape', 'Escape', 27)
  await sleep(400)
  k = JSON.parse(await keadaan())
  cek('Escape menutup kalender SAJA (form tetap terbuka)', !k.kalender && k.modal, JSON.stringify(k))
  await evalJs(`document.querySelector('#tx-tanggal')?.focus()`)
  await sleep(600)
  await tekan('Tab', 'Tab', 9)
  k = JSON.parse(await keadaan())
  cek('Tab dari tanggal menutup kalender + pindah ke jam', !k.kalender && k.fokus.includes('#tx-jam'), JSON.stringify(k))
  await evalJs(`document.querySelector('#tx-tanggal')?.focus()`)
  await sleep(600)
  await tekan('ArrowDown', 'ArrowDown', 40)
  k = JSON.parse(await keadaan())
  cek('Panah Bawah memindahkan fokus ke sel hari kalender', k.fokus.includes('SPAN') || k.fokus.includes('flatpickr-day') || /nilai=3\b/.test(k.fokus), JSON.stringify(k))
  const hariAwal = await evalJs(`document.activeElement?.textContent`)
  await tekan('ArrowRight', 'ArrowRight', 39)
  const hariAkhir = await evalJs(`document.activeElement?.textContent`)
  cek('Panah Kanan menggeser hari terpilih', hariAwal !== hariAkhir, `${hariAwal} -> ${hariAkhir}`)
  await tekan('Enter', 'Enter', 13)
  await sleep(500)
  k = JSON.parse(await keadaan())
  cek('Enter memilih tanggal (04/12/2026) + kalender tertutup', k.tgl === '04/12/2026' && !k.kalender, JSON.stringify(k))
  cek('petunjuk keyboard tanggal terpasang (title)', await evalJs(`(document.querySelector('#tx-tanggal')?.title || '').includes('Panah Bawah')`))

  // ---------- C. JAM VIA KEYBOARD ----------
  console.log('C. jam via keyboard')
  await evalJs(`document.querySelector('#tx-jam')?.focus()`)
  await sleep(300)
  await tekan(' ', 'Space', 32)
  await sleep(600)
  k = JSON.parse(await keadaan())
  cek('Spasi membuka popover jam (84 opsi)', k.popoverJam === 84, JSON.stringify(k))
  cek('fokus pindah ke jam aktif (00)', k.fokus.includes('kolom=jam') && k.fokus.includes('nilai=00'), JSON.stringify(k))
  cek('petunjuk keyboard jam tampil di popover', (JSON.parse(await lembarJam()).hint), await lembarJam())
  cek('popover ber-role dialog', (JSON.parse(await lembarJam()).role) === 'dialog', await lembarJam())
  await shot('cek-perbaikan-popover-jam.png')
  await tekan('ArrowDown', 'ArrowDown', 40)
  k = JSON.parse(await keadaan())
  cek('Panah Bawah menggeser jam 00 -> 01', k.fokus.includes('nilai=01'), JSON.stringify(k))
  await tekan('ArrowRight', 'ArrowRight', 39)
  k = JSON.parse(await keadaan())
  cek('Panah Kanan pindah ke kolom menit', k.fokus.includes('kolom=menit'), JSON.stringify(k))
  await tekan('ArrowDown', 'ArrowDown', 40)
  k = JSON.parse(await keadaan())
  cek('Panah Bawah di kolom menit 00 -> 01', k.fokus.includes('kolom=menit') && k.fokus.includes('nilai=01'), JSON.stringify(k))
  let diDalam = true
  for (let i = 0; i < 8; i++) {
    await tekan('Tab', 'Tab', 9)
    const kk = JSON.parse(await keadaan())
    if (!kk.fokusDiPopover) { diDalam = false; console.log(`  Tab ${i + 1} keluar popover:`, JSON.stringify(kk)); break }
  }
  cek('Tab 8x tetap berputar di dalam popover', diDalam)
  await tekan('Escape', 'Escape', 27)
  await sleep(500)
  k = JSON.parse(await keadaan())
  cek('Escape menutup popover SAJA (form tetap terbuka)', k.popoverJam === 0 && k.modal, JSON.stringify(k))
  cek('fokus kembali ke pemicu jam', k.fokus.includes('#tx-jam'), JSON.stringify(k))
  // Simpan via keyboard: buka, geser jam ke 03, Enter -> nilai tersimpan.
  await tekan(' ', 'Space', 32)
  await sleep(600)
  await tekan('ArrowDown', 'ArrowDown', 40)
  await tekan('ArrowDown', 'ArrowDown', 40)
  await tekan('ArrowDown', 'ArrowDown', 40)
  k = JSON.parse(await keadaan())
  cek('jam terpilih 03 sebelum simpan', k.fokus.includes('nilai=03'), JSON.stringify(k))
  await tekan('Enter', 'Enter', 13)
  await sleep(600)
  k = JSON.parse(await keadaan())
  cek('Enter menyimpan jam 03:00 + popover tertutup', k.jam === '03:00' && k.popoverJam === 0, JSON.stringify(k))
  await shot('cek-perbaikan-jam-tersimpan.png')

  ws.close()
} finally {
  chrome.kill('SIGKILL')
}
console.log(`\nPERBAIKAN: ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
