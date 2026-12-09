// Ringkasan panel kanan: view mengirim, panel lazy-load menerima.
// Event saja tidak cukup — data lokal Supabase bisa tiba sebelum chunk panel
// termuat, event terlewat, panel tampil nol. Simpan kiriman terakhir per
// event+UID supaya panel yang mount belakangan tetap dapat angka terbaru.
const terakhir = new Map()

export function kirimRingkasanPanel(nama, uid, detail) {
  terakhir.set(`${nama}:${uid}`, detail)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(nama, { detail }))
  }
}

export function ambilRingkasanPanel(nama, uid) {
  return terakhir.get(`${nama}:${uid}`) ?? null
}
