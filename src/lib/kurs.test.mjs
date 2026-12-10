// Uji unit engine Money Changer (kurs live, cross-rate, round-trip, & input desimal).
// Jalankan: node src/lib/kurs.test.mjs
import assert from 'node:assert/strict'

// Mock minimal window + localStorage sebelum mengimpor format.js / kurs.js
const _store = {}
const lsMock = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(_store, k) ? _store[k] : null),
  setItem: (k, v) => { _store[k] = String(v) },
  removeItem: (k) => { delete _store[k] },
}
globalThis.localStorage = lsMock
globalThis.CustomEvent = function CustomEvent(type, init) {
  return { type, detail: init?.detail }
}
globalThis.window = {
  localStorage: lsMock,
  dispatchEvent: () => true,
  CustomEvent: globalThis.CustomEvent,
}

const kurs = await import('./kurs.js')
const fmt = await import('./format.js')

let lulus = 0
function cek(nama, fn) {
  fn()
  lulus++
}

// 1. Cross-rate dasar & desimal mata uang
cek('desimalMataUang: 0 utk IDR/JPY/VND/KRW, 2 utk USD/SGD/EUR', () => {
  assert.equal(kurs.desimalMataUang('IDR'), 0)
  assert.equal(kurs.desimalMataUang('JPY'), 0)
  assert.equal(kurs.desimalMataUang('VND'), 0)
  assert.equal(kurs.desimalMataUang('KRW'), 0)
  assert.equal(kurs.desimalMataUang('USD'), 2)
  assert.equal(kurs.desimalMataUang('SGD'), 2)
  assert.equal(kurs.desimalMataUang('EUR'), 2)
})

cek('konversiNilai cross-rate IDR -> USD -> IDR dan USD -> EUR akurat', () => {
  kurs._resetCacheKursUntukUji()
  const cadIdr = kurs.KURS_CADANGAN_USD.IDR
  assert.equal(kurs.ambilRasioKurs('IDR', 'IDR'), 1)
  assert.ok(Math.abs(kurs.konversiNilai(cadIdr, 'IDR', 'USD') - 1) < 1e-9)
  assert.ok(Math.abs(kurs.konversiNilai(1, 'USD', 'SGD') - kurs.KURS_CADANGAN_USD.SGD) < 1e-9)
  assert.ok(Math.abs(kurs.konversiNilai(cadIdr, 'IDR', 'JPY') - kurs.KURS_CADANGAN_USD.JPY) < 1e-9)
  assert.ok(Math.abs(kurs.konversiNilai(100, 'USD', 'EUR') - 100 * kurs.KURS_CADANGAN_USD.EUR) < 1e-9)
})

// 2. Prioritas fetch live & fallback provider
{
  const fetchAsli = globalThis.fetch
  try {
    kurs._resetCacheKursUntukUji()
    delete _store['myduit:kurs_cache']

    // Primer Coinbase + open.er-api.com gagal -> fallback ke currency-api jsDelivr
    let dipanggil = []
    globalThis.fetch = async (url) => {
      const s = String(url)
      dipanggil.push(s)
      if (['api.coinbase.com', 'open.er-api.com'].includes(new URL(s).hostname)) {
        return { ok: false, status: 503 }
      }
      if (s.includes('currency-api')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ date: new Date().toISOString().slice(0, 10), usd: { idr: 18250, sgd: 1.35, eur: 0.91, vnd: 25690 } }),
        }
      }
      return { ok: false, status: 404 }
    }

    const res = await kurs.segarkanKursGlobal({ paksa: true })
    assert.equal(res.updated, true)
    assert.equal(res.isFallback, false)
    assert.equal(res.source, 'currency-api (jsDelivr)')
    assert.equal(res.rates.IDR, 18250)
    assert.equal(res.rates.VND, 25690)
    assert.equal(res.frekuensi, 'harian')
    assert.ok(res.sourceUpdatedAt > 0)
    assert.equal(new URL(dipanggil[0]).hostname, 'api.coinbase.com')
    assert.ok(dipanggil.some((u) => new URL(u).hostname === 'open.er-api.com'))
    assert.ok(dipanggil.some((u) => u.includes('currency-api')))
    lulus++
  } finally {
    globalThis.fetch = fetchAsli
  }
}

// 3. Round-trip lossless Money Changer & sanitasi ketik sen (10.50 USD != 1050)
cek('Money Changer formatRupiah + sanitizeKetikNominal + round-trip USD <-> IDR', () => {
  kurs.simpanBasisMataUang('IDR')
  fmt.simpanNegaraManual('US')

  // Dengan kurs IDR=18250 per USD: 182500 IDR == US$10
  assert.equal(fmt.formatRupiah(182500), 'US$10')
  assert.equal(fmt.formatRupiah(18250), 'US$1')
  assert.equal(fmt.formatInputTampil(182500), '10')

  // Input sen 10.50 USD harus tidak terkorupsi jadi 1050
  assert.equal(fmt.sanitizeKetikNominal('10.'), '10.')
  assert.equal(fmt.sanitizeKetikNominal('10.05'), '10.05')
  assert.equal(fmt.sanitizeKetikNominal('1000.50'), '1,000.50')
  assert.equal(fmt.sanitizeKetikNominal('1,23'), '123') // Backspace aman dari 1,234
  assert.equal(fmt.parseInputTampil('10.50'), 10.5)

  // Konversi balik ke basis IDR: 10.5 * 18250 = 191625
  const masukIdr = fmt.konversiKeBasis(fmt.parseInputTampil('10.50'))
  assert.equal(masukIdr, 191625)

  // Kembali ke Indonesia -> tepat Rp191.625
  fmt.simpanNegaraManual('ID')
  assert.equal(fmt.formatRupiah(masukIdr), 'Rp191.625')
  assert.equal(fmt.formatInputTampil(masukIdr), '191.625')
})

// 4. Snapshot kurs historis (1 USD = 18000 hari ini, besok menguat jadi 15000):
//    transaksi lama tetap memakai kurs historis 18000, transaksi baru mengikuti 15000.
{
  const fetchAsli = globalThis.fetch
  try {
    kurs._resetCacheKursUntukUji()
    delete _store['myduit:kurs_cache']
    kurs.simpanBasisMataUang('IDR', { terkunci: true })
    assert.deepEqual(kurs.bacaStatusBasis(), { basis: 'IDR', terkunci: true })

    // Hari ini: 1 USD = 18000 IDR
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { currency: 'USD', rates: { USD: '1', IDR: '18000', SGD: '1.35', EUR: '0.92' } } }),
    })
    await kurs.segarkanKursGlobal({ paksa: true })
    const snapHari1 = kurs.buatSnapshotKurs('IDR', '2026-11-13')

    // Besok: IDR menguat 1 USD = 15000 IDR
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { currency: 'USD', rates: { USD: '1', IDR: '15000', SGD: '1.32', EUR: '0.90' } } }),
    })
    await kurs.segarkanKursGlobal({ paksa: true })
    const snapHari2 = kurs.buatSnapshotKurs('IDR', '2026-11-14')

    fmt.simpanNegaraManual('US')
    // Transaksi lama 18000 IDR tetap US$1 (kurs historis 18000), bukan US$1.20!
    assert.equal(fmt.formatRupiah(18000, { kursSnapshot: snapHari1 }), 'US$1')
    assert.equal(fmt.formatInputTampil(18000, { kursSnapshot: snapHari1 }), '1')
    // Transaksi baru 15000 IDR tampil US$1 sesuai kurs hari ke-2 (15000)
    assert.equal(fmt.formatRupiah(15000, { kursSnapshot: snapHari2 }), 'US$1')
    // Saldo tanpa snapshot (live spot): 18000 IDR di hari ke-2 bernilai US$1.2
    assert.equal(fmt.formatRupiah(18000), 'US$1.2')

    // Sanitasi snapshot menolak payload korup & menerima payload valid
    assert.equal(kurs.sanitasiKursSnapshot(null), null)
    assert.equal(kurs.sanitasiKursSnapshot({ basis: 'INVALID', usdKe: { IDR: 16000 } }), null)
    assert.equal(kurs.sanitasiKursSnapshot(snapHari1)?.usdKe?.IDR, 18000)

    // Reset ke mode provisional
    kurs.resetBasisMataUang()
    assert.deepEqual(kurs.bacaStatusBasis(), { basis: null, terkunci: false })
    lulus++
  } finally {
    globalThis.fetch = fetchAsli
  }
}

// 5. Whitelist mata uang & tanpa rasio diam-diam = 1 (F04/F05 audit 25 Nov 2026)
//    CLP/ISK sempat diterima sebagai basis padahal tidak ada kursnya, lalu
//    ambilRasioKurs mengembalikan 1 diam-diam (CLP 95.000 tampil "US$ 95.000").
cek('mataUangDidukung: CLP/BRL/MXN/ZAR didukung, XXX tidak', () => {
  kurs._resetCacheKursUntukUji()
  delete _store['myduit:kurs_cache']
  assert.equal(kurs.mataUangDidukung('CLP'), true)
  assert.equal(kurs.mataUangDidukung('BRL'), true)
  assert.equal(kurs.mataUangDidukung('MXN'), true)
  assert.equal(kurs.mataUangDidukung('ZAR'), true)
  assert.equal(kurs.mataUangDidukung('IDR'), true)
  assert.equal(kurs.mataUangDidukung('XXX'), false)
  assert.equal(kurs.mataUangDidukung(''), false)
  assert.equal(kurs.mataUangDidukung('idr'), true)
})
cek('ambilRasioKurs kode tak dikenal = NaN, bukan 1', () => {
  kurs._resetCacheKursUntukUji()
  delete _store['myduit:kurs_cache']
  assert.ok(Number.isNaN(kurs.ambilRasioKurs('XXX', 'USD')))
  assert.ok(Number.isNaN(kurs.ambilRasioKurs('USD', 'XXX')))
  assert.ok(Number.isNaN(kurs.konversiNilai(100, 'XXX', 'USD')))
})
cek('CLP 95.000 ~ US$ 100 (bukan US$ 95.000)', () => {
  kurs._resetCacheKursUntukUji()
  delete _store['myduit:kurs_cache']
  const rasio = kurs.ambilRasioKurs('CLP', 'USD')
  assert.ok(Math.abs(rasio - 1 / 950) < 1e-9, `rasio CLP->USD ${rasio}`)
  assert.ok(Math.abs(kurs.konversiNilai(95000, 'CLP', 'USD') - 100) < 1e-9)
})
cek('simpanBasisMataUang menolak kode tanpa kurs', () => {
  kurs._resetCacheKursUntukUji()
  delete _store['myduit:kurs_cache']
  kurs.simpanBasisMataUang('IDR', { terkunci: true })
  assert.equal(kurs.simpanBasisMataUang('XXX'), null)
  assert.equal(kurs.bacaBasisMataUang(), 'IDR')
  assert.equal(kurs.simpanBasisMataUang('CLP'), 'CLP')
  kurs.simpanBasisMataUang('IDR', { terkunci: true })
})

// 6. R-02 re-audit: parseAngkaEksternal menjaga sen (bukan Math.round ke bulat).
cek('R-02: parseAngkaEksternal menjaga sen', () => {
  assert.equal(fmt.parseAngkaEksternal('12.50'), 12.5)
  assert.equal(fmt.parseAngkaEksternal('10,50'), 10.5)
  assert.equal(fmt.parseAngkaEksternal('0.50'), 0.5)
  assert.equal(fmt.parseAngkaEksternal('50.000,50'), 50000.5)
  assert.equal(fmt.parseAngkaEksternal('1.234.567,89'), 1234567.89)
  assert.equal(fmt.parseAngkaEksternal(12.5), 12.5)
  assert.equal(fmt.parseAngkaEksternal('12.500'), 12500) // ribuan tetap bulat
})

// 7. R-03 re-audit: parseInputTampil lintas-locale tidak 100x.
cek('R-03: parseInputTampil lintas-locale', () => {
  kurs.simpanBasisMataUang('IDR')
  fmt.simpanNegaraManual('EU') // de-DE, EUR, pemisah desimal ','
  assert.equal(fmt.parseInputTampil('10,50'), 10.5)
  assert.equal(fmt.parseInputTampil('10.50'), 10.5) // gaya lain tetap dibaca sebagai desimal
  assert.equal(fmt.parseInputTampil('1.234,56'), 1234.56)
  assert.equal(fmt.parseInputTampil('1.234'), 1234) // '.' = ribuan di de-DE
  fmt.simpanNegaraManual('US') // en-US, USD, pemisah desimal '.'
  assert.equal(fmt.parseInputTampil('10,50'), 10.5)
  assert.equal(fmt.parseInputTampil('1,234.56'), 1234.56)
  assert.equal(fmt.parseInputTampil('1,234'), 1234) // ',' = ribuan di en-US
  assert.equal(fmt.parseInputTampil('10.50'), 10.5)
  fmt.simpanNegaraManual('ID')
})

// 8. R-04 re-audit: edit tanpa ubah angka tidak mengubah jumlah basis.
cek('R-04: jumlahSimpanDariTampil pakai jumlah basis asli bila tampil tak berubah', () => {
  kurs.simpanBasisMataUang('IDR')
  fmt.simpanNegaraManual('US')
  // Kurs 16800: Rp100.000 tampil "5.95"; simpan tanpa ubah angka harus tetap 100000.
  const snap = { basis: 'IDR', usdKe: { IDR: 16800, USD: 1 }, tanggal: '2026-11-25', sumber: 'test' }
  const tampilAwal = fmt.formatInputTampil(100000, { kursSnapshot: snap })
  assert.equal(tampilAwal, '5.95')
  assert.equal(
    fmt.jumlahSimpanDariTampil(tampilAwal, { mode: 'edit', jumlahBasisAsli: 100000, teksAwalTampil: tampilAwal, kursSnapshot: snap }),
    100000,
  )
  assert.equal(
    fmt.jumlahSimpanDariTampil('6', { mode: 'edit', jumlahBasisAsli: 100000, teksAwalTampil: tampilAwal, kursSnapshot: snap }),
    100800,
  )
  // Mode baru/salin tetap konversi biasa (tidak ada jumlah basis asli yang dipertahankan).
  assert.equal(
    fmt.jumlahSimpanDariTampil('5.95', { mode: 'baru', jumlahBasisAsli: 100000, teksAwalTampil: tampilAwal, kursSnapshot: snap }),
    99960,
  )
  fmt.simpanNegaraManual('ID')
})

// Primer intraday Coinbase + timestamp basi ditolak + TTL segar
{
  const fetchAsli = globalThis.fetch
  try {
    kurs._resetCacheKursUntukUji(); delete _store['myduit:kurs_cache']
    let n = 0
    globalThis.fetch = async (url) => { n++; return { ok: true, status: 200, json: async () => ({ data: { currency: 'USD', rates: { IDR: '18384.24', SGD: '1.30', EUR: '0.92' } } }) } }
    const res = await kurs.segarkanKursGlobal({ paksa: true })
    assert.equal(res.source, 'Coinbase'); assert.equal(res.frekuensi, 'intraday')
    assert.equal(res.rates.IDR, 18384.24); assert.equal(res.sourceUpdatedAt, 0)
    const lagi = await kurs.segarkanKursGlobal() // dalam TTL 5 menit: tanpa fetch baru
    assert.equal(lagi.reason, 'fresh'); assert.equal(n, 1)
    // Coinbase gagal + open.er basi (>7 hari) -> currency-api tanggal hari ini menang
    kurs._resetCacheKursUntukUji(); delete _store['myduit:kurs_cache']
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (new URL(u).hostname === 'api.coinbase.com') return { ok: false, status: 503 }
      if (new URL(u).hostname === 'open.er-api.com') return { ok: true, status: 200, json: async () => ({ time_last_update_unix: Math.floor(Date.now()/1000) - 30*86400, rates: { IDR: 1, SGD: 1.3, EUR: 0.9 } }) }
      return { ok: true, status: 200, json: async () => ({ date: new Date().toISOString().slice(0,10), usd: { idr: 18300, sgd: 1.3, eur: 0.92 } }) }
    }
    const res2 = await kurs.segarkanKursGlobal({ paksa: true })
    assert.equal(res2.source, 'currency-api (jsDelivr)'); assert.equal(res2.rates.IDR, 18300)
    lulus++
  } finally { globalThis.fetch = fetchAsli }
}

// Reset bersih
kurs.resetBasisMataUang()
fmt.simpanNegaraManual('')
console.log(`kurs.test: OK (${lulus} kasus lulus)`)
