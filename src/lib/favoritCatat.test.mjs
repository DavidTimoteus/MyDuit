// Tes favorit Catat Cepat — penyimpanan lokal per pengguna, tanpa DOM.
import {
  MAKS_FAVORIT, hapusFavorit, kunciFavorit, muatFavorit, sanitasiFavorit, tambahFavorit,
} from './favoritCatat.js'

let lulus = 0
let gagal = 0
const cek = (nama, dapat, harap) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else {
    gagal++
    console.error(`GAGAL: ${nama}\n  dapat: ${JSON.stringify(dapat)}\n  harap: ${JSON.stringify(harap)}`)
  }
}

function storagePalsu() {
  const isi = new Map()
  return {
    getItem: (k) => (isi.has(k) ? isi.get(k) : null),
    setItem: (k, v) => isi.set(k, String(v)),
    removeItem: (k) => isi.delete(k),
    isi,
  }
}

const s = storagePalsu()
cek('awal kosong', muatFavorit('u1', s), [])
cek('tambah ok', tambahFavorit('u1', 'kopi 15rb gopay', s), { ok: true, daftar: ['kopi 15rb gopay'] })
cek('muat ulang', muatFavorit('u1', s), ['kopi 15rb gopay'])
cek('kunci per pengguna', [...s.isi.keys()], [kunciFavorit('u1')])
cek('pengguna lain tidak melihat', muatFavorit('u2', s), [])
tambahFavorit('u2', 'gaji 12jt bca', s)
cek('isolasi antar pengguna', [muatFavorit('u1', s), muatFavorit('u2', s)],
  [['kopi 15rb gopay'], ['gaji 12jt bca']])
cek('duplikat beda kapital ditolak', tambahFavorit('u1', 'KOPI 15RB GOPAY', s).alasan, 'duplikat')
cek('kosong ditolak', tambahFavorit('u1', '   ', s).alasan, 'kosong')
cek('tanpa uid kosong', [muatFavorit('', s), tambahFavorit('', 'kopi 15rb', s).ok], [[], false])

// Sanitasi: tag/kontrol/spasi liar dibuang, panjang dibatasi.
cek('sanitasi tag', sanitasiFavorit('<b>kopi</b>  15rb'), 'kopi 15rb')
cek('sanitasi kontrol', sanitasiFavorit('kopi\u0000\u001f15rb'), 'kopi 15rb')
cek('sanitasi panjang', sanitasiFavorit('a'.repeat(300)).length, 200)
cek('tambah tersanitasi', tambahFavorit('u1', '  makan   20rb <i>dompet</i> ', s).daftar,
  ['kopi 15rb gopay', 'makan 20rb dompet'])

// Batas jumlah.
const s2 = storagePalsu()
for (let i = 0; i < MAKS_FAVORIT; i++) tambahFavorit('u1', `item ${i} 10rb`, s2)
cek('penuh di batas', muatFavorit('u1', s2).length, MAKS_FAVORIT)
cek('lebih dari batas ditolak', tambahFavorit('u1', 'item ekstra 10rb', s2).alasan, 'penuh')

// Hapus.
cek('hapus ada', hapusFavorit('u1', 'kopi 15rb gopay', s), { ok: true, daftar: ['makan 20rb dompet'] })
cek('hapus tidak ada', hapusFavorit('u1', 'tidak ada', s).ok, false)
cek('hapus tidak menyentuh pengguna lain', muatFavorit('u2', s), ['gaji 12jt bca'])

// Data rusak di storage tidak meledak.
const s3 = storagePalsu()
s3.setItem(kunciFavorit('u1'), '{rusak')
cek('json rusak jadi kosong', muatFavorit('u1', s3), [])
s3.setItem(kunciFavorit('u1'), JSON.stringify(['kopi 15rb', 42, null, 'KOPI 15RB', '']))
cek('isi campur dibersihkan+dedup', muatFavorit('u1', s3), ['kopi 15rb', '42'])
const sGagal = { getItem: () => null, setItem: () => { throw new Error('penuh') } }
cek('storage gagal dilaporkan', tambahFavorit('u1', 'kopi 15rb', sGagal).alasan, 'gagal')

console.log(`favoritCatat: ${lulus} lulus, ${gagal} gagal`)
if (gagal) process.exit(1)
