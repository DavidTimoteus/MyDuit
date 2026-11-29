// Verifikasi visual kartu "Cek pengeluaran kata kunci" (StatistikView)
// dari app ASLI (build dist/, mode demo) via CDP — bukan tiruan.
// Jalankan: node cek-kata-kunci.mjs  (server lokal 127.0.0.1:8932 harus jalan)
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-kata-kunci-profile'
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
  '--window-size=1080,1920',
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
  // Ketik ke input React: setter asli + event input (assignment biasa
  // tidak memicu onChange pada input terkontrol).
  const ketik = (kata) => evalJs(`(() => {
    const el = document.querySelector('#cek-kata-kunci')
    if (!el) return 'INPUT TIDAK KETEMU'
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(el, ${JSON.stringify(kata)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return 'ketik ' + ${JSON.stringify(kata)}
  })()`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 540, height: 960, deviceScaleFactor: 2, mobile: true })
  await sleep(1500)
  await evalJs(`localStorage.setItem('myduit:mock_user','1'); localStorage.setItem('myduit:bahasa','id'); localStorage.setItem('myduit:negara','ID'); 'ok'`)
  await send('Page.reload', { ignoreCache: true })
  await sleep(6000)
  const klik = await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().includes('Statistik')); if(!b) return 'TIDAK KETEMU'; b.click(); return 'klik Statistik'; })()`)
  console.log('Statistik ->', klik)
  await sleep(4000)

  // Kartu ada (judul + input + petunjuk).
  const adaKartu = await evalJs(`JSON.stringify({
    judul: document.body.innerText.includes('Cek Pengeluaran Kata Kunci'),
    input: !!document.querySelector('#cek-kata-kunci'),
    petunjuk: document.body.innerText.includes('Ketik kata kunci untuk melihat totalnya.'),
    chipSemua: document.body.innerText.includes('Semua rekening'),
  })`)
  console.log('KARTU:', adaKartu)
  const k = JSON.parse(adaKartu)
  cek('judul kartu tampil', k.judul)
  cek('input kata kunci ada', k.input)
  cek('petunjuk tampil', k.petunjuk)
  cek('chip Semua rekening tampil', k.chipSemua)

  // "ayam" -> tx1 Rp75.000, 1 transaksi, rata-rata Rp75.000.
  console.log(await ketik('ayam'))
  await sleep(1200)
  const ayam = await evalJs(`(() => {
    const kartu = document.querySelector('#cek-kata-kunci').closest('.clay-card') || document.body
    const teks = kartu.innerText
    return JSON.stringify({
      total: teks.includes('Rp 75.000'),
      ringkasan: teks.includes('1 transaksi') && teks.includes('rata-rata Rp 75.000'),
      item: teks.includes('Makan siang ayam geprek'),
      perRekeningDisembunyikan: !teks.includes('Per rekening'),
    })
  })()`)
  console.log('AYAM:', ayam)
  const a = JSON.parse(ayam)
  cek('total Rp75.000 tampil', a.total)
  cek('ringkasan 1 transaksi + rata-rata tampil', a.ringkasan)
  cek('transaksi cocok terdaftar', a.item)
  cek('per-rekening disembunyikan (hanya 1 rekening)', a.perRekeningDisembunyikan)
  await evalJs(`document.querySelector('#cek-kata-kunci').scrollIntoView({ block: 'center' })`)
  await sleep(600)
  await shot('cek-kata-kunci-ayam.png')

  // "kopi" -> tidak ada di data demo: state tidak cocok tampil.
  console.log(await ketik('kopi'))
  await sleep(1200)
  const kopi = await evalJs(`document.body.innerText.includes('Tidak ada pengeluaran dengan kata')`)
  cek('state tidak cocok tampil untuk "kopi"', kopi === true)
  await shot('cek-kata-kunci-kopi.png')

  // "gopay" -> hanya ada di "Top up GoPay" yang jenisnya pindah saldo:
  // harus TIDAK terhitung (bukan pengeluaran).
  console.log(await ketik('gopay'))
  await sleep(1200)
  const gopay = await evalJs(`(() => {
    const kartu = document.querySelector('#cek-kata-kunci').closest('.clay-card') || document.body
    return JSON.stringify({
      tidakCocok: kartu.innerText.includes('Tidak ada pengeluaran dengan kata'),
      topUpTidakTerdaftar: !kartu.innerText.includes('Top up GoPay'),
    })
  })()`)
  console.log('GOPAY:', gopay)
  const g = JSON.parse(gopay)
  cek('pindah saldo tidak terhitung ("gopay")', g.tidakCocok)
  cek('"Top up GoPay" tidak masuk daftar cocok', g.topUpTidakTerdaftar)

  ws.close()
} finally {
  chrome.kill('SIGKILL')
}
console.log(galat.length ? `\nGAGAL: ${galat.join(' | ')}` : '\nSELESAI: semua cek visual lolos')
if (galat.length) process.exit(1)
