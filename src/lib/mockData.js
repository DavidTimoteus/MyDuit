// src/lib/mockData.js
// Mock data terstandarisasi untuk mode demo / QA visual dogfooding
// Memastikan seluruh view, chart, dan modal dapat diuji secara visual dengan data realistis.

export const IS_DEMO_UID = (uid) => uid === 'demo_user_001';

export const MOCK_AKUN = [
  { id: 'a1', nama: 'BCA Utama', tipe: 'Rekening Utama', saldo: 15450000, deleted: false },
  { id: 'a2', nama: 'GoPay / E-Wallet', tipe: 'E-Wallet', saldo: 850000, deleted: false },
  { id: 'a3', nama: 'Tabungan Darurat', tipe: 'Tabungan', saldo: 35000000, deleted: false },
];

export const MOCK_KATEGORI = [
  { id: 'k1', nama: 'Makanan & Minuman', jenis: 'pengeluaran', deleted: false },
  { id: 'k2', nama: 'Transportasi', jenis: 'pengeluaran', deleted: false },
  { id: 'k3', nama: 'Belanja Bulanan', jenis: 'pengeluaran', deleted: false },
  { id: 'k4', nama: 'Tagihan & Utilitas', jenis: 'pengeluaran', deleted: false },
  { id: 'k5', nama: 'Gaji Pokok', jenis: 'pemasukan', deleted: false },
  { id: 'k6', nama: 'Freelance & Bonus', jenis: 'pemasukan', deleted: false },
  { id: 'k7', nama: 'Investasi', jenis: 'pengeluaran', deleted: false },
  { id: 'k8', nama: 'Investasi', jenis: 'pemasukan', deleted: false },
  { id: 'k9', nama: 'Biaya investasi', jenis: 'pengeluaran', deleted: false },
  { id: 'k10', nama: 'Hasil investasi', jenis: 'pemasukan', deleted: false },
];

export const MOCK_TRANSAKSI = [
  { id: 'txinv7', jumlah: 1000, jenis: 'pengeluaran', kategoriId: 'k9', akunId: 'a1', tanggal: '2026-12-12', jam: '12:00', catatan: 'Fee tukar Emas', investasiTransaksiId: 'inv-tx-3', investasiTipe: 'tukar', investasiPeran: 'fee', deleted: false },
  { id: 'txinv6', jumlah: 30000, jenis: 'pemasukan', kategoriId: 'k10', akunId: 'a1', tanggal: '2026-12-12', jam: '12:00', catatan: 'Untung tukar Emas', investasiTransaksiId: 'inv-tx-3', investasiTipe: 'tukar', investasiPeran: 'hasil', deleted: false },
  { id: 'txinv5', jumlah: 300000, jenis: 'pengeluaran', kategoriId: 'k7', akunId: 'a1', tanggal: '2026-12-12', jam: '12:00', catatan: 'Emas → Reksadana Pasar Uang · 300 unit', investasiTransaksiId: 'inv-tx-3', investasiTipe: 'tukar', investasiPeran: 'pokok_tujuan', deleted: false },
  { id: 'txinv4', jumlah: 300000, jenis: 'pemasukan', kategoriId: 'k8', akunId: 'a1', tanggal: '2026-12-12', jam: '12:00', catatan: 'Emas · 0,3 gram → Reksadana Pasar Uang (modal kembali)', investasiTransaksiId: 'inv-tx-3', investasiTipe: 'tukar', investasiPeran: 'pokok', deleted: false },
  { id: 'txinv3', jumlah: 40000, jenis: 'pemasukan', kategoriId: 'k10', akunId: 'a1', tanggal: '2026-12-11', jam: '11:00', catatan: 'Untung jual Emas', investasiTransaksiId: 'inv-tx-2', investasiTipe: 'jual', investasiPeran: 'hasil', deleted: false },
  { id: 'txinv2', jumlah: 200000, jenis: 'pemasukan', kategoriId: 'k8', akunId: 'a1', tanggal: '2026-12-11', jam: '11:00', catatan: 'Emas · 0,2 gram (modal kembali)', investasiTransaksiId: 'inv-tx-2', investasiTipe: 'jual', investasiPeran: 'pokok', deleted: false },
  { id: 'txinv1', jumlah: 800000, jenis: 'pengeluaran', kategoriId: 'k7', akunId: 'a1', tanggal: '2026-12-10', jam: '10:00', catatan: 'Emas · 0,8 gram', investasiTransaksiId: 'inv-tx-1', investasiTipe: 'beli', investasiPeran: 'pokok', deleted: false },
  { id: 'tx9', jumlah: 12500000, jenis: 'pemasukan', kategoriId: 'k5', akunId: 'a1', tanggal: '2026-12-01', catatan: 'Gaji bulan Desember', deleted: false },
  { id: 'tx10', jumlah: 450000, jenis: 'pengeluaran', kategoriId: 'k1', akunId: 'a1', tanggal: '2026-12-05', catatan: 'Belanja dapur mingguan', deleted: false },
  { id: 'tx7', jumlah: 1500000, jenis: 'pengeluaran', kategoriId: 'k4', akunId: 'a1', utangId: 'u1', pembayaranUtangId: 'demo_bayar_tx7', tanggal: '2026-12-08', catatan: 'Bayar cicilan Kredit Motor Honda', deleted: false },
  { id: 'tx8', jumlah: 250000, jenis: 'pengeluaran', kategoriId: 'k4', akunId: 'a2', tanggal: '2026-12-08', catatan: 'Bayar utang Spaylater', deleted: false },
  { id: 'tx1', jumlah: 75000, jenis: 'pengeluaran', kategoriId: 'k1', akunId: 'a1', tanggal: '2026-11-08', catatan: 'Makan siang ayam geprek', deleted: false },
  { id: 'tx2', jumlah: 35000, jenis: 'pengeluaran', kategoriId: 'k2', akunId: 'a2', tanggal: '2026-11-08', catatan: 'Ojek online ke kantor', deleted: false },
  { id: 'tx3', jumlah: 12500000, jenis: 'pemasukan', kategoriId: 'k5', akunId: 'a1', tanggal: '2026-11-01', catatan: 'Gaji bulan November', deleted: false },
  { id: 'tx4', jumlah: 1500000, jenis: 'pengeluaran', kategoriId: 'k3', akunId: 'a1', tanggal: '2026-11-03', catatan: 'Belanja bulanan supermarket', deleted: false },
  { id: 'tx5', jumlah: 500000, jenis: 'pindah saldo', dariId: 'a1', keId: 'a2', akunId: 'a1', tanggal: '2026-11-05', catatan: 'Top up GoPay', deleted: false },
  { id: 'tx6', jumlah: 250000, jenis: 'pengeluaran', kategoriId: 'k4', akunId: 'a1', tanggal: '2026-11-06', catatan: 'Listrik & Internet', deleted: false },
];

// Anggaran demo dua bulan berurutan agar rollover zero-based terlihat:
// sisa November (k1 Rp1.925.000, k2 Rp965.000, k3 Rp1.500.000) bergeser
// ke Desember; k4 kategori baru Desember tanpa rollover dan sudah lewat.
export const MOCK_BUDGET = [
  { id: 'b1', kategoriId: 'k1', limitNominal: 2000000, bulan: 10, tahun: 2026, deleted: false },
  { id: 'b2', kategoriId: 'k2', limitNominal: 1000000, bulan: 10, tahun: 2026, deleted: false },
  { id: 'b3', kategoriId: 'k3', limitNominal: 3000000, bulan: 10, tahun: 2026, deleted: false },
  { id: 'b4', kategoriId: 'k1', limitNominal: 2000000, bulan: 11, tahun: 2026, deleted: false },
  { id: 'b5', kategoriId: 'k2', limitNominal: 1000000, bulan: 11, tahun: 2026, deleted: false },
  { id: 'b6', kategoriId: 'k3', limitNominal: 3000000, bulan: 11, tahun: 2026, deleted: false },
  { id: 'b7', kategoriId: 'k4', limitNominal: 500000, bulan: 11, tahun: 2026, deleted: false },
];

export const MOCK_UTANG = [
  { id: 'u1', namaPihak: 'Kredit Motor Honda', total: 18000000, sisa: 6000000, cicilanPerBulan: 1500000, tipe: 'Cicilan', tglJatuhTempo: '2026-12-15', status: 'aktif', deleted: false, createdAt: '2026-06-15T00:00:00' },
  { id: 'p1', namaPihak: 'Teman Kantor', total: 750000, sisa: 500000, cicilanPerBulan: 0, tipe: 'Utang', arah: 'piutang', tglJatuhTempo: '2026-12-20', tglDiberikan: '2026-12-05', status: 'aktif', deleted: false },
  { id: 'u2', namaPihak: 'Spaylater', total: 154146, sisa: 154146, cicilanPerBulan: 0, tipe: 'Utang', tglJatuhTempo: '2027-01-05', status: 'Belum Lunas', deleted: false, rincian: [
    { nama: 'BPJS Kesehatan', nominal: 35280, kelompok: 'BNPL', tenor: '', status: '' },
    { nama: 'KAB. SUMENEP', nominal: 47334, kelompok: 'BNPL', tenor: '', status: '' },
    { nama: 'by.U 25.000', nominal: 22760, kelompok: 'BNPL', tenor: '', status: '' },
    { nama: 'New Linkkk 06 - Parfum', nominal: 25533, kelompok: 'Installment', tenor: '2/6', status: '', totalInstallment: 153200 },
    { nama: 'BRAVHOM Pompa Galon Elektrik Otomatis Dapat Dilipat 2in1', nominal: 206, kelompok: 'Installment', tenor: '[3/3]', status: 'Partial Refunded' },
    { nama: 'Dupa Hio 200 Stik Coklat Wangi Aromaterapi 32cm 39cm', nominal: 7373, kelompok: 'Installment', tenor: '[3/3]', status: '' },
    { nama: 'ZHYO Vacuum Sealer Nirkabel 60kPa Portable | Mesin Vakum', nominal: 15660, kelompok: 'Installment', tenor: '[6/6]', status: '' },
  ] },
];

// Riwayat pembayaran demo: tempo cicilan dihitung dari alokasi pembayaran ini.
export const MOCK_PEMBAYARAN_UTANG = [
  { id: 'demo_bayar_nov', utangId: 'u1', jumlah: 1500000, kredit: 1500000, tanggal: '2026-11-14', deleted: false },
];
