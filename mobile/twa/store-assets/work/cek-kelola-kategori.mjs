// Verifikasi kelola kategori di aplikasi jadi (data demo) — audit 7 Des 2026.
// Alur: tab Budget -> sub-tab Kategori -> rename (propagasi ke Transaksi) ->
// duplikat ditolak -> hapus terpakai diblokir -> hapus tak terpakai hilang ->
// peringatan kamus OCR -> lebar 320px tidak luber.
// Jalankan: node mobile/twa/store-assets/work/cek-kelola-kategori.mjs
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const PROFILE = '/tmp/myduit-cek-kategori-profile'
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
  // Tombol mengandung ikon material-symbols (teks ikon menempel di
  // textContent, mis. "savingsBudget") — cocokkan ujung teks setelah
  // whitespace dihapus, bukan kesamaan persis.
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
  const tunggu = async (expr, ms = 4000) => {
    const akhir = Date.now() + ms
    while (Date.now() < akhir) {
      if (await evalJs(expr)) return true
      await sleep(200)
    }
    return false
  }
  const isiNama = async (namaBaru) => {
    const ada = await evalJs(`!!document.querySelector('.clay-sheet input')`)
    if (!ada) return false
    await evalJs(`(() => {
      const el = document.querySelector('.clay-sheet input')
      el.focus()
      el.setSelectionRange(0, el.value.length)
      return true
    })()`)
    for (const ch of namaBaru) {
      await send('Input.insertText', { text: ch })
      await sleep(60)
    }
    return true
  }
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

  // ---------- A. navigasi ke sub-tab Kategori ----------
  console.log('A. navigasi')
  cek('pindah ke tab Budget', await klikTombol('Budget'))
  await sleep(1500)
  cek('sub-tab Kategori ada', await evalJs(`[...document.querySelectorAll('button')].some((b) => b.textContent.replace(/\\s/g, '').endsWith('Kategori'))`))
  cek('buka sub-tab Kategori', await klikTombol('Kategori'))
  await sleep(1200)
  cek('sub-tab Kategori aktif (aria-pressed)', await evalJs(`[...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-pressed') === 'true' && b.textContent.replace(/\\s/g, '').endsWith('Kategori'))`))
  cek('panel tampil: tombol Tambah Kategori', await evalJs(`[...document.querySelectorAll('button')].some((b) => b.textContent.replace(/\\s/g, '').endsWith('TambahKategori'))`))
  cek('panel tampil: Makanan & Minuman', await evalJs(`document.body.innerText.includes('Makanan & Minuman')`))
  cek('panel tampil: Gaji Pokok', await evalJs(`document.body.innerText.includes('Gaji Pokok')`))

  // ---------- B. rename k1 -> Jajan Malam ----------
  console.log('B. rename')
  cek('buka edit Makanan & Minuman', await klikAria('Ubah kategori Makanan & Minuman'))
  await sleep(800)
  cek('modal edit terbuka (judul Ubah Kategori)', await evalJs(`!!document.querySelector('.clay-sheet') && document.querySelector('.clay-sheet').innerText.includes('Ubah Kategori')`))
  cek('kotak pemakaian tampil (bukan loading selamanya)', await tunggu(`!!document.querySelector('.clay-sheet') && !document.querySelector('.clay-sheet').innerText.includes('Memeriksa pemakaian')`))
  cek('pemakaian k1: Transaksi 1 · Budget 1', await evalJs(`!!document.querySelector('.clay-sheet') && document.querySelector('.clay-sheet').innerText.includes('Transaksi: 1') && document.querySelector('.clay-sheet').innerText.includes('Budget: 1')`))
  cek('ketik nama baru', await isiNama('Jajan Malam'))
  cek('nama baru terketik', await evalJs(`document.querySelector('.clay-sheet input')?.value === 'Jajan Malam'`))
  cek('simpan rename', await klikTombol('Simpan'))
  await sleep(1200)
  cek('modal tertutup setelah simpan', await evalJs(`!document.querySelector('.clay-sheet')`))
  cek('panel tampil nama baru Jajan Malam', await evalJs(`document.body.innerText.includes('Jajan Malam')`))
  cek('nama lama hilang dari panel', await evalJs(`!document.body.innerText.includes('Makanan & Minuman')`))

  // ---------- C. rename propagasi ke tab Transaksi ----------
  console.log('C. propagasi rename ke Transaksi')
  cek('pindah ke tab Transaksi', await klikTombol('Transaksi'))
  await sleep(2000)
  cek('baris tx1 tampil kategori baru Jajan Malam', await evalJs(`document.body.innerText.includes('Jajan Malam')`))
  cek('nama lama tidak ada di tab Transaksi', await evalJs(`!document.body.innerText.includes('Makanan & Minuman')`))
  cek('kembali ke tab Budget', await klikTombol('Budget'))
  await sleep(1500)
  cek('buka lagi sub-tab Kategori', await klikTombol('Kategori'))
  await sleep(1200)

  // ---------- D. duplikat ditolak ----------
  console.log('D. duplikat')
  cek('buka edit Transportasi', await klikAria('Ubah kategori Transportasi'))
  await sleep(800)
  cek('ketik nama duplikat', await isiNama('Jajan Malam'))
  cek('simpan nama duplikat', await klikTombol('Simpan'))
  await sleep(600)
  cek('error duplikat tampil', await evalJs(`document.querySelector('.clay-sheet')?.innerText.includes('Nama kategori sudah dipakai.')`))
  cek('modal tetap terbuka (tidak tersimpan)', await evalJs(`!!document.querySelector('.clay-sheet')`))
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(800)
  cek('Escape menutup modal', await evalJs(`!document.querySelector('.clay-sheet')`))

  // ---------- E. hapus kategori TERPAKAI diblokir ----------
  console.log('E. hapus terpakai diblokir')
  cek('buka hapus Jajan Malam', await klikAria('Hapus kategori Jajan Malam'))
  await sleep(800)
  cek('langkah konfirmasi tampil', await evalJs(`document.querySelector('.clay-sheet')?.innerText.includes('Yakin hapus kategori')`))
  cek('alasan masih dipakai tampil', await tunggu(`document.querySelector('.clay-sheet')?.innerText.includes('masih dipakai')`))
  cek('tombol hapus NONAKTIF saat dipakai', await evalJs(`(() => {
    const b = [...document.querySelectorAll('.clay-sheet button')].find((x) => x.textContent.trim() === 'Hapus kategori')
    return b && b.disabled
  })()`))
  await shot('cek-kelola-kategori-hapus-diblokir.png')
  // 'Batal' hanya kembali ke langkah form — tutup modal lewat tombol X.
  cek('tutup modal hapus (tombol X)', await klikAria('Tutup'))
  await sleep(800)
  cek('modal tertutup', await evalJs(`!document.querySelector('.clay-sheet')`))
  cek('kategori terpakai TIDAK hilang', await evalJs(`document.body.innerText.includes('Jajan Malam')`))

  // ---------- F. hapus kategori TAK TERPAKAI ----------
  console.log('F. hapus tak terpakai')
  cek('buka hapus Freelance & Bonus', await klikAria('Hapus kategori Freelance & Bonus'))
  await sleep(800)
  cek('keterangan aman dihapus tampil', await tunggu(`document.querySelector('.clay-sheet')?.innerText.includes('aman dihapus')`))
  cek('tombol hapus AKTIF saat tak terpakai', await evalJs(`(() => {
    const b = [...document.querySelectorAll('.clay-sheet button')].find((x) => x.textContent.trim() === 'Hapus kategori')
    return b && !b.disabled
  })()`))
  cek('konfirmasi hapus', await klikTombol('Hapus kategori'))
  await sleep(1200)
  cek('modal tertutup setelah hapus', await evalJs(`!document.querySelector('.clay-sheet')`))
  cek('Freelance & Bonus hilang dari panel', await evalJs(`!document.body.innerText.includes('Freelance & Bonus')`))

  // ---------- G. peringatan kamus OCR ----------
  console.log('G. peringatan kamus OCR')
  cek('buka edit Jajan Malam', await klikAria('Ubah kategori Jajan Malam'))
  await sleep(800)
  cek('ketik nama Makanan', await isiNama('Makanan'))
  cek('simpan rename jadi Makanan', await klikTombol('Simpan'))
  await sleep(1200)
  cek('panel tampil Makanan', await evalJs(`document.body.innerText.includes('Makanan')`))
  cek('buka lagi edit Makanan', await klikAria('Ubah kategori Makanan'))
  await sleep(800)
  cek('peringatan scan struk tampil', await evalJs(`!!document.querySelector('.clay-sheet') && document.querySelector('.clay-sheet').innerText.includes('scan struk')`))
  cek('tutup modal (tombol X)', await klikAria('Tutup'))
  await sleep(500)
  cek('modal tertutup', await evalJs(`!document.querySelector('.clay-sheet')`))
  await shot('cek-kelola-kategori.png')

  // ---------- H. lebar 320px ----------
  console.log('H. lebar 320px')
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(1000)
  const overflow = await evalJs(`document.documentElement.scrollWidth`)
  cek('tidak ada luber horizontal di 320px', overflow <= 320, JSON.stringify({ scrollWidth: overflow }))

  console.log(`\ncek-kelola-kategori: ${lulus} lulus, ${gagal} gagal`)
  if (gagal) console.log('gagal: ' + gagalNama.join(' | '))
} finally {
  chrome.kill()
}
