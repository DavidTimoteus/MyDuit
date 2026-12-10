// Regresi kelas bug UI 10 Des 2026: kalkulator 2 kolom menjulang, teks tombol
// meluber, modal tanpa batas tinggi terpotong di layar pendek.
import { readFileSync } from 'node:fs'
const baca = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
let gagal = 0
const cek = (nama, ok) => { console.log(`${ok ? 'ok' : 'GAGAL'} - ${nama}`); if (!ok) gagal++ }

const form = baca('../features/transaksi/FormTransaksiModal.jsx')
cek('kalkulator nominal grid 4 kolom', form.includes('grid grid-cols-4 gap-1.5'))
cek('tombol Terapkan kalkulator span 2', /col-span-2 flex h-9[^"]*Terapkan|Terapkan/.test(form) && form.includes('col-span-2 flex h-9'))

const utang = baca('../features/utang/UtangModals.jsx')
cek('tombol pintasan pelunasan tanpa nominal duplikat', !utang.includes('({formatRupiah(utang.sisa'))
cek('modal bayar/terima bisa gulir di layar pendek', utang.includes('max-h-[92dvh]') && utang.includes('overflow-y-auto'))

for (const f of ['FormBudgetModal', 'FormKategoriModal', 'FormRekeningModal']) {
  const isi = baca(`../features/budget/${f}.jsx`)
  cek(`${f} bisa gulir di layar pendek`, isi.includes('max-h-[92dvh]') && isi.includes('overflow-y-auto'))
}

const css = baca('./index.css')
cek('segmented kecil tidak meluber di 320px', /@media \(max-width: 380px\)[^}]*\.clay-segment-item/.test(css))

const clay = baca('../components/clay-ui.jsx')
cek('tombol kalender target sentuh >=24px', clay.includes('h-6 w-6 shrink-0'))

const backup = baca('../features/backup/BackupModal.jsx')
cek('judul zona bahaya terbaca (text-sm)', backup.includes('text-sm font-extrabold text-red-700'))

cek('label nav bawah mengecil di 320px (EN Transactions)', css.includes('.nav-item > span:nth-child(2)'))
cek('field tanggal muat di grid form', clay.includes('text-[13px] tabular-nums'))
const jam = baca('../components/ClayTimeInput.jsx')
cek('tombol jam target sentuh >=24px', jam.includes('flex h-6 w-6 shrink-0'))

cek('ikon ligatur kebal text-transform induk', /\.material-symbols-outlined \{[^}]*text-transform: none/.test(css))
cek('badge utang kontras AA teks kecil', css.includes('linear-gradient(135deg, #9a3412, #c2410c)'))
const shell = baca('../components/Shell.jsx')
cek('chip nama rekening panjang terpotong rapi', shell.includes('max-w-[46vw]') && shell.includes('truncate text-sm leading-none'))
const row = baca('../features/transaksi/TransaksiRow.jsx')
cek('nama kategori panjang tidak mendorong kartu, tanggal utuh', row.includes('shrink-0 whitespace-nowrap font-medium') && row.includes('min-w-0 truncate'))
const pindah = baca('../features/transaksi/ModalPindahSaldo.jsx')
cek('tanda wajib kontras AA', !pindah.includes('text-red-500') && pindah.includes('text-red-700'))

const auth = baca('../components/AuthScreen.jsx')
cek('login memakai ikon dompet sama dengan splash/manifest', auth.includes('src="/favicon.svg"') && !auth.includes('clay-hero text-4xl'))
cek('login dvh + fokus terlihat', auth.includes('min-h-dvh') && auth.includes('focus-visible:outline'))
const vite = baca('../../vite.config.js')
cek('splash Android selaras latar app', vite.includes("background_color: '#E5E5E5'") && vite.includes("theme_color: '#E5E5E5'"))
cek('teks splash kontras AA di latar terang', css.includes('.splash-tagline') && !css.includes('color: #e2e8f0'))

cek('tanpa glow/ring fokus biru di seluruh app', !/1d4ed8|rgba\(29, 78, 216/i.test(css) && css.includes('outline: 2px solid #1E6B48'))
cek('checkbox fokus mouse tanpa outline nempel', css.includes('input:focus:not([type="checkbox"]):not([type="radio"])'))
cek('checkbox neumorphic bukan native accent', css.includes('input[type="checkbox"]:checked') && css.includes('input[type="checkbox"]:active'))
cek('ikon rekening dompet wallet', shell.includes('icon: "wallet"'))
const utangMobile = baca('../features/utang/UtangMobile.jsx')
cek('cicilan tampil sisa persen lunas', utangMobile.includes("sisa_persen_lunas"))
cek('tanpa efek tekan datar active:bg', !utangMobile.includes('active:bg-'))

const rekeningPanel = baca('../features/budget/RekeningPanel.jsx')
cek('tambah rekening web hanya saat panel kanan absen (<xl)', rekeningPanel.includes('hidden justify-end md:flex xl:hidden'))
cek('drag urutan FLIP halus + reduced-motion', rekeningPanel.includes('li.animate(') && rekeningPanel.includes('prefers-reduced-motion'))
const previewSaldo = baca('../components/PreviewSaldo.jsx')
cek('preview saldo fokus sisa, hitungan baris kecil', previewSaldo.includes('Sisa saldo') && previewSaldo.includes('sesudah'))

cek('checkbox/radio 24px + border terlihat saat kosong', css.includes('width: 24px;') && css.includes('border: 1.5px solid rgba(100,116,139,0.45)'))
cek('nama rekening wrap, bukan truncate B...', rekeningPanel.includes('break-words') && !rekeningPanel.includes('text-slate-800 truncate'))
cek('chip filter header mobile tidak kepotong 52px', shell.includes('min-[380px]:max-w-[96px]'))
const transaksiView = baca('../features/transaksi/TransaksiView.jsx')
cek('tombol toolbar tablet min-width agar wrap, bukan truncate', transaksiView.includes('min-w-[150px]'))
if (gagal) { console.error(`${gagal} cek gagal`); process.exit(1) }
console.log('uiLayout: semua lulus')
