import { signOut } from "firebase/auth";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import InstallButton from "./InstallButton.jsx";
import ModulSkeleton from "./ModulSkeleton.jsx";
import UserMenuSheet from "./UserMenuSheet.jsx";
import SyncConflictPopup from "./SyncConflictPopup.jsx";
import IndikatorSync from "./IndikatorSync.jsx";
import { alasanGagalSync, turunkanStatusSync } from "../lib/statusSync.js";
import { IS_DEMO_UID } from "../lib/mockData.js";
import { mintaStoragePersisten, statusBelumSync } from "../lib/outbox.js";
import { bersihkanLokalSaatLogout } from "../lib/supabaseSync.js";
import { DEBOUNCE_MUTASI_MS, INTERVAL_SYNC_MS, bacaSyncTerakhir, buatPenunda, cobaDenganBackoff, hitungJedaSync, perluSync, tulisSyncTerakhir } from "../lib/syncAntiBurst.js";
import { bacaSesi, logoutSupabase, pastikanProfil, pastikanSesiSegar, simpanSesi, tukarKodePkce, uidDariSesi } from "../lib/supabaseAuth.js";
import { buatAdaptorSupabase, konfigurasiSupabase } from "../lib/supabaseAdapter.js";
// Theme locked to Neumorphism
import { getFirebase, hapusCacheFirestoreLokal } from "../lib/firebase.js";
import { portalBody } from "../lib/portal.js";
import {
  detectCountryInfo,
  simpanNegaraManual,
  formatRupiah,
  parseTanggalIsoAman,
  tanggalTampil,
  NEGARA,
  EVENT_LOKASI,
  uangAktif,
} from "../lib/format.js";
import {
  EVENT_KURS,
  EVENT_BASIS_MATA_UANG,
  ambilRasioKurs,
  bacaStatusBasis,
  resetBasisMataUang,
  segarkanKursGlobal,
  statusKurs,
} from "../lib/kurs.js";
import { BAHASAS, useBahasa } from "../lib/i18n.js";
import { hapusAppLockPaksa, isAppLockAktif } from "../lib/appLock.js";
import { aksiTransaksiDariKeyboard } from "../lib/shortcutTransaksi.js";
import { AppLockSetupModal } from "./AppLockGate.jsx";

// Lazy-load per modul. Shell merender 4 tab + 4 aside panel; sebelumnya semuanya
// masuk bundle utama, jadi chart.js (via StatistikView) ikut terunduh walau user
// cuma membuka tab Transaksi. Modal pun lazy: tidak ada yang perlu menarik jsPDF
// sebelum user benar-benar menekan tombol Ekspor.
const TransaksiView = lazy(
  () => import("../features/transaksi/TransaksiView.jsx"),
);
const BudgetView = lazy(() => import("../features/budget/BudgetView.jsx"));
const UtangView = lazy(() => import("../features/utang/UtangView.jsx"));
const StatistikView = lazy(
  () => import("../features/statistik/StatistikView.jsx"),
);
const RightPanel = lazy(() => import("../features/transaksi/RightPanel.jsx"));
const StatistikAsidePanel = lazy(
  () => import("../features/statistik/StatistikAsidePanel.jsx"),
);
const BudgetAsidePanel = lazy(
  () => import("../features/budget/BudgetAsidePanel.jsx"),
);
const UtangAsidePanel = lazy(
  () => import("../features/utang/UtangAsidePanel.jsx"),
);
const BackupModal = lazy(() => import("../features/backup/BackupModal.jsx"));
const HalamanKonflik = lazy(() => import("../features/konflik/HalamanKonflik.jsx"));
const ExportPdfModal = lazy(
  () => import("../features/laporan/ExportPdfModal.jsx"),
);

const TABS = [
  { id: "transaksi", key: "nav_transaksi", icon: "home", fase: 2 },
  { id: "statistik", key: "nav_statistik", icon: "monitoring", fase: 4 },
  { id: "budget", key: "nav_rekening", icon: "wallet", fase: 3 },
  { id: "utang", key: "nav_utang", icon: "handshake", fase: 3 },
];

function Avatar({ user, size = "h-9 w-9 text-sm" }) {
  if (user.photoURL) {
    return (
      <img
        src={user.photoURL}
        alt=""
        className={`${size} rounded-full object-cover`}
        referrerPolicy="no-referrer"
      />
    );
  }
  const inisial = (user.displayName || user.email || "?")
    .charAt(0)
    .toUpperCase();
  return (
    <div
      className={`${size} flex items-center justify-center rounded-full bg-[var(--color-neu-income)] font-extrabold text-white`}
    >
      {inisial}
    </div>
  );
}

// Ikon nav bawah mobile — pill clay di belakang ikon (aktif = inset), tanpa label
// (GAS menyembunyikan label di bawah md), warna mengikuti tab.
function dispatchAksi(type) {
  window.dispatchEvent(
    new CustomEvent("myduit:aksi-cepat", { detail: { type } }),
  );
}

function NavIkona({ t, active, onClick }) {
  const { t: tr } = useBahasa();
  const label = tr(t.key);
  // Bottom nav mobile: label teks selalu tampil, ikon terisi (FILL 1) + pil inset saat aktif
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`nav-item group relative flex h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl py-0 transition-all active:scale-95 touch-manipulation ${
        active ? "text-[var(--color-neu-income)]" : "text-textSecondary"
      }`}
    >
      <span
        className={`nav-icon-wrap ${active ? "nav-icon-active" : "nav-icon-inactive"}`}
      >
        <span
          className="material-symbols-outlined icon-lg"
          style={{
            fontVariationSettings: active
              ? "'FILL' 1, 'wght' 600"
              : "'FILL' 0, 'wght' 400, 'GRAD' 0",
          }}
        >
          {t.icon}
        </span>
      </span>
      <span
        className={`w-full shrink-0 whitespace-nowrap text-center text-[11px] leading-tight ${active ? "font-extrabold" : "font-semibold"}`}
      >
        {label}
      </span>
      {/* Titik indikator aktif — sinyal kedua selain warna (ramah buta warna) */}
      <span
        className={`h-1 w-1 rounded-full transition-opacity ${active ? "bg-current opacity-100" : "opacity-0"}`}
      />
    </button>
  );
}

// ===== Sidebar Insight Cards (subscribe event dari view terkait) =====

const TIPS_KEUANGAN = [
  "tips_1",
  "tips_2",
  "tips_3",
  "tips_4",
  "tips_5",
  "tips_6",
  "tips_7",
  "tips_8",
  "tips_9",
  "tips_10",
];

function functionTipHarian(tr) {
  const doy = Math.floor(
    (Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 86400000,
  );
  return tr(TIPS_KEUANGAN[doy % TIPS_KEUANGAN.length]);
}

function SidebarInsightStatistik() {
  const { t: tr } = useBahasa();
  const [data, setData] = useState(null);
  useEffect(() => {
    function onUpdate(e) {
      setData(e.detail);
    }
    window.addEventListener("myduit:sidebar-statistik-update", onUpdate);
    return () =>
      window.removeEventListener("myduit:sidebar-statistik-update", onUpdate);
  }, []);

  const streak = data?.streak ?? 0;
  const last = data?.last ?? "";

  return (
    <div
      id="sidebarStatistikInsightCard"
      className="view-panel-enter clay clay-card clay-key-blue mb-3 mt-2 flex w-full min-w-0 shrink-0 flex-col gap-2 rounded-[18px] p-4"
    >
      <div className="flex items-center gap-2">
        <span
          className="material-symbols-outlined icon-sm text-primary"
          style={{ fontVariationSettings: '"FILL" 1' }}
        >
          local_fire_department
        </span>
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
          {tr("streak_label")}
        </p>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="font-mono font-extrabold text-xl text-[var(--color-neu-income)]">
          {streak}
        </span>
        <span className="text-[11px] font-semibold text-textSecondary">
          {tr("streak_hari")}
        </span>
      </div>
      <p className="text-[10px] font-medium text-textSecondary">
        {(() => {
          const dLast = parseTanggalIsoAman(last);
          if (!dLast) return last ? tr("catatan_terakhir", { tanggal: last }) : tr("belum_ada_catatan_periode");
          return tr("catatan_terakhir", { tanggal: tanggalTampil(last) });
        })()}
      </p>
      <div className="h-px bg-slate-200/70"></div>
      <div className="flex items-start gap-2">
        <span
          className="material-symbols-outlined icon-sm text-amber-600 shrink-0"
          style={{ fontVariationSettings: '"FILL" 1' }}
        >
          tips_and_updates
        </span>
        <p className="text-[11px] leading-snug text-slate-600">
          {functionTipHarian(tr)}
        </p>
      </div>
    </div>
  );
}

function SidebarInsightBudget() {
  const { t: tr } = useBahasa();
  const [data, setData] = useState(null);
  useEffect(() => {
    function onUpdate(e) {
      setData(e.detail);
    }
    window.addEventListener("myduit:sidebar-insight-budget", onUpdate);
    return () =>
      window.removeEventListener("myduit:sidebar-insight-budget", onUpdate);
  }, []);

  const totalLimit = data?.totalLimit ?? 0;
  const terpakai = data?.totalTerpakai ?? 0;
  const persen = data?.persen ?? 0;
  const hampirHabis = data?.kategoriTerdikit;

  return (
    <div
      id="sidebarBudgetInsightCard"
      className="view-panel-enter clay clay-card clay-key-blue mb-3 mt-2 flex w-full min-w-0 shrink-0 flex-col gap-2 rounded-[18px] p-4"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          className="material-symbols-outlined icon-sm text-blue-600 shrink-0"
          style={{ fontVariationSettings: '"FILL" 1' }}
        >
          insights
        </span>
        <p className="truncate text-[10px] font-bold uppercase tracking-wider text-slate-500">
          {tr("insight_budget")}
        </p>
      </div>
      {totalLimit > 0 ? (
        <>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
            <span className="font-mono font-extrabold text-xl text-blue-600">
              {persen}%
            </span>
            <span className="text-[11px] font-semibold text-textSecondary">
              {tr("budget_terpakai_bulan_ini")}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`progress-bar-fill h-full rounded-full ${persen > 100 ? "bg-red-400" : persen >= 80 ? "bg-amber-400" : "bg-primary"}`}
              style={{ width: `${Math.min(100, persen)}%` }}
            />
          </div>
          <p className="break-words text-[10px] font-medium leading-snug text-textSecondary">
            {formatRupiah(terpakai)} / {formatRupiah(totalLimit)}
          </p>
          {hampirHabis && (
            <>
              <div className="h-px bg-slate-200/70"></div>
              <div className="flex min-w-0 items-start gap-2">
                <span
                  className="material-symbols-outlined icon-sm text-amber-600 shrink-0"
                  style={{ fontVariationSettings: '"FILL" 1' }}
                >
                  warning
                </span>
                <p className="min-w-0 break-words text-[11px] leading-snug text-slate-600">
                  <span className="font-bold text-slate-700">
                    {hampirHabis.nama}
                  </span>{" "}
                  {tr("hampir_limit_persen", { persen: hampirHabis.persen })}
                </p>
              </div>
            </>
          )}
        </>
      ) : (
        <p className="break-words text-[11px] leading-snug text-slate-600">
          {tr("budget_kosong_insight")}
        </p>
      )}
    </div>
  );
}

function SidebarInsightUtang() {
  const { t: tr } = useBahasa();
  const [data, setData] = useState(null);
  useEffect(() => {
    function onUpdate(e) {
      setData(e.detail);
    }
    window.addEventListener("myduit:sidebar-utang-update", onUpdate);
    return () =>
      window.removeEventListener("myduit:sidebar-utang-update", onUpdate);
  }, []);

  const bulan = data?.bulanEstimasi;
  const perkiraan = data?.perkiraan ?? "—";
  const terbesar = data?.terbesar;

  return (
    <div
      id="sidebarUtangInfoCard"
      className="view-panel-enter clay clay-card clay-key-danger mb-3 mt-2 flex w-full min-w-0 shrink-0 flex-col gap-2 rounded-[18px] p-4"
    >
      <div className="flex items-center gap-2">
        <span
          className="material-symbols-outlined icon-sm text-red-600"
          style={{ fontVariationSettings: '"FILL" 1' }}
        >
          flag
        </span>
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
          {tr("insight_utang")}
        </p>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="font-mono font-extrabold text-xl text-red-600">
          {bulan ? `≈${bulan}` : "—"}
        </span>
        <span className="text-[11px] font-semibold text-textSecondary">
          {tr("utang_bulan_lagi")}
        </span>
      </div>
      <p className="text-[10px] font-medium text-textSecondary">{perkiraan}</p>
      <div className="h-px bg-slate-200/70"></div>
      <div className="flex min-w-0 items-start gap-2">
        <span
          className="material-symbols-outlined icon-sm text-amber-600 shrink-0"
          style={{ fontVariationSettings: '"FILL" 1' }}
        >
          warning
        </span>
        <div className="min-w-0">
          <p className="truncate text-[11px] font-bold text-slate-700">
            {terbesar?.nama ?? "—"}
          </p>
          <p className="text-[10px] font-medium text-textSecondary">
            {terbesar
              ? tr("utang_sisa_nominal", { nominal: formatRupiah(terbesar.sisa ?? 0) })
              : tr("tidak_ada_utang_aktif")}
          </p>
        </div>
      </div>
    </div>
  );
}

// Modal pilih lokasi & Money Changer — dibuka dari foto profil (sidebar kiri / header mobile).
// Hasil pilihan dipakai detectCurrency() & detectCountryInfo() lewat localStorage.
function LokasiModal({ open, onClose, aktifCode, otomatis }) {
  const { bahasa, setBahasa, t: tr } = useBahasa();
  const [infoKurs, setInfoKurs] = useState(() => statusKurs());
  const [statusBasis, setStatusBasis] = useState(() => bacaStatusBasis());
  const [memuat, setMemuat] = useState(false);
  const [pinAktif, setPinAktif] = useState(() => isAppLockAktif());
  const [pinModal, setPinModal] = useState({ open: false, mode: "enable" });

  useEffect(() => {
    if (!open) return;
    setInfoKurs(statusKurs());
    setStatusBasis(bacaStatusBasis());
    setPinAktif(isAppLockAktif());
    const onKurs = () => setInfoKurs(statusKurs());
    const onBasis = () => setStatusBasis(bacaStatusBasis());
    window.addEventListener(EVENT_KURS, onKurs);
    window.addEventListener(EVENT_BASIS_MATA_UANG, onBasis);
    let batal = false;
    setMemuat(true);
    segarkanKursGlobal()
      .then(() => {
        if (!batal) setInfoKurs(statusKurs());
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => {
      batal = true;
      window.removeEventListener(EVENT_KURS, onKurs);
      window.removeEventListener(EVENT_BASIS_MATA_UANG, onBasis);
    };
  }, [open]);

  if (!open) return null;
  const daftar = Object.entries(NEGARA).sort((a, b) =>
    a[1].nama.localeCompare(b[1].nama),
  );
  const basis = statusBasis.basis || infoKurs.basis || "IDR";
  const aktifCurrency = uangAktif().currency || "IDR";
  const patokanKe = aktifCurrency !== basis ? aktifCurrency : (basis === "USD" ? "IDR" : "USD");
  const laju = ambilRasioKurs("USD", patokanKe === "USD" ? basis : patokanKe);
  const lajuUsdIdr = ambilRasioKurs("USD", "IDR");
  // Rasio bisa NaN bila kurs mata uang terkait tidak diketahui (data lama/corrupt);
  // jangan tampilkan "NaN" — sembunyikan label kurs sampai kurs berhasil dimuat.
  const labelKurs =
    !Number.isFinite(laju) || !Number.isFinite(lajuUsdIdr)
      ? ""
      : patokanKe === "IDR" || basis === "IDR"
        ? `1 USD ≈ Rp${Math.round(lajuUsdIdr).toLocaleString("id-ID")}`
        : `1 USD ≈ ${laju.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${patokanKe === "USD" ? basis : patokanKe}`;

  function perbaruiManual() {
    if (memuat) return;
    setMemuat(true);
    segarkanKursGlobal({ paksa: true })
      .then(() => setInfoKurs(statusKurs()))
      .finally(() => setMemuat(false));
  }

  function pilih(code) {
    simpanNegaraManual(code);
    segarkanKursGlobal().catch(() => {});
    onClose();
  }
  return portalBody(
    <div
      className="modal-backdrop-wrap fixed inset-0 z-[10000] flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="clay-sheet clay-key-primary modal-sheet-bottom flex max-h-[90vh] w-full flex-col overflow-hidden sm:max-w-sm"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 pb-4 pt-5">
          <div className="min-w-0">
            <h3 className="text-lg font-extrabold text-slate-800">
              {tr("judul_lokasi_bahasa")}
            </h3>
            <p className="mt-0.5 text-[11px] font-semibold text-textSecondary">
              {otomatis
                ? tr("subjudul_otomatis")
                : tr("subjudul_manual", { basis })}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label={tr("tutup")}
            className="clay-chip clay-key-neutral flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:text-slate-600"
          >
            <span className="material-symbols-outlined icon-lg">close</span>
          </button>
        </div>

        {/* Pemilih Bahasa Sistem (ID / EN) */}
        <div className="shrink-0 border-b border-slate-100/80 px-5 py-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {tr("bahasa_sistem")}
          </span>
          <div className="flex items-center gap-1.5">
            {BAHASAS.map((b) => {
              const aktif = bahasa === b.code;
              return (
                <button
                  key={b.code}
                  type="button"
                  onClick={() => setBahasa(b.code)}
                  className={`neu-chip flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold transition-all ${
                    aktif ? "solid-primary text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>{b.flag}</span>
                  <span>{b.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Keamanan Kunci PIN Lokal */}
        <div className="shrink-0 border-b border-slate-100/80 px-5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined icon-sm text-info">lock</span>
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 truncate">
              {tr("pin_label")}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPinModal({ open: true, mode: pinAktif ? "disable" : "enable" })}
            className={`neu-chip flex h-7 items-center gap-1 rounded-full px-3 text-[11px] font-bold transition-all ${
              pinAktif
                ? "bg-emerald-100 text-emerald-800 hover:bg-red-50 hover:text-red-700"
                : "text-slate-700 hover:text-slate-900"
            }`}
          >
            <span>{pinAktif ? `${tr("pin_status_aktif")} · ${tr("pin_matikan")}` : tr("pin_atur")}</span>
          </button>
        </div>

        {/* Penjelasan Basis Database vs Lensa Tampilan */}
        <div className="shrink-0 border-b border-slate-100/80 bg-blue-50/70 px-5 py-2 text-[11px] font-semibold leading-snug text-blue-800">
          {!statusBasis.terkunci
            ? tr("akun_kosong_info")
            : tr("lensa_penjelasan", { basis, aktif: aktifCurrency })}
        </div>

        {/* Kartu Kurs Global Live */}
        <div className="shrink-0 border-b border-slate-100/80 bg-slate-50/70 px-5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${infoKurs.isFallback ? "bg-amber-500" : "bg-emerald-500"}`}
              />
              <span className="font-mono text-[11px] font-bold text-slate-700 truncate">
                {labelKurs}
              </span>
            </div>
            <p className="text-[10px] font-semibold text-slate-400 truncate">
              {memuat
                ? tr("kurs_memuat")
                : infoKurs.isFallback
                  ? tr("kurs_cadangan")
                  : tr(infoKurs.frekuensi === "intraday" ? "kurs_intraday" : "kurs_harian", {
                      source: infoKurs.source,
                      waktu: new Date(infoKurs.sourceUpdatedAt || infoKurs.fetchedAt).toLocaleString(
                        bahasa === "en" ? "en-GB" : "id-ID",
                        { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
                      ),
                    })}
            </p>
          </div>
          <button
            type="button"
            onClick={perbaruiManual}
            disabled={memuat}
            title={tr("perbarui_kurs_title")}
            className="neu-chip flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[10px] font-bold text-slate-600 hover:text-slate-900 disabled:opacity-50"
          >
            <span className={`material-symbols-outlined icon-xs ${memuat ? "animate-spin" : ""}`}>
              refresh
            </span>
            {tr("perbarui_kurs")}
          </button>
        </div>
        <div className="space-y-2 overflow-y-auto px-5 py-4">
          {daftar.map(([code, n]) => {
            const pilihan = !otomatis && code === aktifCode;
            return (
              <button
                key={code}
                type="button"
                onClick={() => pilih(code)}
                className={`clay-btn ${pilihan ? "clay-key-primary solid-primary text-white" : "clay-key-neutral text-slate-700"} btn-lg flex w-full items-center gap-3`}
              >
                <span className="text-base leading-none">{n.bendera}</span>
                <span className="min-w-0 flex-1 truncate text-left">
                  {n.nama}
                </span>
                <span
                  className={`font-mono text-xs font-bold ${pilihan ? "text-white/90" : "text-textSecondary"}`}
                >
                  {n.symbol}
                </span>
                {pilihan && (
                  <span className="material-symbols-outlined icon-md">
                    check
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="shrink-0 border-t border-slate-100 px-5 py-4">
          <button
            onClick={() => pilih("")}
            disabled={otomatis}
            className="clay-btn clay-btn-secondary btn-md w-full text-textSecondary disabled:opacity-50"
          >
            <span className="material-symbols-outlined icon-md">
              my_location
            </span>
            {tr("deteksi_otomatis")}
          </button>
        </div>
        <AppLockSetupModal
          open={pinModal.open}
          mode={pinModal.mode}
          onClose={() => setPinModal({ open: false, mode: "enable" })}
          onStatusChange={(next) => setPinAktif(next)}
        />
      </div>
    </div>,
  );
}

export default function Shell({ user }) {
  const { t: tr } = useBahasa();
  const [tab, setTab] = useState("transaksi");
  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  // Fakta indikator status sync: antrean outbox + konflik (statusBelumSync),
  // sync yang benar-benar jalan, kegagalan terakhir, dan penanda sync
  // terakhir. Keadaan tampil diturunkan murni di lib/statusSync.js.
  // Demo tidak pernah mengklaim tersinkron; backend Firestore lama tidak
  // punya outbox Supabase, jadi indikatornya tidak ditampilkan di sana.
  const demoSync = IS_DEMO_UID(user.uid);
  const [supabaseAktifSync] = useState(() => {
    try { return konfigurasiSupabase().aktif; } catch { return false; }
  });
  const tampilIndikatorSync = demoSync || supabaseAktifSync;
  const [faktaSync, setFaktaSync] = useState({
    pending: null, konflik: 0, berjalan: false, gagal: false, alasanGagal: null,
    gagalPeriksa: false, terakhirSync: null,
  });
  const segarkanFaktaSync = useCallback(async () => {
    if (demoSync || !supabaseAktifSync) return;
    const belum = await statusBelumSync(user.uid).catch(() => null);
    setFaktaSync((f) => ({
      ...f,
      pending: belum && !belum.gagalPeriksa ? belum.pending : f.pending,
      konflik: belum && !belum.gagalPeriksa ? belum.konflik : f.konflik,
      gagalPeriksa: !!belum?.gagalPeriksa,
      terakhirSync: bacaSyncTerakhir(localStorage, user.uid),
    }));
  }, [demoSync, supabaseAktifSync, user.uid]);
  const statusSync = turunkanStatusSync({ online, demo: demoSync, ...faktaSync });
  // Chip sync mobile: dirender tiap modul di kanan baris judulnya (bukan
  // baris sendiri di atas judul). Desktop tetap di sidebar.
  const indikatorSyncMobile = tampilIndikatorSync ? (
    <IndikatorSync
      status={statusSync}
      terakhirSync={faktaSync.terakhirSync}
      onCobaLagi={() => sinkronSupabaseAktif(null, "mutasi")}
      onBukaKonflik={() => setHalamanKonflik(true)}
    />
  ) : null;
  const [backupOpen, setBackupOpen] = useState(false);
  const [halamanKonflik, setHalamanKonflik] = useState(false);
  useEffect(() => { segarkanFaktaSync(); }, [halamanKonflik, segarkanFaktaSync]);
  useEffect(() => {
    const buka = () => setHalamanKonflik(true);
    window.addEventListener("myduit:buka-konflik", buka);
    return () => window.removeEventListener("myduit:buka-konflik", buka);
  }, []);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [lokasiOpen, setLokasiOpen] = useState(false);
  
  const [fabDial, setFabDial] = useState(false);
  useEffect(() => { setFabDial(false); }, [tab]);
  // Sync Supabase per pemicu (kebijakan waktu di syncAntiBurst.js):
  // mount, kembali online, aplikasi kembali fokus/terlihat, interval
  // selagi terlihat, dan sesudah mutasi lokal (op langsung naik, tidak
  // menunggu reload — akar keluhan "sync lama" 11 Des 2026). Sesi
  // di-refresh dulu bila token kedaluwarsa/mendekati kedaluwarsa (F-09);
  // penjaga ref mencegah dua sync bersamaan mendorong outbox yang sama,
  // dan mutasi yang datang selagi sync jalan mengantre satu putaran lagi
  // supaya tidak hilang pemicunya. Gagal sementara (429/5xx/jaringan)
  // di-backoff maks 3 percobaan; data lokal tetap aman.
  const sinkronBerjalanRef = useRef(false);
  const sinkronUlangRef = useRef(false);
  // Konflik yang sudah pernah dimunculkan + toast gerbang yang sudah
  // tampil: sync interval tidak boleh membuka ulang halaman konflik yang
  // baru ditutup pengguna atau mengulang toast yang sama tiap menit.
  const konflikDikenalRef = useRef(new Set());
  const toastMigrasiRef = useRef(false);
  const penundaSyncRef = useRef(buatPenunda());
  async function sinkronSupabaseAktif(sesiAwal = null, pemicu = "mount") {
    if (sinkronBerjalanRef.current) {
      if (pemicu === "mutasi") sinkronUlangRef.current = true;
      return;
    }
    const penyimpanan = typeof localStorage !== "undefined" ? localStorage : null;
    const uidAwal = sesiAwal?.user?.id || uidDariSesi(bacaSesi());
    let belum = null;
    if (uidAwal) {
      try { belum = await statusBelumSync(uidAwal); } catch { belum = null; }
      if (!perluSync({
        penyimpanan, uid: uidAwal, pemicu,
        adaOpTertunda: (belum?.pending || 0) > 0,
        adaKonflik: (belum?.konflik || 0) > 0,
      })) { segarkanFaktaSync(); return; }
    }
    const lanjut = await penundaSyncRef.current.tunggu(
      hitungJedaSync({ adaOpTertunda: (belum?.total || 0) > 0, pemicu }),
    );
    if (!lanjut) { segarkanFaktaSync(); return; }
    if (sinkronBerjalanRef.current) {
      if (pemicu === "mutasi") sinkronUlangRef.current = true;
      return;
    }
    sinkronBerjalanRef.current = true;
    try {
      const cfg = konfigurasiSupabase();
      if (!cfg.aktif) return;
      const sesi = await pastikanSesiSegar({
        url: cfg.url, anonKey: cfg.anonKey, sesi: sesiAwal || bacaSesi(),
      });
      if (!sesi?.access_token) {
        // Sesi Supabase hilang/kedaluwarsa: sebut sebabnya, jangan diam
        // (indikator gagal lama menetap dan terlihat seperti jaringan).
        if (!demoSync) setFaktaSync((f) => ({ ...f, gagal: true, alasanGagal: "login" }));
        return;
      }
      // Profil cukup dipastikan sekali per user per perangkat (barisnya
      // tidak hilang sesudah dibuat); penanda persisten menghemat 1 RTT
      // berurutan sebelum push/pull di tiap buka aplikasi.
      const kunciProfil = `myduit:profil-siap:${sesi.user?.id || ""}`;
      if (sesi.user && !penyimpanan?.getItem(kunciProfil)) {
        const siap = await pastikanProfil({ url: cfg.url, anonKey: cfg.anonKey, token: sesi.access_token, user: sesi.user }).then(() => true).catch(() => false);
        if (siap) { try { penyimpanan?.setItem(kunciProfil, "1"); } catch { /* sync tetap jalan */ } }
      }
      setFaktaSync((f) => ({ ...f, berjalan: true, gagal: false, alasanGagal: null }));
      const { sinkronSupabase } = await import("../lib/supabaseSync.js");
      const hasil = await cobaDenganBackoff(() => sinkronSupabase(
        buatAdaptorSupabase({ url: cfg.url, anonKey: cfg.anonKey, token: sesi.access_token }),
        uidDariSesi(sesi),
      ), {
        // Tidur backoff adalah jeda, bukan menyinkronkan: indikator turun
        // ke menunggu/gagal selama menunggu, naik lagi saat percobaan jalan.
        tidur: async (ms) => {
          setFaktaSync((f) => ({ ...f, berjalan: false }));
          await new Promise((r) => setTimeout(r, ms));
          setFaktaSync((f) => ({ ...f, berjalan: true, gagal: false, alasanGagal: null }));
        },
      });
      if (hasil.gagal) {
        // Push berhenti karena galat: jangan catat sebagai sync terakhir.
        // Alasan sebenarnya ikut dicatat supaya panel detail tidak
        // menuduh jaringan untuk semua sebab.
        setFaktaSync((f) => ({
          ...f, gagal: true,
          alasanGagal: alasanGagalSync(hasil.gagal, { online: navigator.onLine }),
        }));
      } else {
        tulisSyncTerakhir(penyimpanan, uidDariSesi(sesi));
        setFaktaSync((f) => ({ ...f, gagal: false, alasanGagal: null, terakhirSync: Date.now() }));
      }
      const idKonflik = (hasil.konflikTersimpan || []).map((k) => k.opId);
      if (idKonflik.some((id) => !konflikDikenalRef.current.has(id))) {
        setHalamanKonflik(true);
      }
      konflikDikenalRef.current = new Set(idKonflik);
    } catch (e) {
      setFaktaSync((f) => ({
        ...f, gagal: true,
        alasanGagal: alasanGagalSync(e, { online: navigator.onLine }),
      }));
      // Gerbang versi migrasi: user harus tahu sinkronisasi ditahan
      // karena server belum lengkap, bukan gagal diam-diam.
      if (!toastMigrasiRef.current && String(e?.message || "").startsWith("MIGRASI_BELUM_LENGKAP")) {
        toastMigrasiRef.current = true;
        window.dispatchEvent(new CustomEvent("myduit:toast", { detail: { type: "error", msg: tr("sinkron_migrasi_ditahan") } }));
      }
      /* backend Supabase opsional; Firestore tetap jalan */
    } finally {
      sinkronBerjalanRef.current = false;
      setFaktaSync((f) => ({ ...f, berjalan: false }));
      segarkanFaktaSync();
      if (sinkronUlangRef.current) {
        sinkronUlangRef.current = false;
        sinkronSupabaseAktif(null, "mutasi");
      }
    }
  }
  useEffect(() => {
    // Salin ref sekali: cleanup memakai salinan, bukan ref yang bisa berubah.
    const penunda = penundaSyncRef.current;
    mintaStoragePersisten();
    segarkanFaktaSync();
    (async () => {
      try {
        const cfg = konfigurasiSupabase();
        const code = new URLSearchParams(window.location.search).get("code");
        // PKCE satu-satunya jalur callback (audit V-03). Token yang terlanjur
        // datang lewat hash tidak dipakai; hash dibersihkan dari URL.
        let sesi = null;
        if (code && cfg.url && cfg.anonKey) {
          sesi = await tukarKodePkce({ url: cfg.url, anonKey: cfg.anonKey, code });
        }
        if (sesi || window.location.hash.includes("access_token")) {
          if (sesi) simpanSesi(sesi);
          history.replaceState(null, "", window.location.pathname);
        }
        await sinkronSupabaseAktif(sesi || bacaSesi());
      } catch {
        /* backend Supabase opsional; Firestore tetap jalan */
      }
    })();
    return () => penunda?.batalkan();
  }, [segarkanFaktaSync]);

  // Pintasan keyboard tambah transaksi (Ctrl+Alt+I pemasukan,
  // Ctrl+Alt+E pengeluaran) — memakai jalur aksi cepat yang sama dengan
  // tombol panel kanan, jadi tidak ada logika form yang diduplikasi.
  // TransaksiView dilepas dari DOM saat tab lain aktif, jadi pindah dulu
  // ke tab Transaksi lalu dispatch di frame berikutnya setelah listener
  // `myduit:aksi-cepat` terpasang kembali.
  useEffect(() => {
    function onShortcutTransaksi(event) {
      const aksi = aksiTransaksiDariKeyboard(event);
      if (!aksi) return;

      // Hindari modal bertumpuk atau perubahan jenis transaksi tanpa sengaja.
      if (document.querySelector(".modal-backdrop-wrap")) return;

      event.preventDefault();
      if (tab === "transaksi") {
        dispatchAksi(aksi);
        return;
      }
      setTab("transaksi");
      requestAnimationFrame(() => {
        dispatchAksi(aksi);
      });
    }

    window.addEventListener("keydown", onShortcutTransaksi);
    return () => {
      window.removeEventListener("keydown", onShortcutTransaksi);
    };
  }, [tab]);
  const [filterLabel, setFilterLabel] = useState("");
  const aktif = TABS.find((t) => t.id === tab);
  const mainScrollRef = useRef(null);

  // Info negara + mata uang untuk indikator lokasi di sidebar kiri.
  // Sumber: pilihan manual pengguna (localStorage) > timezone perangkat.
  const [, setKursVer] = useState(0);
  const [countryInfo, setCountryInfo] = useState(() =>
    detectCountryInfo(navigator.language || "id-ID"),
  );
  useEffect(() => {
    const onLokasi = () => {
      setCountryInfo(detectCountryInfo(navigator.language || "id-ID"));
      setKursVer((v) => v + 1);
    };
    const onKurs = () => setKursVer((v) => v + 1);
    window.addEventListener(EVENT_LOKASI, onLokasi);
    window.addEventListener(EVENT_KURS, onKurs);
    return () => {
      window.removeEventListener(EVENT_LOKASI, onLokasi);
      window.removeEventListener(EVENT_KURS, onKurs);
    };
  }, []);
  const countryFlag = countryInfo.bendera;
  // Nama dibaca ulang dari katalog (getter kamus), bukan salinan state saat
  // mount — kalau tidak, ganti bahasa menyisakan nama negara bahasa lama.
  const countryNama = NEGARA[countryInfo.code]?.nama ?? countryInfo.nama;
  const currencySymbol = countryInfo.symbol;

  // Setiap pindah tab, scroll main content kembali ke atas (smooth).
  useEffect(() => {
    const el = mainScrollRef.current;
    if (el && typeof el.scrollTo === "function") {
      el.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [tab]);

  useEffect(() => {
    const onLabel = (e) => setFilterLabel(e.detail?.label ?? "");
    const onPdf = () => setPdfOpen(true);
    const onLokasi = () => setLokasiOpen(true);
    window.addEventListener("myduit:filter-label", onLabel);
    window.addEventListener("myduit:export-pdf", onPdf);
    window.addEventListener("myduit:buka-lokasi", onLokasi);
    return () => {
      window.removeEventListener("myduit:filter-label", onLabel);
      window.removeEventListener("myduit:export-pdf", onPdf);
      window.removeEventListener("myduit:buka-lokasi", onLokasi);
    };
  }, []);

  useEffect(() => {
    const on = () => {
      setOnline(true);
      segarkanFaktaSync();
      segarkanKursGlobal().catch(() => {});
      sinkronSupabaseAktif(null, "online");
    };
    const off = () => { setOnline(false); segarkanFaktaSync(); };
    // Pindah perangkat = aplikasi ini kembali fokus/terlihat: tarik
    // perubahan perangkat lain sekarang, bukan menunggu reload. Jarak
    // minimum pemicu pasif dijaga perluSync supaya tidak jadi polling.
    const fokus = () => { if (!document.hidden) sinkronSupabaseAktif(null, "fokus"); };
    // Mutasi lokal: debounce pendek supaya catat beruntun naik satu batch.
    let timerMutasi = null;
    const opTertunda = () => {
      // Op baru masuk antrean: tampil menunggu selama debounce, bukan
      // menyinkronkan dan bukan tersinkron.
      segarkanFaktaSync();
      clearTimeout(timerMutasi);
      timerMutasi = setTimeout(() => sinkronSupabaseAktif(null, "mutasi"), DEBOUNCE_MUTASI_MS);
    };
    // Aplikasi terbuka dan terlihat terus: delta pull berkursor yang
    // kosong hanya 7 respons kecil, jadi interval ini murah; tab
    // tersembunyi/offline tidak menembak apa pun.
    const interval = setInterval(() => {
      if (!document.hidden && navigator.onLine) sinkronSupabaseAktif(null, "interval");
    }, INTERVAL_SYNC_MS);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("focus", fokus);
    document.addEventListener("visibilitychange", fokus);
    window.addEventListener("myduit:op-tertunda", opTertunda);
    return () => {
      clearInterval(interval);
      clearTimeout(timerMutasi);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("focus", fokus);
      document.removeEventListener("visibilitychange", fokus);
      window.removeEventListener("myduit:op-tertunda", opTertunda);
    };
  }, [segarkanFaktaSync]);

  async function keluar() {
    // Audit V-02/F-09: logout global Supabase + hapus sesi + hapus IndexedDB
    // per-UID bila sync bersih; belum sync = dipertahankan terisolasi (V-04).
    let cfgSupabase = null;
    try { cfgSupabase = konfigurasiSupabase(); } catch { cfgSupabase = null; }
    if (cfgSupabase?.aktif) {
      // F-09: data lokal dihapus sesudah logout hanya bila sudah sync;
      // bila belum, user memutuskan sadar (data tetap terisolasi per-UID).
      const belum = await statusBelumSync(user.uid).catch(() => null);
      if ((belum?.total || 0) > 0 && !window.confirm(
        tr("shell_keluar_belum_sync", { total: belum.total, pending: belum.pending, konflik: belum.konflik }))) {
        return;
      }
      await logoutSupabase({
        url: cfgSupabase.url, anonKey: cfgSupabase.anonKey,
        token: bacaSesi()?.access_token || "",
      }).catch(() => {});
      await bersihkanLokalSaatLogout(user.uid).catch(() => {});
      resetBasisMataUang();
      hapusAppLockPaksa();
      try {
        localStorage.removeItem("myduit_gemini_api_key");
        localStorage.removeItem("myduit_ocr_engine");
        localStorage.removeItem("myduit_ocr_puter_provider");
        localStorage.removeItem("myduit_ocr_endpoint");
        localStorage.removeItem("myduit_ocr_crop_mode");
        localStorage.removeItem("myduit:tx_chip");
        localStorage.removeItem(`myduit:favorit-catat:${user.uid}`);
      } catch { /* abaikan */ }
      window.location.reload();
      return;
    }
    const { auth } = getFirebase();
    const uid = auth.currentUser?.uid;
    await signOut(auth);
    resetBasisMataUang();
    hapusAppLockPaksa();

    // Bersihkan penanda migrasi milik user yang keluar saja.
    //
    // H-01 re-audit: keluar HARUS menghapus cache Firestore lokal (IndexedDB).
    // Sebelumnya cache sengaja dipertahankan supaya app bisa dibuka offline
    // setelah login lagi — tapi itu berarti siapa pun yang memegang perangkat
    // bisa membaca seluruh data lewat DevTools sesudah sign-out ("Lupa PIN").
    // terminate() mematikan instance db yang di-cache modul firebase.js, jadi
    // halaman di-reload supaya login berikutnya mendapat instance baru.
    try {
      if (uid) localStorage.removeItem(`myduit-migrasi-norm-${uid}`);
      localStorage.removeItem("myduit_gemini_api_key");
      localStorage.removeItem("myduit_ocr_engine");
      localStorage.removeItem("myduit_ocr_puter_provider");
      localStorage.removeItem("myduit_ocr_endpoint");
      localStorage.removeItem("myduit_ocr_crop_mode");
      localStorage.removeItem("myduit:tx_chip");
      if (uid) localStorage.removeItem(`myduit:favorit-catat:${uid}`);
    } catch (e) {
      console.warn("bersihkan penanda lokal gagal:", e?.message);
    }
    try {
      await hapusCacheFirestoreLokal();
    } catch {
      // Best-effort: reload tetap jalan supaya sesi bersih.
    }
    window.location.reload();
  }

  // RESPONSIF - grid 2 sampai 3 kolom, sesuai jumlah panel yang tampil.
  //
  // Ada 3 grid item: aside (sidebar kiri), main (isi), dan panel kanan
  // (RightPanel/StatistikAsidePanel/BudgetAsidePanel/UtangAsidePanel).
  // Panel kanan itu punya `hidden xl:flex xl:w-[350px]` sendiri, jadi
  // kolom ke-3 HARUS ada di lg ke atas atau panel kanan hilang.
  //
  //   <768px : 1 kolom, sidebar kiri jadi bottom-nav fixed
  //   768+   : 2 kolom -> sidebar 240px + isi   (panel kanan masih hidden)
  //   1024+  : 3 kolom -> sidebar 260px + isi + panel kanan 350px
  //   1280+  : 3 kolom -> sidebar 300px + isi + panel kanan 350px
  //   1536+  : 3 kolom -> sidebar 350px + isi + panel kanan 350px
  //
  // Kolom isi memakai minmax(0,1fr) + min-w-0 di main supaya angka rupiah
  // dan tabel panjang tidak melebarkan kolom (sumber scroll horizontal).

  return (
    <div className="min-h-full md:grid md:h-screen md:grid-rows-[minmax(0,1fr)] md:overflow-hidden md:grid-cols-[240px_minmax(0,1fr)_0px] xl:grid-cols-[260px_minmax(0,1fr)_350px] 2xl:grid-cols-[300px_minmax(0,1fr)_350px]">
      {/* ===== SIDEBAR DESKTOP ===== */}
      <aside className="hidden md:flex md:shrink-0 md:grow-0 md:w-[240px] md:min-w-[240px] md:max-w-[240px] xl:w-[260px] xl:min-w-[260px] xl:max-w-[260px] 2xl:w-[300px] 2xl:min-w-[300px] 2xl:max-w-[300px] md:h-full md:p-4 md:pr-2 md:gap-4">
        <div
          className="clay clay-key-neutral bg-surfaceContainerLowest flex flex-col h-full w-full min-w-0 overflow-y-auto hide-scrollbar rounded-[28px] p-4 xl:p-5"
        >
          <div className="flex items-center gap-3 px-1 pb-4 pt-1">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--color-neu-primary-soft)] to-[var(--color-neu-primary)] text-[var(--color-neu-on-primary)] shadow-md shrink-0"
            >
              <span
                className="material-symbols-outlined icon-lg"
                style={{ fontVariationSettings: '"FILL" 1' }}
              >
                savings
              </span>
            </div>
            <div>
              <p className="brand-title-embossed text-2xl font-black leading-tight tracking-tight">MyDuit</p>
              <p className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-normal text-textSecondary">
                {tr("tagline")}
              </p>
            </div>
          </div>
          <div className="mx-1 h-px bg-slate-200/70"></div>

          <nav className="-mx-1 mt-4 flex shrink-0 flex-col gap-2 px-1">
            {TABS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`sidebar-nav-btn ${active ? "is-active" : ""} flex w-full items-center gap-3 px-4 py-3 text-sm font-bold`}
                >
                  <span
                    className="material-symbols-outlined icon-lg"
                    style={{
                      fontVariationSettings: active
                        ? '"FILL" 1, "wght" 600'
                        : '"FILL" 0, "wght" 400, "GRAD" 0, "opsz" 24',
                    }}
                  >
                    {item.icon}
                  </span>
                  {tr(item.key)}
                </button>
              );
            })}
          </nav>

          {/* Insight card per-tab (sama GAS: sidebarStatistikInsightCard / sidebarBudgetInsightCard / sidebarUtangInfoCard) */}
          {tab === "statistik" && <SidebarInsightStatistik />}
          {tab === "budget" && <SidebarInsightBudget />}
          {tab === "utang" && <SidebarInsightUtang />}

          <div className="mt-auto shrink-0 border-t border-slate-300/40 pt-3">
            <div className="flex items-center gap-3 px-1">
              <button
                type="button"
                onClick={() => setLokasiOpen(true)}
                title={tr("ubah_lokasi_short")}
                aria-label={tr("ubah_lokasi_short")}
                className="shrink-0 rounded-full transition-transform hover:scale-105"
              >
                <Avatar user={user} />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-800">
                  {user.displayName ?? tr("pengguna")}
                </p>
                <p className="truncate text-[10px] text-slate-500" title={user.email}>
                  {user.email}
                </p>
                <button
                  type="button"
                  onClick={() => setLokasiOpen(true)}
                  className="mt-0.5 block min-h-6 max-w-full truncate rounded-md py-1 text-left text-[10px] font-semibold text-slate-500 hover:text-slate-700"
                >
                  {countryFlag} {countryNama} · {currencySymbol}
                </button>
              </div>
            </div>

            {tampilIndikatorSync && (
              <div className="mt-2.5 px-1">
                <IndikatorSync
                  varian="sidebar"
                  status={statusSync}
                  terakhirSync={faktaSync.terakhirSync}
                  onCobaLagi={() => sinkronSupabaseAktif(null, "mutasi")}
                  onBukaKonflik={() => setHalamanKonflik(true)}
                />
              </div>
            )}

            {/* Quick Controls Row: Backup, Logout */}
            <div className="mt-2.5 flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                onClick={() => setBackupOpen(true)}
                title={tr("backup_restore")}
                className="neu-btn flex flex-1 items-center justify-center gap-1.5 h-8 rounded-xl bg-[var(--color-neu-bg)] text-[11px] font-bold text-slate-600 hover:text-slate-900 active:scale-95"
              >
                <span className="material-symbols-outlined icon-sm">backup</span>
                <span>{tr("backup")}</span>
              </button>
              <button
                type="button"
                onClick={keluar}
                title={tr("keluar")}
                className="neu-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-neu-bg)] text-danger hover:text-red-700 active:scale-95"
              >
                <span className="material-symbols-outlined icon-sm">logout</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* ===== KONTEN UTAMA =====
          min-w-0 wajib: sebagai anak grid, `1fr` = minmax(auto,1fr), jadi
          konten panjang bisa melebarkan kolom dan memicu scroll horizontal.

          Mode "pas layar" (mobile, tab utang): konten mengunci tinggi ke
          100dvh - bottom-nav dan TIDAK boleh scroll. Tampilan utang mobile
          memakai pager satu-kartu-per-halaman supaya semua muat. Di luar itu
          (dan di desktop) tetap bisa scroll normal. */}
      {/* Fase 6 (R-14): skip link — elemen fokus pertama halaman supaya
          pengguna keyboard bisa loncat langsung ke konten tanpa melewati
          puluhan item navigasi. Tersembunyi sampai fokus (lihat .skip-link). */}
      <a href="#konten-utama" className="skip-link">{tr('lewati_ke_konten')}</a>
      <main id="konten-utama" tabIndex={-1} className="flex-1 min-w-0 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:flex md:flex-col md:h-full md:overflow-hidden md:pb-6 md:px-6">
        <div className="min-w-0 md:h-full md:overflow-hidden md:pr-2 md:rounded-[28px]">
          <div
            ref={mainScrollRef}
            className="main-scroll max-w-3xl mx-auto relative w-full min-w-0 overflow-x-hidden px-4 md:max-w-none md:px-6 md:mx-0 md:bg-transparent md:h-full md:overflow-y-auto overflow-y-auto"
            style={{ touchAction: "pan-y" }}
          >
            {!online && (
              <div className="sticky top-0 z-10 flex items-center justify-center gap-2 bg-amber-400 px-4 py-1.5 text-[11px] font-bold text-amber-900">
                <span className="material-symbols-outlined icon-xs">
                  wifi_off
                </span>
                {tr("mode_offline")}
              </div>
            )}
            {/* Header mobile — HANYA di tab transaksi (persis GAS ViewTransaksi.html).
            Di tab lain (Budget/Rekening, Utang, Statistik), modul memiliki header mobile sendiri.
            -mx-4 px-4: bleed ke tepi layar penuh karena parent main-scroll punya px-4. */}
            {tab === "transaksi" && (
              <header className="sticky top-0 z-30 flex items-center justify-between gap-2 -mx-4 px-4 md:hidden py-2 bg-surface relative">
                <button
                  type="button"
                  onClick={() => setLokasiOpen(true)}
                  title={tr("ubah_lokasi_short")}
                  aria-label={tr("ubah_lokasi_short")}
                  className="clay-chip flex h-9 max-w-[46vw] shrink items-center gap-1.5 rounded-full border-none px-3 text-xs font-bold text-slate-700"
                  style={{ border: "none", outline: "none" }}
                >
                  <span className="truncate text-sm leading-none">{countryFlag}</span>
                  <span className="font-extrabold text-slate-800">
                    {currencySymbol}
                  </span>
                  <span className="material-symbols-outlined icon-xs text-slate-500">
                    expand_more
                  </span>
                </button>

                {/* Action buttons di kanan. Di layar sempit (<=360px) hanya yang
                benar-benar sering dipakai yang ditampilkan; Backup & Keluar
                sudah tersedia di UserMenuSheet (tombol avatar di bottom bar),
                jadi tidak perlu memaksa header meluber. */}
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent("myduit:buka-filter"),
                      )
                    }
                    aria-label={tr("filter_transaksi")}
                    className="clay-chip flex min-w-0 h-9 shrink-0 items-center gap-1 rounded-full bg-surfaceContainerLowest px-3 text-xs font-semibold text-slate-700"
                  >
                    <span className="material-symbols-outlined icon-md text-incomeText">
                      tune
                    </span>
                    <span className="truncate max-w-[64px] min-[380px]:max-w-[96px] sm:max-w-none">
                      {filterLabel || tr("filter_hari")}
                    </span>
                  </button>
                  <button
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent("myduit:export-pdf"))
                    }
                    title={tr("pdf_cetak")}
                    aria-label={tr("pdf_cetak")}
                    className="clay-chip flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-none text-red-500"
                    style={{ border: "none", outline: "none" }}
                  >
                    <span className="material-symbols-outlined icon-md">
                      picture_as_pdf
                    </span>
                  </button>
                  <InstallButton variant="chip" />
                  {/* Menu pengguna (Keluar / Backup / Lokasi). Pindah ke header sejak
                  tombol avatar dihapus dari bottom nav agar FAB bisa presisi di
                  tengah (nav kini grid 5 kolom simetris). */}
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen(true)}
                    aria-label={tr("menu_pengguna")}
                    aria-haspopup="dialog"
                    className="clay-chip flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600"
                  >
                    <span className="material-symbols-outlined icon-lg">
                      account_circle
                    </span>
                  </button>
                </div>
              </header>
            )}


            {/* Konten modul aktif */}
            <Suspense fallback={<ModulSkeleton />}>
              {halamanKonflik ? (
                <HalamanKonflik uid={user.uid} onKembali={() => setHalamanKonflik(false)} />
              ) : tab === "transaksi" ? (
                <TransaksiView user={user} indikatorSync={indikatorSyncMobile} />
              ) : tab === "budget" ? (
                <BudgetView user={user} indikatorSync={indikatorSyncMobile} />
              ) : tab === "utang" ? (
                <UtangView user={user} indikatorSync={indikatorSyncMobile} />
              ) : tab === "statistik" ? (
                <StatistikView user={user} indikatorSync={indikatorSyncMobile} />
              ) : (
                <section className="mx-auto mt-6 max-w-3xl px-5">
                  <h2 className="text-2xl font-extrabold tracking-tight text-slate-800">
                    {tr(aktif.key)}
                  </h2>
                  <div className="clay-card-soft mt-4 flex flex-col items-center justify-center px-6 py-16 text-center">
                    <span className="material-symbols-outlined mb-3 text-5xl text-primary/40">
                      {aktif.icon}
                    </span>
                    <p className="text-sm font-bold text-slate-700">
                      {tr("modul_berikut", { label: tr(aktif.key), fase: tr("shell_fase", { n: aktif.fase }) })}
                    </p>
                    <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
                      {tr("modul_fondasi")}
                    </p>
                  </div>
                </section>
              )}
            </Suspense>
          </div>
        </div>
      </main>

      {/* ===== BOTTOM NAV MOBILE — grid simetris: 2 tab | FAB | 2 tab ===== */}
      {fabDial && (
        <div
          className="fixed inset-0 z-40 md:hidden"
          onClick={() => setFabDial(false)}
        />
      )}
      <nav
        id="navShell"
        className="fixed inset-x-0 bottom-0 z-50 h-[calc(76px+env(safe-area-inset-bottom,0px))] pb-[env(safe-area-inset-bottom,0px)] md:hidden"
      >
        <div className="clay-nav absolute inset-0" aria-hidden="true"></div>
        {/* Grid 5 kolom sama lebar mengunci FAB tepat di tengah. Sebelumnya
            flex justify-between dengan 6 item (4 tab + FAB + tombol user) membuat
            FAB bergeser ke kiri dan tampak "tidak pas" dengan notch. */}
        <div className="relative z-10 grid h-full grid-cols-5 items-center px-1">
          <NavIkona
            t={TABS[0]}
            active={tab === TABS[0].id}
            onClick={() => setTab(TABS[0].id)}
          />
          <NavIkona
            t={TABS[1]}
            active={tab === TABS[1].id}
            onClick={() => setTab(TABS[1].id)}
          />

          {/* FAB tengah + speed-dial 3 pilihan (aksi via event bus ke TransaksiView) */}
          {/* Wrapper WAJIB w-full: ia adalah item grid kolom ke-3 (lebar kolom
              ±76px). Dengan lebar tetap w-14/w-16, FAB rata-kiri di dalam
              kolom dan bergeser ±6px dari pusat notch (yang dipatok di 50%
              nav) — persis keluhan "FAB tidak pas dengan notch". w-full
              membuat kolom yang memusatkan FAB. */}
          <div className="relative -mt-10 flex w-full justify-center">
            {/* Speed Dial per Tab */}
            {tab === "transaksi" && (
              <div className={`fab-speed-dial ${fabDial ? "open" : ""}`}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    dispatchAksi("pemasukan");
                  }}
                  aria-label={tr("catat_pemasukan")}
                  title={tr("catat_pemasukan")}
                  className="clay-fab clay-key-primary solid-primary fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "-52px",
                    "--ty": "-34px",
                    transitionDelay: ".02s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">trending_up</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    dispatchAksi("pindah-saldo");
                  }}
                  aria-label={tr("pindah_saldo")}
                  title={tr("pindah_saldo")}
                  className="clay-fab clay-key-blue solid-blue fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "0px",
                    "--ty": "-72px",
                    transitionDelay: ".07s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">sync_alt</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    dispatchAksi("pengeluaran");
                  }}
                  aria-label={tr("catat_pengeluaran")}
                  title={tr("catat_pengeluaran")}
                  className="clay-fab clay-key-danger solid-danger fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "52px",
                    "--ty": "-34px",
                    transitionDelay: ".12s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">trending_down</span>
                </button>
              </div>
            )}

            {tab === "statistik" && (
              <div className={`fab-speed-dial ${fabDial ? "open" : ""}`}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    dispatchAksi("pengeluaran");
                  }}
                  aria-label={tr("catat_transaksi")}
                  title={tr("catat_transaksi")}
                  className="clay-fab clay-key-primary solid-primary fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "-42px",
                    "--ty": "-54px",
                    transitionDelay: ".02s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">edit_note</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    window.dispatchEvent(new CustomEvent("myduit:export-pdf"));
                  }}
                  aria-label={tr("ekspor_laporan_pdf")}
                  title={tr("ekspor_laporan_pdf")}
                  className="clay-fab clay-key-blue solid-blue fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "42px",
                    "--ty": "-54px",
                    transitionDelay: ".07s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">picture_as_pdf</span>
                </button>
              </div>
            )}

            {tab === "budget" && (
              <div className={`fab-speed-dial ${fabDial ? "open" : ""}`}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    window.dispatchEvent(new CustomEvent("myduit:budget-add-rekening"));
                  }}
                  aria-label={tr("tambah_rekening")}
                  title={tr("tambah_rekening")}
                  className="clay-fab clay-key-blue solid-blue fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "-42px",
                    "--ty": "-54px",
                    transitionDelay: ".02s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">account_balance_wallet</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    window.dispatchEvent(new CustomEvent("myduit:budget-add-budget"));
                  }}
                  aria-label={tr("tambah_budget")}
                  title={tr("tambah_budget")}
                  className="clay-fab clay-key-blue solid-blue fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "42px",
                    "--ty": "-54px",
                    transitionDelay: ".07s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">savings</span>
                </button>
              </div>
            )}

            {tab === "utang" && (
              <div className={`fab-speed-dial ${fabDial ? "open" : ""}`}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    window.dispatchEvent(new CustomEvent("myduit:utang-add", { detail: { mode: "utang" } }));
                  }}
                  aria-label={tr("tambah_utang")}
                  title={tr("tambah_utang")}
                  className="clay-fab clay-key-danger solid-danger fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "-42px",
                    "--ty": "-54px",
                    transitionDelay: ".02s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">receipt_long</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    window.dispatchEvent(new CustomEvent("myduit:utang-add", { detail: { mode: "cicilan" } }));
                  }}
                  aria-label={tr("tambah_cicilan")}
                  title={tr("tambah_cicilan")}
                  className="clay-fab clay-key-danger solid-danger fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "42px",
                    "--ty": "-54px",
                    transitionDelay: ".07s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">calendar_month</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFabDial(false);
                    window.dispatchEvent(new CustomEvent("myduit:utang-add", { detail: { mode: "piutang" } }));
                  }}
                  aria-label={tr("tambah_piutang")}
                  title={tr("tambah_piutang")}
                  className="clay-fab clay-key-primary solid-primary fab-dial-btn flex items-center justify-center rounded-full text-white touch-manipulation"
                  style={{
                    "--tx": "0px",
                    "--ty": "-84px",
                    transitionDelay: ".12s",
                  }}
                >
                  <span className="material-symbols-outlined icon-sm">volunteer_activism</span>
                </button>
              </div>
            )}

            {/* Tombol FAB Utama (Tengah) */}
            <button
              onClick={() => setFabDial((v) => !v)}
              aria-label={
                tab === "budget"
                  ? tr("tambah_rekening_budget")
                  : tab === "utang"
                    ? tr("tambah_utang_cicilan_piutang")
                    : tab === "statistik"
                      ? tr("aksi_statistik_ekspor")
                      : tr("aksi_cepat_transaksi")
              }
              className={`clay-fab group relative z-10 flex h-14 w-14 items-center justify-center rounded-full text-white touch-manipulation ${
                tab === "budget"
                  ? "clay-key-blue solid-blue bg-[var(--color-neu-info)]"
                  : tab === "utang"
                    ? "clay-key-danger solid-danger bg-[var(--color-neu-expense-mid)]"
                    : tab === "statistik"
                      ? "clay-key-blue solid-blue bg-[var(--color-neu-info)]"
                      : "clay-key-primary solid-primary bg-[var(--color-neu-primary-mid)]"
              }`}
            >
              <span
                className={`material-symbols-outlined icon-2xl transition-transform duration-200 group-hover:scale-110 ${
                  fabDial ? "fab-icon-open" : ""
                }`}
                style={{ fontVariationSettings: "'FILL' 1, 'wght' 500" }}
              >
                add
              </span>
            </button>
          </div>

          <NavIkona
            t={TABS[2]}
            active={tab === TABS[2].id}
            onClick={() => setTab(TABS[2].id)}
          />
          <NavIkona
            t={TABS[3]}
            active={tab === TABS[3].id}
            onClick={() => setTab(TABS[3].id)}
          />
        </div>
      </nav>

      <Suspense fallback={null}>
        {tab === "transaksi" && <RightPanel uid={user.uid} />}
        {tab === "statistik" && <StatistikAsidePanel uid={user.uid} />}
        {tab === "budget" && <BudgetAsidePanel uid={user.uid} />}
        {tab === "utang" && <UtangAsidePanel uid={user.uid} />}
      </Suspense>

      {/* R-05 Fase 5 re-audit: kedua modal dulu dirender tanpa syarat — React.lazy
          memicu import() saat pertama dirender meski open=false, jadi chunk
          BackupModal + ExportPdfModal terunduh di setiap mount Shell. Render
          kondisional: chunk baru diunduh saat modal benar-benar dibuka. */}
      <SyncConflictPopup onPeriksa={() => setHalamanKonflik(true)} />
      <Suspense fallback={null}>
        {backupOpen && (
          <BackupModal
            open={backupOpen}
            uid={user.uid}
            userName={user.displayName ?? user.email ?? tr("pengguna")}
            onClose={() => setBackupOpen(false)}
          />
        )}
        {pdfOpen && (
          <ExportPdfModal
            open={pdfOpen}
            uid={user.uid}
            userName={user.displayName ?? user.email ?? tr("pengguna")}
            onClose={() => setPdfOpen(false)}
          />
        )}
      </Suspense>
      <LokasiModal
        open={lokasiOpen}
        aktifCode={countryInfo.code}
        otomatis={!countryInfo.manual}
        onClose={() => setLokasiOpen(false)}
      />

      {/* Menu pengguna untuk mobile: satu-satunya jalan ke Keluar / Backup /
          ganti lokasi dari tab mana pun (sidebar desktop tersembunyi di mobile). */}
      <UserMenuSheet
        open={userMenuOpen}
        onClose={() => setUserMenuOpen(false)}
        onLokasi={() => setLokasiOpen(true)}
        onBackup={() => setBackupOpen(true)}
        onKeluar={keluar}
        user={user}
        countryFlag={countryFlag}
        currencySymbol={currencySymbol}
        negara={countryNama}
      />
    </div>
  );
}
