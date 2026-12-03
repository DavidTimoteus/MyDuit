// Verifikasi kerapian label Tanggal/Jam (pengukuran, bukan mata):
// - kedua label satu garis (top sama) + ukuran font sama (11px)
// - kedua field satu garis (top sama)
// - teks tanggal tidak terpotong (320/390px)
// - sama untuk modal Pindah Saldo
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-rapi-tanggal-jam-profile'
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
  // Ukur sepasang label+field di dalam dialog yang sedang terbuka,
  // dicari dari teks labelnya supaya berlaku untuk kedua modal.
  const ukur = (lebar) => evalJs(`(() => {
    const dialog = document.querySelector('[role="dialog"]')
    if (!dialog) return 'TIDAK ADA DIALOG'
    const label = (teks) => [...dialog.querySelectorAll('label')].find((l) => l.innerText.trim() === teks)
    const lt = label('Tanggal')
    const lj = label('Jam')
    if (!lt || !lj) return 'LABEL TIDAK KETEMU'
    const rt = lt.getBoundingClientRect()
    const rj = lj.getBoundingClientRect()
    const barisField = lt.parentElement?.nextElementSibling
    const fields = barisField ? [...barisField.querySelectorAll('.clay-input')] : []
    const ft = fields[0]?.getBoundingClientRect()
    const fj = fields[1]?.getBoundingClientRect()
    const alt = dialog.querySelector('.clay-date-picker-field')
    return JSON.stringify({
      lebar: ${lebar},
      labelTopSama: Math.abs(rt.top - rj.top) < 1,
      labelTopTanggal: Math.round(rt.top), labelTopJam: Math.round(rj.top),
      fontTanggal: getComputedStyle(lt).fontSize, fontJam: getComputedStyle(lj).fontSize,
      fieldTopSama: ft && fj ? Math.abs(ft.top - fj.top) < 1 : null,
      fieldTopTanggal: ft ? Math.round(ft.top) : null, fieldTopJam: fj ? Math.round(fj.top) : null,
      tglTerpotong: alt ? alt.scrollWidth > alt.clientWidth : null,
    })
  })()`)
  const bukaForm = async () => {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 3 })
    await sleep(1200)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1200)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)

  console.log('Form transaksi (390px)')
  await bukaForm()
  let u = JSON.parse(await ukur(390))
  cek('label Tanggal & Jam satu garis', u.labelTopSama, JSON.stringify(u))
  cek('font kedua label sama (11px)', u.fontTanggal === '11px' && u.fontJam === '11px', JSON.stringify(u))
  cek('field tanggal & jam satu garis', u.fieldTopSama, JSON.stringify(u))
  cek('teks tanggal tidak terpotong', u.tglTerpotong === false, JSON.stringify(u))
  await shot('cek-rapi-form.png')

  console.log('Form transaksi (320px)')
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 800, deviceScaleFactor: 2, mobile: true })
  await sleep(900)
  u = JSON.parse(await ukur(320))
  cek('label satu garis di 320px', u.labelTopSama, JSON.stringify(u))
  cek('field satu garis di 320px', u.fieldTopSama, JSON.stringify(u))
  cek('teks tanggal tidak terpotong di 320px', u.tglTerpotong === false, JSON.stringify(u))
  await shot('cek-rapi-form-320.png')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(600)

  console.log('Modal pindah saldo (390px)')
  await evalJs(`document.querySelector('[role="dialog"] [aria-label="Tutup"]')?.click() || document.querySelector('[role="dialog"] button')?.click()`)
  await sleep(500)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(600)
  await evalJs(`window.dispatchEvent(new CustomEvent('myduit:aksi-cepat', { detail: { type: 'pindah-saldo' } })); 'pindah-saldo dibuka'`)
  await sleep(1200)
  u = JSON.parse(await ukur(390))
  cek('label Tanggal & Jam satu garis (pindah saldo)', u.labelTopSama, JSON.stringify(u))
  cek('font kedua label sama 11px (pindah saldo)', u.fontTanggal === '11px' && u.fontJam === '11px', JSON.stringify(u))
  cek('field satu garis (pindah saldo)', u.fieldTopSama, JSON.stringify(u))
  cek('teks tanggal tidak terpotong (pindah saldo)', u.tglTerpotong === false, JSON.stringify(u))
  await shot('cek-rapi-pindah-saldo.png')

  ws.close()
} finally {
  chrome.kill('SIGKILL')
}
console.log(`\nKERAPIAN: ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
