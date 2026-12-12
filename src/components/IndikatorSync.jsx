import { useEffect, useRef, useState } from "react";
import { useBahasa } from "../lib/i18n.js";

// Indikator kecil status sinkronisasi + detail ringkas saat diketuk.
// Keadaan diturunkan di lib/statusSync.js dari fakta outbox/sync; komponen
// ini hanya menampilkan. Bukan warna saja: tiap keadaan punya ikon + teks
// sendiri. Ikon wajib dari subset font lokal (material-symbols-icons.txt).
const TAMPILAN = {
  tersinkron: { icon: "check_circle", kunci: "status_sync_tersinkron", ringkas: "status_sync_tersinkron", detail: "status_sync_detail_tersinkron", kelas: "text-emerald-800" },
  menyinkronkan: { icon: "refresh", kunci: "status_sync_menyinkronkan", ringkas: "status_sync_menyinkronkan_ringkas", detail: "status_sync_detail_menyinkronkan", kelas: "text-slate-700", putar: true },
  menunggu: { icon: "schedule", kunci: "status_sync_menunggu", ringkas: "status_sync_menunggu_ringkas", detail: "status_sync_detail_menunggu", kelas: "text-amber-800" },
  "offline-menunggu": { icon: "wifi_off", kunci: "status_sync_offline_menunggu", ringkas: "status_sync_offline_menunggu_ringkas", detail: "status_sync_detail_offline_menunggu", kelas: "text-amber-800" },
  offline: { icon: "wifi_off", kunci: "status_sync_offline", ringkas: "status_sync_offline", detail: "status_sync_detail_offline", kelas: "text-slate-600" },
  gagal: { icon: "error", kunci: "status_sync_gagal", ringkas: "status_sync_gagal_ringkas", detail: "status_sync_detail_gagal", kelas: "text-danger" },
  konflik: { icon: "sync_problem", kunci: "status_sync_konflik", ringkas: "status_sync_konflik_ringkas", detail: "status_sync_detail_konflik", kelas: "text-amber-800" },
  memeriksa: { icon: "progress_activity", kunci: "status_sync_memeriksa", ringkas: "status_sync_memeriksa_ringkas", detail: "status_sync_detail_memeriksa", kelas: "text-slate-600", putar: true },
  demo: { icon: "info", kunci: "status_sync_demo", ringkas: "status_sync_demo", detail: "status_sync_detail_demo", kelas: "text-slate-600" },
};

export default function IndikatorSync({
  status,
  terakhirSync = null,
  onCobaLagi = null,
  onBukaKonflik = null,
  varian = "mobile",
}) {
  const { bahasa, t: tr } = useBahasa();
  const [terbuka, setTerbuka] = useState(false);
  const bungkusRef = useRef(null);
  const tampilan = TAMPILAN[status.keadaan] || TAMPILAN.memeriksa;
  const n = status.keadaan === "konflik" ? status.konflik : (status.pending ?? 0);
  const label = tr(tampilan.kunci, { n });
  // Chip mobile duduk sebaris judul: teks keadaan dipendekkan supaya tidak
  // mendorong judul; label penuh tetap di aria + panel detail.
  const labelChip = varian === "sidebar" ? label : tr(tampilan.ringkas, { n });

  useEffect(() => {
    if (!terbuka) return undefined;
    const klikLuar = (e) => {
      if (!bungkusRef.current?.contains(e.target)) setTerbuka(false);
    };
    const escape = (e) => {
      if (e.key === "Escape") setTerbuka(false);
    };
    document.addEventListener("mousedown", klikLuar);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", klikLuar);
      document.removeEventListener("keydown", escape);
    };
  }, [terbuka]);

  const waktu = terakhirSync
    ? new Date(terakhirSync).toLocaleString(bahasa === "en" ? "en-GB" : "id-ID", {
        day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
      })
    : null;
  const bisaCobaLagi = onCobaLagi && ["gagal", "menunggu"].includes(status.keadaan);
  // Gagal: detail menyebut sebab sebenarnya (login/migrasi/server/
  // ditolak/jaringan) + langkah berikutnya, bukan tuduhan jaringan
  // untuk semua galat. Alasan diturunkan di lib/statusSync.js.
  const kunciDetail = status.keadaan === "gagal"
    ? `status_sync_detail_gagal_${(status.alasanGagal || "tidak-diketahui").replace("-", "_")}`
    : tampilan.detail;
  const sidebar = varian === "sidebar";

  return (
    <div ref={bungkusRef} className={`relative ${sidebar ? "w-full" : "shrink-0"}`}>
      <button
        type="button"
        onClick={() => setTerbuka((v) => !v)}
        aria-expanded={terbuka}
        aria-label={tr("status_sync_buka_detail", { status: label })}
        className={`clay-chip inline-flex min-h-[40px] items-center gap-1 rounded-full px-2.5 text-[11px] font-bold touch-manipulation ${tampilan.kelas}`}
      >
        <span
          aria-hidden="true"
          className={`material-symbols-outlined icon-sm shrink-0 ${tampilan.putar ? "motion-safe:animate-spin" : ""}`}
        >
          {tampilan.icon}
        </span>
        <span className="truncate">{labelChip}</span>
      </button>
      <span className="sr-only" role="status">{label}</span>
      {terbuka && (
        <div
          role="group"
          aria-label={label}
          className={`clay-card absolute z-40 max-w-[calc(100vw-2rem)] rounded-3xl p-4 text-left ${
            sidebar ? "bottom-full left-0 right-0 mb-2" : "right-0 top-full mt-2 w-72"
          }`}
        >
          <p className={`flex items-center gap-1.5 text-sm font-extrabold ${tampilan.kelas}`}>
            <span aria-hidden="true" className="material-symbols-outlined icon-sm shrink-0">
              {tampilan.icon}
            </span>
            {label}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{tr(kunciDetail)}</p>
          {status.keadaan !== "demo" && (
            <dl className="mt-3 space-y-1 text-xs font-semibold text-slate-700">
              <div>{tr("status_sync_menunggu_n", { n: status.pending ?? "—" })}</div>
              <div>{tr("status_sync_konflik_n", { n: status.konflik })}</div>
              <div>
                {waktu
                  ? tr("status_sync_terakhir", { waktu })
                  : tr("status_sync_belum_pernah")}
              </div>
            </dl>
          )}
          {(status.konflik > 0 && onBukaKonflik) || bisaCobaLagi ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {status.konflik > 0 && onBukaKonflik && (
                <button
                  type="button"
                  onClick={() => { setTerbuka(false); onBukaKonflik(); }}
                  className="clay-btn clay-btn-primary btn-lg text-xs font-extrabold"
                >
                  {tr("status_sync_tinjau_konflik")}
                </button>
              )}
              {bisaCobaLagi && (
                <button
                  type="button"
                  onClick={() => { setTerbuka(false); onCobaLagi(); }}
                  className="clay-btn clay-btn-secondary btn-lg text-xs font-extrabold"
                >
                  <span aria-hidden="true" className="material-symbols-outlined icon-sm">refresh</span>
                  {tr("status_sync_coba_lagi")}
                </button>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
