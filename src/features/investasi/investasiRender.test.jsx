// Uji render panel Investasi demo (renderToString, pola render.test.jsx):
// panel + aset contoh + tombol beli render utuh sesudah edit/hapus 0044.
// Alur edit/hapus demo sendiri diuji di investasi.test.mjs (koreksiInvestasi
// pada DATA_DEMO_INVESTASI, jalur yang sama dipakai panel demo).
import { createElement as h } from 'react'
import { renderToString } from 'react-dom/server'
import InvestasiPanel from './InvestasiPanel.jsx'

const html = renderToString(h(InvestasiPanel, {
  uid: 'demo_user_001',
  akunList: [{ id: 'a1', nama: 'BCA Utama', saldo: 1000000 }],
}))
// renderToString tidak menjalankan useEffect pemuat data demo.
for (const patokan of ['Investasi', 'Beli investasi']) {
  if (!html.includes(patokan)) throw new Error(`render investasi kehilangan: ${patokan}`)
}
console.log('  ok    render panel investasi demo')
