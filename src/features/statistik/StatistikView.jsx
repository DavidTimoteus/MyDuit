import { IS_DEMO_UID, MOCK_TRANSAKSI } from '../../lib/mockData.js';
import { useEffect, useMemo, useRef, useState } from "react";
import Chart from "chart.js/auto";
import {
  query,
  where,
  orderBy,
  limit as fbLimit,
  collection,
  getDocs,
} from "firebase/firestore";
import { getFirebase } from "../../lib/firebase.js";
import { BATAS_DOKUMEN_QUERY, ambilDocsCacheDulu } from "../../lib/db.js";
import { useAkunKategori } from "../../lib/useAkunKategori.js";
import { useScrollReveal } from "../../lib/useScrollEffects.js";
import { portalBody } from "../../lib/portal.js";
import { t as tTerjemah, useBahasa } from "../../lib/i18n.js";
import {
  detectCurrency,
  detectLocale,
  formatCurrency,
  formatRupiah,
  konversiUntukTampil,
  uangAktif,
  EVENT_LOKASI,
} from "../../lib/format.js";
import { EVENT_BASIS_MATA_UANG, EVENT_KURS } from "../../lib/kurs.js";

import { aturanAnalitik, hitungPersenPerubahan } from "./_aturan.js";
import { filterKataKunci } from "./kataKunci.js";
import { ambilTransaksiStatistik } from "./dataStatistik.js";
import { konfigurasiSupabase } from "../../lib/supabaseAdapter.js";
import { statusBelumSync } from "../../lib/outbox.js";
import { kirimRingkasanPanel } from "../../lib/ringkasanPanel.js";
import { ClaySelect } from "../../components/clay-ui.jsx";
import AnalisisKeuanganPanel from "./AnalisisKeuanganPanel.jsx";
import { kelasArus } from "./analisisKeuangan.js";
import { useUtangList } from "../utang/useUtangList.js";

// Gaya per jenis temuan Analisis Keuangan: ikon + aksen tile clay.
// Warna angka mengikuti nada makna dari _aturan.js (hijau positif,
// merah negatif/perhatian, slate netral) — tidak warna saja: ikon,
// label teks, dan tanda +/− ikut membedakan.
const TEMUAN_GAYA = {
  saldo: { ikon: "account_balance_wallet", tile: "clay-key-primary", ikonCls: "text-primary" },
  rasio: { ikon: "savings", tile: "clay-key-primary", ikonCls: "text-primary" },
  tren: { ikon: "trending_up", tile: "clay-key-danger", ikonCls: "text-expenseText" },
  kategori: { ikon: "category", tile: "clay-key-amber", ikonCls: "text-amber-700" },
  rata: { ikon: "today", tile: "clay-key-blue", ikonCls: "text-info" },
  proyeksi: { ikon: "calendar_month", tile: "clay-key-neutral", ikonCls: "text-slate-600" },
  puncak: { ikon: "monitoring", tile: "clay-key-orange", ikonCls: "text-expenseText" },
  info: { ikon: "info", tile: "clay-key-neutral", ikonCls: "text-slate-500" },
};
const kelasAngkaTemuan = (nada) =>
  nada === "positif" ? "text-incomeText" : nada === "negatif" ? "text-expenseText" : "text-slate-900";

function fmt(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function rangeBulan(tahun, bulanIdx) {
  const awal = new Date(tahun, bulanIdx, 1);
  const akhir = new Date(tahun, bulanIdx + 1, 0);
  return { start: fmt(awal), end: fmt(akhir) };
}

function rangeTahun(tahun) {
  return { start: `${tahun}-01-01`, end: `${tahun}-12-31` };
}

// Streak = berapa hari BERURUTAN user mencatat transaksi, dari tanggal unik
// (persis hitungStreak_ GAS). Hari ini belum catat -> mulai dari kemarin.
function hitungStreak_(tanggalList) {
  const set = new Set(
    tanggalList.map((d) => String(d || "").slice(0, 10)).filter(Boolean),
  );
  if (!set.size) return { streak: 0, last: "" };
  let last = "";
  set.forEach((d) => {
    if (d > last) last = d;
  });
  const iso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const cursor = new Date();
  if (!set.has(iso(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!set.has(iso(cursor))) return { streak: 0, last };
  }
  let streak = 0;
  while (set.has(iso(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { streak, last };
}

// Rata-rata pengeluaran per HARI AKTIF (hari yang benar ada transaksinya),
// bukan per hari kalender. Kalau dibagi jumlah hari kalender, hari kosong ikut
// Trilogy lowering the average — days with no transactions also dilute the
// denominator, making actual overspending days look unremarkable.
function hitungRataPerHariAktif(harian, kunci) {
  const hari = Object.entries(harian).filter(([, v]) => v[kunci] > 0);
  if (!hari.length) return 0;
  return hari.reduce((s, [, v]) => s + v[kunci], 0) / hari.length;
}

// Hari dengan pengeluaran tertinggi pada periode aktif.
function cariPuncakHari(harian, kunci) {
  let terbaik = null;
  for (const [tgl, v] of Object.entries(harian)) {
    if (v[kunci] > 0 && (!terbaik || v[kunci] > terbaik.total)) {
      terbaik = { tgl, total: v[kunci] };
    }
  }
  return terbaik;
}

// ============================================================================
// ANALITIK KEUANGAN DETERMINISTIK (pengganti "Rekomendasi AI")
// ----------------------------------------------------------------------------
// Kenapa diganti: kartu "Rekomendasi AI" lama adalah placeholder mati —
// double-click hanya memicu `alert('...akan segera diaktifkan')`. Tidak ada
// panggilan API, tidak ada model, tidak ada output. Jadi Label "AI" hanya
// ilusi; yang dilihat user adalah angka nyata yang SUDAH dihitung di view
// ini tapi tidak pernah ditampilkan.
//
// Prinsip penggantinya (dari skill `myduit` — "Data yang DIHITUNG tapi tidak
// dirender = fitur hilang"): pakai angka yang sudah ada, aturan murni &
// deterministik, tanpa jaringan, tanpa kunci API, tanpa kondisi acak. Hasilnya
// bisa diverifikasi user (tertanya "kenapa?" → aturan jelas) dan bisa
// dit Says(assert) di test — sesuatu yang tidak bisa dijanjikan LLM.
export default function StatistikView({ user, indikatorSync = null }) {
  const { t: tr, bahasa } = useBahasa();
  // `tr` dibuat ulang tiap render; versi stabil untuk useMemo (pola UtangView).
  const trStabil = useMemo(() => (kunci, params) => tTerjemah(kunci, params, bahasa), [bahasa]);
  const uid = user.uid;
  const { akunList, kategoriList } = useAkunKategori(uid);
  const utangList = useUtangList(uid);
  const katById = useMemo(
    () => Object.fromEntries(kategoriList.map((k) => [k.id, k.nama])),
    [kategoriList],
  );
  const akunById = useMemo(
    () => Object.fromEntries(akunList.map((a) => [a.id, a])),
    [akunList],
  );

  const [mode, setMode] = useState("bulanan"); // 'bulanan' | 'tahunan'
  const [bulan, setBulan] = useState(new Date().getMonth());
  const [tahun, setTahun] = useState(new Date().getFullYear());
  const [detail, setDetail] = useState(null);
  // F-12: peringatan data belum tersinkron (mode Supabase saja), pola sama
  // dengan modal PDF. Gagal periksa outbox = peringatan, bukan dianggap sync.
  const [belumSync, setBelumSync] = useState(null);
  useEffect(() => {
    let hidup = true;
    const periksa = () => {
      if (!uid || IS_DEMO_UID(uid) || !konfigurasiSupabase().aktif) { setBelumSync(null); return; }
      statusBelumSync(uid).then((st) => { if (hidup) setBelumSync(st); });
    };
    periksa();
    window.addEventListener("myduit:data-lokal-berubah", periksa);
    return () => { hidup = false; window.removeEventListener("myduit:data-lokal-berubah", periksa); };
  }, [uid]); // {kategori, items, total, jenis, label}

  // Cek pengeluaran kata kunci (29 Nov 2026, opsi A): total dari dokumen
  // rentang aktif yang SUDAH dimuat (sebulan penuh), kata utuh di catatan,
  // pengeluaran saja; per rekening hanya rincian sekunder.
  const [kataKunci, setKataKunci] = useState("");
  const [akunKunci, setAkunKunci] = useState("semua");
  const { currency, locale } = uangAktif();

  // Deteksi currency & locale pengguna: pilihan lokasi manual (foto profil →
  // modal Lokasi) menang atas timezone perangkat. Nilai disimpan di window agar
  // bisa dibaca kapan pun oleh chart; `kursVer` memicu chart re-render saat ganti.
  const [kursVer, setKursVer] = useState(0);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => {
      window.__MYDUIT_LOCALE__ = detectLocale();
      window.__MYDUIT_CURRENCY__ = detectCurrency(
        navigator.language || "id-ID",
      );
      setKursVer((v) => v + 1);
    };
    sync();
    window.addEventListener(EVENT_LOKASI, sync);
    window.addEventListener(EVENT_KURS, sync);
    window.addEventListener(EVENT_BASIS_MATA_UANG, sync);
    return () => {
      window.removeEventListener(EVENT_LOKASI, sync);
      window.removeEventListener(EVENT_KURS, sync);
      window.removeEventListener(EVENT_BASIS_MATA_UANG, sync);
    };
  }, []);

  // Fetch range aktif cache-first: analitik tidak butuh realtime (hemat kuota)
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const range = useMemo(
    () => (mode === "bulanan" ? rangeBulan(tahun, bulan) : rangeTahun(tahun)),
    [mode, bulan, tahun],
  );
  useEffect(() => {
    if (!uid) return;
    setLoading(true);
    setError("");
    if (IS_DEMO_UID(uid)) {
      setDocs(
        MOCK_TRANSAKSI.filter(
          (t) => !t.deleted && t.tanggal >= range.start && t.tanggal <= range.end,
        ),
      );
      setLoading(false);
      return () => {};
    }
    let hidup = true;
    const muat = async () => {
      try {
        // Backend Supabase: baris lokal per-UID; null = jalur Firestore lama.
        const lokal = await ambilTransaksiStatistik(uid, {
          start: range.start, end: range.end, batas: BATAS_DOKUMEN_QUERY,
        });
        if (lokal) {
          if (hidup) { setDocs(lokal); setLoading(false); }
          return;
        }
        const { db } = getFirebase();
        const q = query(
          collection(db, "users", uid, "transaksi"),
          where("deleted", "==", false),
          where("tanggal", ">=", range.start),
          where("tanggal", "<=", range.end),
          orderBy("tanggal", "desc"),
          // R-03 Fase 5: tanpa limit, mode tahunan menarik setahun penuh dokumen
          // dalam satu snapshot. 1000 dokumen terbaru sudah jauh di atas
          // pemakaian wajar; selebihnya terpotong (grafik memakai yang terbaru).
          fbLimit(BATAS_DOKUMEN_QUERY),
        );
        const snap = await ambilDocsCacheDulu(q);
        if (hidup) { setDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); setLoading(false); }
      } catch (e) {
        if (hidup) { setError(e?.message ?? String(e)); setDocs([]); setLoading(false); }
      }
    };
    muat();
    const acara = ['myduit:transaksi-added', 'myduit:transaksi-updated', 'myduit:transaksi-deleted'];
    acara.forEach((a) => window.addEventListener(a, muat));
    return () => { hidup = false; acara.forEach((a) => window.removeEventListener(a, muat)); };
  }, [uid, range.start, range.end]);

  // Hitung agregat — nilai per transaksi dikonversi memakai kursSnapshot masing-masing
  // (historical FX lens), sambil menyimpan `basis` untuk mesin aturan deterministik.
  const ringkas = useMemo(() => {
    void kursVer;
    let in_ = 0,
      out = 0,
      inBasis = 0,
      outBasis = 0;
    const grupIn = {},
      grupOut = {},
      grupOutBasis = {};
    const harian = {}; // untuk tren bulanan: {yyyy-mm-dd: {in,out,saldo}}
    const bulanan = {}; // untuk tren tahunan: {yyyy-mm: {in,out,saldo}}
    for (const t of docs) {
      const j =
        t.jenis === "pemasukan"
          ? "pemasukan"
          : t.jenis === "pengeluaran"
            ? "pengeluaran"
            : null;
      if (!j) continue;
      const nBasis = Number(t.jumlah) || 0;
      const n = konversiUntukTampil(nBasis, t.kursSnapshot);
      const namaFallback = t.kategoriNama || "Lainnya";
      const kKey =
        t.kategoriId && katById[t.kategoriId]
          ? t.kategoriId
          : `nama:${namaFallback}`;
      // "Lainnya" di atas kunci grup internal; yang tampil mengikuti bahasa.
      const namaTampil =
        (t.kategoriId && katById[t.kategoriId]) || t.kategoriNama || trStabil("lainnya");
      const bucket = j === "pemasukan" ? grupIn : grupOut;
      if (j === "pemasukan") {
        in_ += n;
        inBasis += nBasis;
      } else {
        out += n;
        outBasis += nBasis;
        if (!grupOutBasis[kKey]) {
          grupOutBasis[kKey] = {
            id: kKey,
            nama: namaTampil,
            total: 0,
          };
        }
        grupOutBasis[kKey].total += nBasis;
      }
      if (!bucket[kKey]) {
        bucket[kKey] = {
          id: kKey,
          nama: namaTampil,
          total: 0,
        };
      }
      bucket[kKey].total += n;
      const tgl = (t.tanggal || "").slice(0, 10);
      if (tgl) {
        const bulanKey = tgl.slice(0, 7);
        harian[tgl] = harian[tgl] || { in: 0, out: 0 };
        harian[tgl][j === "pemasukan" ? "in" : "out"] += n;
        bulanan[bulanKey] = bulanan[bulanKey] || { in: 0, out: 0 };
        bulanan[bulanKey][j === "pemasukan" ? "in" : "out"] += n;
      }
    }
    const toArr = (m) => Object.values(m).sort((a, b) => b.total - a.total);
    return {
      in_,
      out,
      saldo: in_ - out,
      pemasukan: toArr(grupIn),
      pengeluaran: toArr(grupOut),
      harian,
      bulanan,
      basis: {
        in_: inBasis,
        out: outBasis,
        saldo: inBasis - outBasis,
        pengeluaran: toArr(grupOutBasis),
      },
    };
  }, [docs, katById, kursVer, trStabil]);

  // Cek pengeluaran kata kunci — total dari dokumen rentang aktif yang
  // sudah dimuat (sebulan penuh, maks 1000 dokumen), BUKAN dari daftar
  // transaksi yang dipaginasi. Nilai tampil dikonversi per transaksi
  // memakai kursSnapshot masing-masing (sama seperti ringkas).
  const hasilKataKunci = useMemo(() => {
    void kursVer;
    const cocok = filterKataKunci(docs, kataKunci, akunKunci).sort((a, b) =>
      (b.tanggal || "").localeCompare(a.tanggal || ""),
    );
    const perAkunMap = {};
    let total = 0;
    for (const t of cocok) {
      const n = konversiUntukTampil(Number(t.jumlah) || 0, t.kursSnapshot);
      total += n;
      const id = t.akunId || "tanpa_rekening";
      if (!perAkunMap[id]) {
        perAkunMap[id] = {
          id,
          nama: akunById[id]?.nama || (id === "tanpa_rekening" ? trStabil("tanpa_rekening") : id),
          total: 0,
          jumlah: 0,
        };
      }
      perAkunMap[id].total += n;
      perAkunMap[id].jumlah += 1;
    }
    const perAkun = Object.values(perAkunMap).sort((a, b) => b.total - a.total);
    return {
      cocok,
      total,
      jumlah: cocok.length,
      rata: cocok.length ? total / cocok.length : 0,
      perAkun,
    };
  }, [docs, kataKunci, akunKunci, akunById, kursVer, trStabil]);

  // Tren bulanan: per-hari dalam bulan aktif (label "Tren Bulan Ini")
  // Tren tahunan: 12 bulan (label "Tren Tahun Ini")
  // Saldo per titik = pemasukan - pengeluaran pada titik tsb (BUKAN kumulatif).
  const tren = useMemo(() => {
    const NAMA_BULAN_SINGKAT = Array.from({ length: 12 }, (_, i) =>
      trStabil(`bulan_singkat_${String(i + 1).padStart(2, "0")}`),
    );
    const fullD = (dd) => `${dd} ${NAMA_BULAN_SINGKAT[bulan]} ${tahun}`;
    const fullM = (mi) => `${NAMA_BULAN_SINGKAT[mi]} ${tahun}`;
    if (mode === "bulanan") {
      const labels = [];
      const titles = [];
      const dataIn = [],
        dataOut = [],
        dataSaldo = [];
      const last = new Date(tahun, bulan + 1, 0).getDate();
      for (let d = 1; d <= last; d++) {
        const iso = `${tahun}-${String(bulan + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        labels.push(d);
        titles.push(fullD(d));
        const h = ringkas.harian[iso] || { in: 0, out: 0 };
        dataIn.push(h.in);
        dataOut.push(h.out);
        dataSaldo.push(h.in - h.out);
      }
      return { labels, titles, dataIn, dataOut, dataSaldo };
    }
    // tahunan
    const labels = NAMA_BULAN_SINGKAT;
    const titles = NAMA_BULAN_SINGKAT.map((_, i) => fullM(i));
    const dataIn = [],
      dataOut = [],
      dataSaldo = [];
    for (let i = 0; i < 12; i++) {
      const key = `${tahun}-${String(i + 1).padStart(2, "0")}`;
      const h = ringkas.bulanan[key] || { in: 0, out: 0 };
      dataIn.push(h.in);
      dataOut.push(h.out);
      dataSaldo.push(h.in - h.out);
    }
    return { labels, titles, dataIn, dataOut, dataSaldo };
  }, [mode, tahun, bulan, ringkas.harian, ringkas.bulanan, trStabil]);

  // Rata-rata harian: bulan/tahun BERJALAN dibagi hari yang sudah berlalu
  // (bukan sebulan/setahun penuh), periode lampau dibagi hari penuhnya.
  // Cakupan s.d. tanggal ditampilkan di panel samping.
  const totalHari =
    mode === "bulanan" ? new Date(tahun, bulan + 1, 0).getDate() : 12;
  const kiniRata = new Date();
  const hariBerlaluRata =
    mode === "bulanan"
      ? (kiniRata.getFullYear() === tahun && kiniRata.getMonth() === bulan
          ? Math.max(1, Math.min(kiniRata.getDate(), totalHari))
          : totalHari)
      : (kiniRata.getFullYear() === tahun
          ? Math.max(1, Math.floor((kiniRata - new Date(tahun, 0, 0)) / 86400000))
          : 365);
  const rataHarian = ringkas.out / hariBerlaluRata;
  const rataHarianSampai =
    mode === "bulanan" && kiniRata.getFullYear() === tahun && kiniRata.getMonth() === bulan
      ? fmt(kiniRata)
      : range.end;

  // Trend % vs periode sebelumnya.
  // PENTING: `docs` HANYA berisi transaksi periode aktif, jadi menyaring periode
  // sebelumnya dari `docs` selalu menghasilkan 0 → persentase selalu "+100%".
  // Karena itu data periode sebelumnya di-fetch terpisah.
  const prevRange = useMemo(() => {
    if (mode === "bulanan") {
      const prev =
        bulan === 0 ? { y: tahun - 1, m: 11 } : { y: tahun, m: bulan - 1 };
      return rangeBulan(prev.y, prev.m);
    }
    return rangeTahun(tahun - 1);
  }, [mode, bulan, tahun]);

  const [prevDocs, setPrevDocs] = useState([]);
  useEffect(() => {
    if (!uid) return;
    if (IS_DEMO_UID(uid)) {
      setPrevDocs(
        MOCK_TRANSAKSI.filter(
          (t) => !t.deleted && t.tanggal >= prevRange.start && t.tanggal <= prevRange.end,
        ),
      );
      return;
    }
    let batal = false;
    (async () => {
      try {
        const lokal = await ambilTransaksiStatistik(uid, {
          start: prevRange.start, end: prevRange.end, batas: BATAS_DOKUMEN_QUERY,
        });
        if (lokal) {
          if (!batal) setPrevDocs(lokal);
          return;
        }
        const { db } = getFirebase();
        const snap = await getDocs(
          query(
            collection(db, "users", uid, "transaksi"),
            where("deleted", "==", false),
            where("tanggal", ">=", prevRange.start),
            where("tanggal", "<=", prevRange.end),
            orderBy("tanggal", "desc"),
            // R-03 Fase 5: periode pembanding ikut dibatasi (lihat di atas).
            fbLimit(BATAS_DOKUMEN_QUERY),
          ),
        );
        if (batal) return;
        setPrevDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (e) {
        console.warn("[trend] gagal:", e?.message ?? e);
        if (!batal) setPrevDocs([]);
      }
    })();
    return () => {
      batal = true;
    };
  }, [uid, prevRange.start, prevRange.end]);

  // Transaksi 12 bulan terakhir untuk empat kartu analisis (Posisi, Arus
  // Kas, Ketahanan, Beban Utang). Jalur baca sama dengan periode aktif;
  // batas dokumen yang sama, cakupan nyata ditampilkan di panel.
  const [docs12, setDocs12] = useState([]);
  useEffect(() => {
    if (!uid) return;
    const kini12 = new Date();
    const awal12 = new Date(kini12.getFullYear(), kini12.getMonth() - 11, 1);
    const akhir12 = new Date(kini12.getFullYear(), kini12.getMonth() + 1, 0);
    const range12 = { start: fmt(awal12), end: fmt(akhir12) };
    if (IS_DEMO_UID(uid)) {
      setDocs12(MOCK_TRANSAKSI.filter(
        (t) => !t.deleted && t.tanggal >= range12.start && t.tanggal <= range12.end,
      ));
      return;
    }
    let batal = false;
    (async () => {
      try {
        const lokal = await ambilTransaksiStatistik(uid, {
          start: range12.start, end: range12.end, batas: BATAS_DOKUMEN_QUERY,
        });
        if (lokal) { if (!batal) setDocs12(lokal); return; }
        const { db } = getFirebase();
        const snap = await getDocs(
          query(
            collection(db, "users", uid, "transaksi"),
            where("deleted", "==", false),
            where("tanggal", ">=", range12.start),
            where("tanggal", "<=", range12.end),
            orderBy("tanggal", "desc"),
            fbLimit(BATAS_DOKUMEN_QUERY),
          ),
        );
        if (!batal) setDocs12(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch {
        if (!batal) setDocs12([]);
      }
    })();
    return () => { batal = true; };
  }, [uid]);

  const { trend, trendBasis } = useMemo(() => {
    void kursVer;
    let in_ = 0, out = 0, inBasis = 0, outBasis = 0;
    for (const t of prevDocs) {
      const nBasis = Number(t.jumlah) || 0;
      const nTampil = konversiUntukTampil(nBasis, t.kursSnapshot);
      if (t.jenis === "pemasukan") {
        in_ += nTampil;
        inBasis += nBasis;
      } else if (t.jenis === "pengeluaran") {
        out += nTampil;
        outBasis += nBasis;
      }
    }
    const ada = prevDocs.length > 0;
    return {
      trend: { in_, out, saldo: in_ - out, ada },
      trendBasis: { in_: inBasis, out: outBasis, saldo: inBasis - outBasis, ada },
    };
  }, [prevDocs, kursVer]);

  // null = tidak ada pembanding (periode sebelumnya kosong) → jangan tampilkan persen palsu.
  const pctIn = hitungPersenPerubahan(ringkas.in_, trend.in_, trend.ada);
  const pctOut = hitungPersenPerubahan(ringkas.out, trend.out, trend.ada);
  const pctSaldo = hitungPersenPerubahan(ringkas.saldo, trend.saldo, trend.ada);
  const labelBanding =
    tr(mode === "bulanan" ? "vs_bulan_sebelumnya" : "vs_tahun_sebelumnya");
  // Temuan analitik untuk kartu "Analisis Keuangan". Memakai mesin aturan
  // deterministik (src/features/statistik/_aturan.js), bukan LLM: angka yang
  // sama selalu menghasilkan saran yang sama, dan setiap saran bisa ditelusuri
  // ke aturan yang menghasilkannya.
  const arusPeriode = useMemo(() => {
    const r = { pemasukan: 0, konsumsi: 0, biaya: 0 };
    for (const t of docs) {
      const kelas = kelasArus(t, katById[t.kategoriId] || t.kategoriNama || "");
      const n = Math.abs(Number(t.jumlah) || 0);
      if (kelas === "pemasukan") r.pemasukan += n;
      else if (kelas === "konsumsi") r.konsumsi += n;
      else if (kelas === "biaya") r.biaya += n;
    }
    return r;
  }, [docs, katById]);
  const saran = useMemo(
    () =>
      aturanAnalitik({
        mode,
        ringkas: { ...ringkas.basis, harian: ringkas.harian, arus: arusPeriode, jmlTransaksi: docs.length },
        tren: trendBasis,
        jumlahHariBulan: totalHari,
        bulan,
        tahun,
        tr,
      }),
    [mode, ringkas.basis, ringkas.harian, arusPeriode, trendBasis, totalHari, bulan, tahun, docs.length, tr],
  );

  // Period navigator — batas: tidak bisa masa depan (sesuai GAS), retensi 1 tahun ke belakang
  // (tahun ini + 1 tahun sebelum; mis. 2026 → maksimal mundur ke 2025). Halaman detail
  // riwayat Transaksi punya kebijakan retensi lebih panjang; khusus tab Statistik
  // dibatasi hanya 1 tahun karena grafik tahunan untuk rentang lebih panjang sulit
  // dibaca & jarang dibutuhkan.
  const bisaMundur =
    mode === "tahunan" ? tahun > new Date().getFullYear() - 1 : true;
  const bisaMaju =
    mode === "bulanan"
      ? !(tahun === new Date().getFullYear() && bulan >= new Date().getMonth())
      : tahun < new Date().getFullYear();

  function navigate(dir) {
    if (mode === "bulanan") {
      let b = bulan + dir,
        th = tahun;
      if (b < 0) {
        b = 11;
        th--;
      } else if (b > 11) {
        b = 0;
        th++;
      }
      // Cegah masa depan
      if (
        th > new Date().getFullYear() ||
        (th === new Date().getFullYear() && b > new Date().getMonth())
      )
        return;
      setBulan(b);
      setTahun(th);
    } else {
      const th = tahun + dir;
      if (th > new Date().getFullYear() || th < new Date().getFullYear() - 1)
        return;
      setTahun(th);
    }
  }

  // Chart.js — desain "area + bar" yang lebih halus:
  //   - Saldo digambar sebagai AREA gradient (bukan garis polos) → tren terbaca jelas
  //   - Pemasukan/Pengeluaran sebagai BAR membulat (radius 6) yang lebih tipis & rapi
  //   - Grid Y sangat tipis, sumbu X tanpa garis (fokus ke data)
  //   - Tooltip kaya dengan judul + nilai berformat
  // Semua tetap Chart.js (MIT, gratis) — tidak menambah dependensi berbayar.
  const [isMobileScreen, setIsMobileScreen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );
  useEffect(() => {
    const handleResize = () => {
      setIsMobileScreen(window.innerWidth < 768);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const chartRef = useRef(null);
  const chartInst = useRef(null);
  useEffect(() => {
    if (!chartRef.current) return;
    if (chartInst.current) {
      chartInst.current.destroy();
      chartInst.current = null;
    }
    const ctx = chartRef.current.getContext("2d");
    const kur =
      typeof window !== "undefined"
        ? window.__MYDUIT_CURRENCY__ || "IDR"
        : "IDR";
    const loc =
      typeof window !== "undefined"
        ? window.__MYDUIT_LOCALE__ || "id-ID"
        : "id-ID";

    // Reverse Engineering Neumorphism Chart (Image 2: Soft Capsule Pillar Slots + Smooth Wave Spline)
    const gradIn = ctx.createLinearGradient(0, 0, 0, 260);
    gradIn.addColorStop(0, "rgba(78, 197, 147, 0.98)");
    gradIn.addColorStop(1, "rgba(54, 174, 124, 0.75)");

    const gradOut = ctx.createLinearGradient(0, 0, 0, 260);
    gradOut.addColorStop(0, "rgba(243, 130, 130, 0.98)");
    gradOut.addColorStop(1, "rgba(235, 83, 83, 0.75)");

    const gradSaldo = ctx.createLinearGradient(0, 0, 0, 280);
    gradSaldo.addColorStop(0, "rgba(24, 116, 152, 0.20)");
    gradSaldo.addColorStop(1, "rgba(24, 116, 152, 0.00)");

    // Plugin menggambar slot kapsul Neumorphic di belakang setiap batang
    const neumorphicTrackPlugin = {
      id: "neumorphicTrack",
      beforeDatasetsDraw(chart) {
        const { ctx: c, chartArea, scales: { x } } = chart;
        if (!chartArea || !x) return;
        c.save();
        const count = x.ticks.length;
        const topY = chartArea.top;
        const h = chartArea.height;
        for (let i = 0; i < count; i++) {
          const xPos = x.getPixelForTick(i);
          const barW = Math.min(24, (chartArea.width / Math.max(1, count)) * 0.75);
          c.fillStyle = "rgba(0, 0, 0, 0.025)";
          if (typeof c.roundRect === "function") {
            c.beginPath();
            c.roundRect(xPos - barW / 2, topY, barW, h, 10);
            c.fill();
          }
        }
        c.restore();
      },
    };

    chartInst.current = new Chart(ctx, {
      plugins: [neumorphicTrackPlugin],
      data: {
        labels: tren.labels,
        datasets: [
          {
            type: "bar",
            label: tr("pemasukan"),
            metricKey: "in",
            data: tren.dataIn,
            backgroundColor: gradIn,
            hoverBackgroundColor: "rgba(54, 174, 124, 1.0)",
            borderRadius: 12,
            borderSkipped: false,
            maxBarThickness: isMobileScreen ? 14 : 16,
            barPercentage: isMobileScreen ? 0.9 : 0.8,
            categoryPercentage: isMobileScreen ? 0.85 : 0.7,
            order: 2,
          },
          {
            type: "bar",
            label: tr("pengeluaran"),
            metricKey: "out",
            data: tren.dataOut.map((v) => -Math.abs(v)),
            backgroundColor: gradOut,
            hoverBackgroundColor: "rgba(235, 83, 83, 1.0)",
            borderRadius: 12,
            borderSkipped: false,
            maxBarThickness: isMobileScreen ? 14 : 16,
            barPercentage: isMobileScreen ? 0.9 : 0.8,
            categoryPercentage: isMobileScreen ? 0.85 : 0.7,
            order: 2,
          },
          ...(!isMobileScreen
            ? [
                {
                  type: "line",
                  label: tr("saldo"),
                  metricKey: "saldo",
                  data: tren.dataSaldo,
                  borderColor: "#187498",
                  backgroundColor: gradSaldo,
                  fill: true,
                  tension: 0.45,
                  borderWidth: 3,
                  pointRadius: 4.5,
                  pointHoverRadius: 7,
                  pointBackgroundColor: "#FFFFFF",
                  pointBorderColor: "#187498",
                  pointBorderWidth: 2.5,
                  order: 1,
                },
              ]
            : []),
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: {
          duration: 460,
          easing: "easeOutQuart",
        },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            mode: "index",
            intersect: false,
            position: "nearest",
            backgroundColor: "rgba(229, 229, 229, 0.96)",
            borderColor: "rgba(255, 255, 255, 0.9)",
            borderWidth: 1.5,
            titleColor: "#0F172A",
            bodyColor: "#334155",
            padding: 10,
            cornerRadius: 12,
            titleFont: { size: 12, weight: "700" },
            bodyFont: { size: 11 },
            displayColors: true,
            boxPadding: 4,
            callbacks: {
              title: (items) =>
                items?.[0]
                  ? (tren.titles[items[0].dataIndex] ?? items[0].label ?? "")
                  : "",
              label: (item) => {
                const raw = Number(item.parsed.y) || 0;
                const metric = item.dataset.metricKey;
                const val = metric === "out" ? Math.abs(raw) : raw;
                const sign = metric === "saldo" && raw < 0 ? "-" : "";
                return ` ${item.dataset.label}: ${sign}${formatCurrency(Math.abs(val), kur, loc)}`;
              },
            },
          },
        },
        scales: {
          x: {
            stacked: false,
            grid: { display: false },
            border: { display: false },
            ticks: {
              color: "#64748B",
              font: { size: 10, weight: "600" },
              autoSkip: false,
              maxRotation: 0,
              padding: 8,
              callback(value, index) {
                if (mode !== "bulanan") return tren.labels[index];
                return tren.labels[index] % 2 === 1 ? tren.labels[index] : "";
              },
            },
          },
          y: {
            grace: "10%",
            grid: {
              color: (context) =>
                context.tick?.value === 0
                  ? "rgba(100, 116, 139, 0.35)"
                  : "rgba(0, 0, 0, 0.04)",
              lineWidth: (context) => (context.tick?.value === 0 ? 1.5 : 1),
            },
            border: { display: false },
            ticks: {
              color: "#64748B",
              font: { size: 10, weight: "600" },
              maxTicksLimit: 5,
              precision: 0,
              padding: 6,
              callback: (v) =>
                formatCurrency(Math.abs(v), kur, loc, { compact: true }),
            },
          },
        },
      },
    });
    return () => {
      chartInst.current?.destroy();
      chartInst.current = null;
    };
  }, [
    tren.labels,
    tren.titles,
    tren.dataIn,
    tren.dataOut,
    tren.dataSaldo,
    mode,
    kursVer,
    isMobileScreen,
    tr,
  ]);

  function bukaDetailKategori(jenis, kategori) {
    const targetJenis = jenis === "in" ? "pemasukan" : "pengeluaran";
    const items = docs
      .filter((t) => {
        if (t.jenis !== targetJenis) return false;
        const namaFallback = t.kategoriNama || "Lainnya";
        const kKey =
          t.kategoriId && katById[t.kategoriId]
            ? t.kategoriId
            : `nama:${namaFallback}`;
        return kKey === kategori.id;
      })
      .sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""));
    const labelPeriode =
      mode === "bulanan"
        ? `${tr(`bulan_${String(bulan + 1).padStart(2, "0")}`)} ${tahun}`
        : `${tr("tahun")} ${tahun}`;
    setDetail({
      kategori: kategori.nama,
      items,
      total: kategori.total,
      jenis: jenis === "in" ? "pemasukan" : "pengeluaran",
      labelPeriode,
    });
  }

  // Emit ringkasan ke panel kanan global
  useEffect(() => {
    // Pengeluaran terbesar bulan ini — ambil item pertama (sudah disort desc by total)
    const topExpense = ringkas.pengeluaran[0] || null;
    kirimRingkasanPanel('myduit:statistik-update', uid, {
      sudahTampil: true,
      mode,
      bulan,
      tahun,
      in: ringkas.in_,
      out: ringkas.out,
      saldo: ringkas.saldo,
      rataHarian,
      rataHarianHari: hariBerlaluRata,
      rataHarianSampai,
      akunList: akunList.length,
      kategoriAktif: new Set([
        ...ringkas.pemasukan.map((i) => i.id),
        ...ringkas.pengeluaran.map((i) => i.id),
      ]).size,
      jmlTransaksi: docs.length,
      // Metrik turunan yang TIDAK pernah dikirim ke panel sebelumnya.
      // Penyebab panel "Statistik Cepat" punya ~294px ruang kosong: blok
      // `flex-1` dipaksa setinggi sisa ruang sementara isinya hanya dua
      // kartu fixed-size. Data-data ini SUDAH dihitung di atas, cuma tak
      // pernah dirender — fitur hilang. Sekarang dikirim & ditampilkan.
      periodeLabel: tr(mode === "bulanan" ? "periode_label_harian" : "periode_label_bulanan_aktif"),
      hariAktif:
        mode === "bulanan"
          ? Object.keys(ringkas.harian).length
          : Object.keys(ringkas.bulanan).length,
      jumlahHariBulan:
        mode === "bulanan" ? new Date(tahun, bulan + 1, 0).getDate() : 12,
      rataPengeluaranHariAktif: hitungRataPerHariAktif(ringkas.harian, "out"),
      hariPalingBoros: cariPuncakHari(ringkas.harian, "out"),
      terbesarPemasukan: ringkas.pemasukan[0] || null,
      topKategoriBoros: ringkas.pengeluaran.slice(0, 3),
      akunById,
      pengeluaranTerbesar: topExpense
        ? { nama: topExpense.nama, total: topExpense.total }
        : null,
    });
  }, [
    uid,
    mode,
    bulan,
    tahun,
    ringkas.in_,
    ringkas.out,
    ringkas.saldo,
    rataHarian,
    hariBerlaluRata,
    rataHarianSampai,
    akunList,
    akunById,
    ringkas.pemasukan,
    ringkas.pengeluaran,
    ringkas.harian,
    ringkas.bulanan,
    docs,
    tr,
  ]);

  // Streak Pencatatan -> sidebar kiri. Hitung dari SEMUA tanggal transaksi user
  // (bukan hanya periode aktif) supaya akurat lintas bulan. Fetch sekali per mount.
  useEffect(() => {
    if (!uid) return;
    if (IS_DEMO_UID(uid)) {
      const tanggalList = MOCK_TRANSAKSI.filter((t) => !t.deleted).map((t) => t.tanggal);
      const { streak, last } = hitungStreak_(tanggalList);
      window.dispatchEvent(
        new CustomEvent("myduit:sidebar-statistik-update", {
          detail: { streak, last },
        }),
      );
      return;
    }
    let batal = false;
    (async () => {
      try {
        const lokal = await ambilTransaksiStatistik(uid, { batas: 365 });
        let tanggalList;
        if (lokal) {
          tanggalList = lokal.map((t) => t.tanggal);
        } else {
          const { db } = getFirebase();
          const snap = await getDocs(
            query(
              collection(db, "users", uid, "transaksi"),
              where("deleted", "==", false),
              orderBy("tanggal", "desc"),
              fbLimit(365),
            ),
          );
          tanggalList = snap.docs.map((d) => d.data().tanggal);
        }
        if (batal) return;
        const { streak, last } = hitungStreak_(tanggalList);
        window.dispatchEvent(
          new CustomEvent("myduit:sidebar-statistik-update", {
            detail: { streak, last },
          }),
        );
      } catch (e) {
        console.warn("[streak] gagal:", e?.message ?? e);
      }
    })();
    return () => {
      batal = true;
    };
  }, [uid]);

  const labelPeriode =
    mode === "bulanan"
      ? `${tr(`bulan_${String(bulan + 1).padStart(2, "0")}`)} ${tahun}`
      : `${tr("tahun")} ${tahun}`;
  const trendTitle = tr(mode === "bulanan" ? "tren_bulan_ini" : "tren_tahun_ini");
  const sectionRef = useRef(null);
  const contentRef = useRef(null);
  useScrollReveal(contentRef, [mode, bulan, tahun, loading, ringkas.pemasukan.length, ringkas.pengeluaran.length, saran.length]);

  return (
    <section ref={sectionRef} className="view-panel-enter mx-auto max-w-3xl px-5 pb-32 md:pb-20">
      {/* Header mobile-only (logo + judul) — navigator periode ada di baris
          terpisah di bawah (pola sama dengan BudgetView) supaya judul tidak
          pernah terpotong. Di desktop header ini tersembunyi. */}
      {/* ─── STICKY HEADER & TOOLBAR PERIODE ─────────────────────────────────────
          Mobile  (<md): bleed ke tepi layar penuh dengan -mx-5 px-5.
                         top-0 karena StatistikView tidak ada header Shell di atas
                         (header mobile ada di dalam div ini sendiri).
          Desktop (md+): margin normal mengikuti container max-w-3xl, top-0.
          Soft fade: ::after strip gradient di bawah agar konten scroll halus.
      ─────────────────────────────────────────────────────────────────────────── */}
      <div className="sticky-fade-bottom sticky top-0 z-20
                      -mx-9 px-9 md:-mx-6 md:px-6
                      bg-surface
                      pt-3 pb-2 mb-0
                      relative">
        <header className="stat-header-mobile flex items-center justify-between gap-2 pb-2 md:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="clay-icon-tile clay-key-primary solid-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white">
              <span
                className="material-symbols-outlined icon-lg"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                monitoring
              </span>
            </div>
            <h2 className="brand-title-embossed truncate font-display text-2xl font-extrabold leading-tight">{tr("nav_statistik")}</h2>
          </div>
          {indikatorSync}
        </header>

        {/* Periode bar — segmented (Bulanan|Tahunan) + stepper */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="neu-inset flex items-center p-1 rounded-2xl bg-[#E5E5E5]">
            <button
              type="button"
              onClick={() => setMode("bulanan")}
              className={`flex flex-1 items-center justify-center py-2 px-4 text-xs font-extrabold rounded-xl transition-all duration-200 md:flex-none touch-manipulation ${
                mode === "bulanan" ? "neu-btn bg-[#E5E5E5] text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700 bg-transparent"
              }`}
            >
              {tr("bulanan")}
            </button>
            <button
              type="button"
              onClick={() => setMode("tahunan")}
              className={`flex flex-1 items-center justify-center py-2 px-4 text-xs font-extrabold rounded-xl transition-all duration-200 md:flex-none touch-manipulation ${
                mode === "tahunan" ? "neu-btn bg-[#E5E5E5] text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700 bg-transparent"
              }`}
            >
              {tr("tahunan")}
            </button>
          </div>
          <div className="flex items-center justify-center gap-3 md:justify-end">
            <button
              onClick={() => navigate(-1)}
              disabled={!bisaMundur}
              aria-label={tr("periode_sebelumnya")}
              className="neu-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5E5E5] text-slate-700 active:scale-95 transition-all disabled:opacity-40"
            >
              <span className="material-symbols-outlined icon-md text-slate-600">
                chevron_left
              </span>
            </button>
            <span className="stat-periode-label min-w-[130px] text-center text-sm font-extrabold text-slate-800 tracking-tight font-display">
              {labelPeriode}
            </span>
            <button
              onClick={() => navigate(1)}
              disabled={!bisaMaju}
              aria-label={tr("periode_berikutnya")}
              className="neu-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5E5E5] text-slate-700 active:scale-95 transition-all disabled:opacity-40"
            >
              <span className="material-symbols-outlined icon-md text-slate-600">
                chevron_right
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Spacer untuk mengimbangi after:h-4 fade strip di bawah sticky header */}
      <div className="h-5 md:h-3" aria-hidden="true" />
      {belumSync?.teks && (
        <p role="alert" className="mb-4 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          {belumSync.gagalPeriksa
            ? tr('statistik_sync_gagal_periksa')
            : tr('statistik_belum_sync', { total: belumSync.total, pending: belumSync.pending, konflik: belumSync.konflik })}
        </p>
      )}

      <div ref={contentRef} className="space-y-5 pb-20 md:pb-4 md:pr-3">
        {/* SUMMARY CARDS (gradient) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <SummaryCard
            icon="trending_up"
            label={tr("pemasukan")}
            value={ringkas.in_}
            pct={pctIn}
            banding={labelBanding}
            cls="hero-primary"
            aksenCls="text-primary"
          />
          <SummaryCard
            icon="trending_down"
            label={tr("pengeluaran")}
            value={ringkas.out}
            pct={pctOut}
            banding={labelBanding}
            cls="hero-danger"
            aksenCls="text-danger"
          />
          <SummaryCard
            icon="savings"
            label={tr("saldo_bersih")}
            value={ringkas.saldo}
            pct={pctSaldo}
            banding={labelBanding}
            cls="hero-blue"
            aksenCls="text-info"
          />
        </div>

        {/* ANALISIS KEUANGAN: empat kelompok kartu deskriptif + edukasi */}
        <AnalisisKeuanganPanel
          uid={uid}
          transaksi={docs12}
          akunList={akunList}
          utangList={utangList}
          kategoriList={kategoriList}
        />

        {/* TREND CHART (Image 2 Reference Style) */}
        <div data-reveal="" className="neu-card rounded-2xl bg-[#E5E5E5] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-extrabold text-slate-800 tracking-tight">{trendTitle}</h3>
            <div className="flex items-center gap-2 text-xs">
              <LegendDot color="bg-[#36AE7C]" label={tr("pemasukan")} />
              <LegendDot color="bg-[#EB5353]" label={tr("pengeluaran")} />
              {!isMobileScreen && <LegendDot color="bg-[#187498]" label={tr("saldo")} />}
            </div>
          </div>
          <div className="neu-well relative rounded-2xl p-3 h-64 md:h-72">
            <canvas ref={chartRef} role="img" aria-label={trendTitle}></canvas>
            {/* Fase 6 (G01): alternatif teks grafik — canvas tidak terbaca
                pembaca layar, jadi data yang sama disajikan sebagai tabel
                tersembunyi (sr-only) yang bisa dijelajahi pembaca layar. */}
            <table className="sr-only">
              <caption>{trendTitle}</caption>
              <thead>
                <tr>
                  <th scope="col">{tr('tanggal')}</th>
                  <th scope="col">{tr('pemasukan')}</th>
                  <th scope="col">{tr('pengeluaran')}</th>
                  <th scope="col">{tr('saldo')}</th>
                </tr>
              </thead>
              <tbody>
                {tren.labels.map((label, i) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{formatRupiah(tren.dataIn[i] ?? 0)}</td>
                    <td>{formatRupiah(tren.dataOut[i] ?? 0)}</td>
                    <td>{formatRupiah(tren.dataSaldo[i] ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loading ? (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">
                {tr("memuat")}
              </div>
            ) : error ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
                <span className="material-symbols-outlined icon-2xl text-red-400">
                  error
                </span>
                <p className="text-sm font-semibold text-red-500">
                  {tr("gagal_statistik")}
                </p>
                <p className="max-w-md text-[11px] leading-snug text-slate-500">
                  {error}
                </p>
              </div>
            ) : ringkas.in_ + ringkas.out === 0 ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-slate-500">
                <span className="material-symbols-outlined icon-2xl text-slate-400">
                  query_stats
                </span>
                <p className="text-sm text-slate-500">
                  {tr("statistik_kosong")}
                </p>
              </div>
            ) : null}
          </div>
        </div>

        {/* BREAKDOWN KATEGORI */}
        <div className="flex flex-wrap items-center justify-between gap-1 px-1">
          {/* slate-400 hanya 2.51:1 di surface #f8faf9 — di bawah WCAG AA 4.5:1.
              slate-500 terukur 4.76:1. Ukuran 10px -> 11px (batas minimum
              teks kecil di skill UI/UX). */}
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {tr("breakdown_kategori")}
          </h3>
          <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
            {tr("klik_kategori_detail")}
          </span>
        </div>
        <div className="-mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <KategoriCard
            icon="trending_up"
            iconColor="text-incomeText"
            title={tr("pemasukan_per_kategori")}
            items={ringkas.pemasukan}
            total={ringkas.in_}
            jenis="in"
            onDblClick={bukaDetailKategori}
          />
          <KategoriCard
            icon="trending_down"
            iconColor="text-red-600"
            title={tr("pengeluaran_per_kategori")}
            items={ringkas.pengeluaran}
            total={ringkas.out}
            jenis="out"
            onDblClick={bukaDetailKategori}
          />
        </div>

        {/* CEK PENGELUARAN KATA KUNCI — total dari dokumen rentang aktif
            (sebulan penuh), kata utuh di catatan, pengeluaran saja.
            Per rekening hanya rincian sekunder. */}
        <div data-reveal="" className="clay clay-card clay-key-primary overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-200/60 px-5 py-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl clay-icon-tile clay-key-primary">
              <span className="material-symbols-outlined icon-md text-primary">
                search
              </span>
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-slate-800">
                {tr("cek_kata_kunci")}
              </h4>
              <p className="mt-0.5 text-xs text-textSecondary">
                {tr("cek_kata_kunci_desc")}
              </p>
            </div>
          </div>
          <div className="space-y-3 px-5 py-4">
            <div>
              <label
                htmlFor="cek-kata-kunci"
                className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500"
              >
                {tr("cek_kata_kunci_label")}
              </label>
              <input
                id="cek-kata-kunci"
                type="text"
                value={kataKunci}
                onChange={(e) => setKataKunci(e.target.value)}
                placeholder={tr("cek_kata_kunci_placeholder")}
                className="clay-input field-lg w-full text-sm"
                autoComplete="off"
              />
            </div>
            {/* Rekening sebagai dropdown (ClaySelect), bukan chip: daftar
                chip membengkak jadi 3 baris di 7 rekening dan makin jelek
                di atas 10 — dropdown membuka daftar yang bisa di-scroll. */}
            <div>
              <label
                htmlFor="cek-kata-kunci-rekening"
                className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500"
              >
                {tr("cek_kata_kunci_rekening")}
              </label>
              <ClaySelect
                id="cek-kata-kunci-rekening"
                value={akunKunci}
                onChange={setAkunKunci}
                options={[
                  { value: "semua", label: tr("cek_kata_kunci_semua") },
                  ...akunList.map((a) => ({ value: a.id, label: a.nama })),
                ]}
              />
            </div>
            {kataKunci.trim() === "" ? (
              <p className="text-center text-sm text-slate-500">
                {tr("cek_kata_kunci_kosong")}
              </p>
            ) : hasilKataKunci.jumlah === 0 ? (
              <p className="text-center text-sm text-slate-500">
                {tr("cek_kata_kunci_tidak_cocok", { kata: kataKunci.trim() })}
              </p>
            ) : (
              <>
                <div className="text-center">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {tr("cek_kata_kunci_total")}
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-slate-800">
                    {formatCurrency(hasilKataKunci.total, currency, locale)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {tr("cek_kata_kunci_ringkasan", {
                      n: hasilKataKunci.jumlah,
                      rata: formatCurrency(hasilKataKunci.rata, currency, locale),
                    })}
                  </p>
                </div>
                {akunKunci === "semua" && hasilKataKunci.perAkun.length > 1 && (
                  <div>
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {tr("cek_kata_kunci_per_rekening")}
                    </p>
                    {hasilKataKunci.perAkun.map((p) => {
                      const max = hasilKataKunci.perAkun[0].total;
                      const pct = Math.round((p.total / Math.max(1, max)) * 100);
                      const pctTotal =
                        hasilKataKunci.total > 0
                          ? Math.round((p.total / hasilKataKunci.total) * 100)
                          : 0;
                      return (
                        <div key={p.id} className="rounded-xl px-2.5 py-2">
                          <div className="flex min-w-0 items-center justify-between text-[11px] font-semibold">
                            <span className="truncate text-slate-700">{p.nama}</span>
                            <span className="text-slate-500">{pctTotal}%</span>
                          </div>
                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="progress-bar-fill h-full rounded-full bg-red-500"
                              style={{ width: `${pct}%` }}
                            ></div>
                          </div>
                          <p className="mt-0.5 text-right font-mono text-[10px] font-bold text-slate-500">
                            {formatCurrency(p.total || 0, currency, locale)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
                <ul className="divide-y divide-slate-200/60">
                  {hasilKataKunci.cocok.slice(0, 5).map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-800">
                          {t.catatan || katById[t.kategoriId] || "—"}
                        </p>
                        <p className="text-xs text-slate-500">
                          {(t.tanggal || "").slice(0, 10)}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-bold text-slate-700">
                        {formatRupiah(t.jumlah || 0, {
                          kursSnapshot: t.kursSnapshot,
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
                {hasilKataKunci.jumlah > 5 && (
                  <p className="text-center text-xs text-slate-500">
                    {tr("cek_kata_kunci_tampil", {
                      n: 5,
                      total: hasilKataKunci.jumlah,
                    })}
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        {/* INSIGHT KEUANGAN — hasil dari aturan deterministik.
           Kartu "Rekomendasi AI" lama (double-click -> alert) dihapus:
            tidak ada model, tidak ada API, tidak ada output. Yang tampil
            sekarang adalah hasil aturan murni atas angka yang sudah dihitung,
            jadi bisa diverifikasi dan diuji. Lihat src/features/statistik/_aturan.js */}
        <div data-reveal="" className="clay clay-card clay-key-primary overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-200/60 px-5 py-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl clay-icon-tile clay-key-primary">
              <span className="material-symbols-outlined icon-md text-primary">
                insights
              </span>
            </div>
            <div className="min-w-0">
              <h4 className="font-display text-base font-black tracking-tight text-slate-900">
                {tr("analisis_keuangan")}
              </h4>
              <p className="mt-0.5 text-xs font-bold text-primary-dark">
                {tr(mode === "bulanan" ? "analisis_temuan" : "analisis_temuan_tahun", { n: saran.length })}
              </p>
              <p className="mt-0.5 text-[11px] italic leading-relaxed text-textSecondary">{tr("analisis_edukasi_label")}</p>
            </div>
          </div>
          <ul className="grid grid-cols-1 gap-2 p-3 sm:p-4 lg:grid-cols-2">
            {saran.map((s_, idx) => {
              const gaya = TEMUAN_GAYA[s_.jenis] || TEMUAN_GAYA.info;
              const trenTurun = s_.jenis === "tren" && s_.nada === "positif";
              const utama = idx === 0;
              return (
                <li
                  key={idx}
                  className={`neu-inset min-w-0 rounded-2xl bg-[#E5E5E5] p-3 ${utama ? "lg:col-span-2" : ""}`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`clay-icon-tile ${trenTurun ? "clay-key-primary" : gaya.tile} flex h-9 w-9 shrink-0 items-center justify-center rounded-xl`}
                      aria-hidden="true"
                    >
                      <span className={`material-symbols-outlined icon-md ${trenTurun ? "text-primary" : gaya.ikonCls}`}>
                        {trenTurun ? "trending_down" : gaya.ikon}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10px] font-extrabold uppercase tracking-[0.14em] text-textSecondary">
                        {tr(`analisis_label_${s_.jenis || "info"}`)}
                      </span>
                      {s_.angka && (
                        <span
                          className={`mt-0.5 block truncate font-mono font-black leading-tight tracking-tight tabular-nums ${
                            utama ? "text-[26px]" : "text-xl"
                          } ${s_.jenis === "proyeksi" ? "italic text-slate-700" : kelasAngkaTemuan(s_.nada)}`}
                        >
                          {s_.angka}
                        </span>
                      )}
                    </span>
                  </div>
                  <p className={`mt-1.5 font-bold leading-snug text-slate-800 ${utama ? "text-[15px]" : "text-sm"}`}>
                    {s_.judul}
                  </p>
                  <p
                    className={`mt-0.5 text-xs leading-relaxed text-textSecondary ${
                      s_.jenis === "proyeksi" ? "italic" : ""
                    }`}
                  >
                    {s_.detail}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* MODAL DETAIL KATEGORI */}
      {detail && portalBody(
        <div
          className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setDetail(null)}
        >
          <div
            className="neu-card flex max-h-[85vh] w-full max-w-md flex-col rounded-3xl bg-[#E5E5E5] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex min-w-0 shrink-0 items-start justify-between gap-3 border-b border-black/5 pb-3">
              <div className="min-w-0">
                <h3 className="truncate text-base font-extrabold text-slate-800 tracking-tight">
                  {detail.kategori}
                </h3>
                <p className="mt-0.5 text-xs font-semibold text-slate-500">
                  {detail.labelPeriode}
                </p>
              </div>
              <button
                onClick={() => setDetail(null)}
                aria-label={tr("tutup_detail_kategori")}
                className="neu-btn flex h-8 w-8 items-center justify-center rounded-full bg-[#E5E5E5] text-slate-600 hover:text-slate-900"
              >
                <span className="material-symbols-outlined icon-md">close</span>
              </button>
            </div>
            <div className="flex-1 space-y-1.5 overflow-y-auto py-3">
              {detail.items.length === 0 ? (
                <p className="py-6 text-center text-sm font-semibold text-slate-500">
                  {tr("detail_kosong")}
                </p>
              ) : (
                detail.items.map((t) => {
                  const ak = akunById[t.akunId];
                  return (
                    <div
                      key={t.id}
                      className="flex min-w-0 items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-all hover:bg-black/[0.03]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-800">
                          {t.catatan || t.kategoriNama || detail.kategori}
                        </p>
                        <p className="text-[11px] font-semibold text-slate-500">
                          {ak?.nama || tr("tunai")} · {t.tanggal}
                        </p>
                      </div>
                      <p
                        className={`shrink-0 font-mono text-sm font-extrabold ${detail.jenis === "pemasukan" ? "text-primary" : "text-danger"}`}
                      >
                        {detail.jenis === "pemasukan" ? "+" : "−"}
                        {formatRupiah(t.jumlah || 0, { kursSnapshot: t.kursSnapshot })}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
            {/* Total Footer - Neumorphic Inset Well (No ugly white background) */}
            <div className="neu-inset mt-2 flex shrink-0 items-center justify-between rounded-2xl bg-[#E5E5E5] px-4 py-3">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                {tr(detail.jenis === "pemasukan" ? "total_pemasukan" : "total_pengeluaran")}
              </span>
              <span
                className={`font-mono text-base font-black tabular-nums ${detail.jenis === "pemasukan" ? "text-primary" : "text-danger"}`}
              >
                {(() => {
                  const { currency, locale } = uangAktif();
                  return formatCurrency(detail.total || 0, currency, locale);
                })()}
              </span>
            </div>
          </div>
        </div>,
      )}
    </section>
  );
}

function SummaryCard({ icon, label, value, pct, cls, aksenCls, banding }) {
  // pct null = tidak ada data pembanding (periode sebelumnya kosong) — jangan
  // menampilkan persen palsu "+100%", ganti teks netral.
  const { t: tr } = useBahasa();
  const { currency, locale } = uangAktif();
  const positif = (pct ?? 0) >= 0;
  const iconTrend =
    pct === null ? "trending_flat" : positif ? "trending_up" : "trending_down";
  const valNum = Number(value) || 0;
  return (
    // R-03 re-audit: prop `cls` dulu bernama `_cls` di definisi tapi tidak
    // pernah dipakai — kelas hero-* dari call site tidak pernah sampai ke DOM,
    // jadi pewarnaan .stat-card-val di index.css tidak pernah aktif.
    <div data-reveal="" className={`neu-card hero-card rounded-2xl bg-[#E5E5E5] p-4 ${cls ?? ""}`}>
      <div className="mb-2 flex items-center gap-2">
        <span
          className={`material-symbols-outlined icon-md ${aksenCls}`}
          style={{ fontVariationSettings: "'FILL' 1" }}
        >
          {icon}
        </span>
        <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
          {label}
        </p>
      </div>
      <p className={`font-mono text-lg font-black tracking-tight tabular-nums sm:text-xl lg:text-2xl ${aksenCls}`}>
        {valNum < 0 ? "-" : ""}{formatCurrency(Math.abs(valNum), currency, locale)}
      </p>
      <p
        className={`mt-1 flex items-center gap-1 text-[11px] font-semibold ${aksenCls}`}
      >
        <span className="material-symbols-outlined icon-2xs">{iconTrend}</span>
        {pct === null
          ? tr("belum_ada_data_sebelumnya")
          : `${pct === 0 ? "0%" : `${positif ? "+" : ""}${pct}%`} ${banding}`}
      </p>
    </div>
  );
}

function LegendDot({ color, label }) {
  return (
    <span className="neu-chip flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold text-slate-700 bg-[#E5E5E5]">
      <span className={`h-2.5 w-2.5 rounded-full ${color}`}></span>
      {label}
    </span>
  );
}

function KategoriCard({
  icon,
  iconColor,
  title,
  items,
  total,
  jenis,
  onDblClick,
}) {
  const { t: tr } = useBahasa();
  const { currency, locale } = uangAktif();
  const empty = items.length === 0;
  const max = Math.max(1, ...items.map((i) => i.total));
  return (
    <div data-reveal="" className="neu-card rounded-[22px] bg-[#E5E5E5] p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className={`material-symbols-outlined icon-md ${iconColor}`}>
          {icon}
        </span>
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      </div>
      {empty ? (
        <p className="py-8 text-center text-sm text-slate-500">
          {tr("belum_ada_data_kategori", {
            jenis: tr(jenis === "in" ? "pemasukan" : "pengeluaran"),
          })}
        </p>
      ) : (
        <div
          className="space-y-1 max-h-[380px] overflow-y-auto overscroll-contain pr-1 -mr-1"
          style={{ touchAction: "pan-y", WebkitOverflowScrolling: "touch" }}
        >
          {items.map((it) => {
            const pct = Math.round((it.total / max) * 100);
            const pctTotal =
              total > 0 ? Math.round((it.total / total) * 100) : 0;
            const barColor = jenis === "in" ? "bg-emerald-500" : "bg-red-500";
            return (
              <div
                key={it.id}
                onClick={() => onDblClick(jenis, it)}
                onDoubleClick={() => onDblClick(jenis, it)}
                className="cursor-pointer rounded-xl px-2.5 py-2 transition-all hover:bg-black/[0.03] hover:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.08),inset_-2px_-2px_4px_rgba(255,255,255,0.70)] active:scale-[0.98] active:shadow-[inset_3px_3px_6px_rgba(0,0,0,0.12),inset_-3px_-3px_6px_rgba(255,255,255,0.85)] select-none touch-manipulation"
                title={tr("ketuk_kategori_rincian")}
              >
                <div className="flex min-w-0 items-center justify-between text-[11px] font-semibold">
                  <span className="truncate text-slate-700">{it.nama}</span>
                  <span className="text-slate-500">{pctTotal}%</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`progress-bar-fill h-full rounded-full ${barColor}`}
                    style={{ width: `${pct}%` }}
                  ></div>
                </div>
                <p className="mt-0.5 text-right font-mono text-[10px] font-bold text-slate-500">
                  {formatCurrency(it.total || 0, currency, locale)}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
