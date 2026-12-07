// Ukur geometri tombol konfirmasi hapus kategori vs tombol Simpan (btn-lg).
// Jalankan: node mobile/twa/store-assets/work/cek-tombol-hapus-kategori.mjs
// Sebelum perbaikan: tombol konfirmasi tanpa btn-lg -> gepeng (tinggi ~teks saja).
// Sesudah: btn-lg -> tinggi 48px, sama seperti Simpan; teks muat di 320px.
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-tombol-profile'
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
  // Ukur satu tombol di dalam .clay-sheet berdasarkan ujung teksnya
  // (tombol bisa mengandung teks ikon material-symbols, mis. "saveSimpan").
  const ukur = async (teks) => evalJs(`(() => {
    const kunci = ${JSON.stringify(teks)}.replace(/\\s/g, '')
    const b = [...document.querySelectorAll('.clay-sheet button')].find((x) => x.textContent.replace(/\\s/g, '').endsWith(kunci))
    if (!b) return null
    const r = b.getBoundingClientRect()
    const cs = getComputedStyle(b)
    return { w: Math.round(r.width), h: Math.round(r.height), pt: cs.paddingTop, pb: cs.paddingBottom, fs: cs.fontSize, lh: cs.lineHeight, cls: b.className, scrollW: b.scrollWidth, clientW: b.clientWidth }
  })()`)
  const bukaKonfirmHapus = async () => {
    await klikAria('Hapus kategori Makanan & Minuman')
    await sleep(900)
    return evalJs(`document.querySelector('.clay-sheet')?.innerText.includes('Yakin hapus kategori')`)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1200)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)

  console.log('A. navigasi ke sub-tab Kategori')
  cek('pindah ke tab Budget', await klikTombol('Budget'))
  await sleep(1500)
  cek('buka sub-tab Kategori', await klikTombol('Kategori'))
  await sleep(1200)

  console.log('B. ukur tombol konfirmasi hapus (390px)')
  cek('langkah konfirmasi tampil', await bukaKonfirmHapus())
  const batal = await ukur('Batal')
  const hapus = await ukur('Hapus kategori')
  console.log('  Batal: ' + JSON.stringify(batal))
  console.log('  Hapus: ' + JSON.stringify(hapus))
  cek('tombol Batal tinggi 48px (btn-lg)', batal && batal.h === 48, JSON.stringify(batal && batal.h))
  cek('tombol Hapus tinggi 48px (btn-lg)', hapus && hapus.h === 48, JSON.stringify(hapus && hapus.h))
  cek('teks Hapus kategori tidak terpotong', hapus && hapus.scrollW <= hapus.clientW, JSON.stringify(hapus && [hapus.scrollW, hapus.clientW]))
  await shot('cek-tombol-hapus-kategori.png')
  cek('tutup modal (tombol X)', await klikAria('Tutup'))
  await sleep(800)

  console.log('C. pembanding: tombol Simpan di langkah form (390px)')
  cek('buka edit Makanan & Minuman', await klikAria('Ubah kategori Makanan & Minuman'))
  await sleep(800)
  const simpan = await ukur('Simpan')
  console.log('  Simpan: ' + JSON.stringify(simpan))
  cek('tombol Simpan tinggi 48px (btn-lg)', simpan && simpan.h === 48, JSON.stringify(simpan && simpan.h))
  cek('tutup modal (tombol X)', await klikAria('Tutup'))
  await sleep(500)

  console.log('D. lebar 320px — tombol konfirmasi tetap muat')
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1000)
  cek('langkah konfirmasi tampil (320px)', await bukaKonfirmHapus())
  const hapus320 = await ukur('Hapus kategori')
  const batal320 = await ukur('Batal')
  console.log('  Hapus 320: ' + JSON.stringify(hapus320))
  console.log('  Batal 320: ' + JSON.stringify(batal320))
  cek('tombol Hapus tinggi 48px di 320px', hapus320 && hapus320.h === 48, JSON.stringify(hapus320 && hapus320.h))
  cek('teks Hapus kategori tidak terpotong di 320px', hapus320 && hapus320.scrollW <= hapus320.clientW, JSON.stringify(hapus320 && [hapus320.scrollW, hapus320.clientW]))
  cek('tidak ada luber horizontal di 320px', await evalJs(`document.documentElement.scrollWidth`) <= 320)

  console.log(`\ncek-tombol-hapus-kategori: ${lulus} lulus, ${gagal} gagal`)
  if (gagal) console.log('gagal: ' + gagalNama.join(' | '))
} finally {
  chrome.kill()
}
