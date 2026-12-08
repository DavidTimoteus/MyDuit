// Prototipe outbox offline untuk migrasi Supabase.
// Murni logika: penyimpanan dan server disuntikkan, jadi bisa diuji di Node
// sebelum dihubungkan ke IndexedDB dan Supabase sungguhan.

export function buatKlien({ simpanLokal, muatLokal }) {
  // simpanLokal(state), muatLokal() -> state | null
  let state = muatLokal() || { baris: {}, antrean: [], konflik: [], kursor: 0 }
  const persist = () => simpanLokal(structuredClone(state))

  return {
    get state() { return state },
    // Mutasi lokal: baris langsung berubah + operasi masuk antrean.
    mutasi({ opId, tabel, id, jenis, data, baseVersion }) {
      const kunci = `${tabel}:${id}`
      if (jenis === 'hapus') {
        if (state.baris[kunci]) state.baris[kunci] = { ...state.baris[kunci], deleted: true }
      } else {
        state.baris[kunci] = { ...(state.baris[kunci] || {}), ...data, id, tabel }
      }
      state.antrean.push({ opId, tabel, id, jenis, data, baseVersion: baseVersion ?? 0 })
      persist()
    },
    // Kirim antrean berurutan. Server: terima(op) -> {status:'ok'|'duplikat'|'konflik', baris?}
    // Gagal jaringan: lempar error, antrean tersisa utuh untuk kirim ulang.
    async sinkron(server) {
      while (state.antrean.length) {
        const op = state.antrean[0]
        const hasil = await server.terima(op)
        if (hasil.status === 'konflik') {
          state.konflik.push({ op, server: hasil.baris })
        }
        state.antrean.shift()
        persist()
      }
      // Tarik perubahan server sejak kursor.
      const perubahan = await server.tarik(state.kursor)
      for (const b of perubahan.baris) {
        state.baris[`${b.tabel}:${b.id}`] = b
      }
      state.kursor = perubahan.kursor
      persist()
      return { konflik: state.konflik.length }
    },
  }
}

// Server simulasi meniru aturan Postgres/RPC yang dirancang:
// op_id unik (idempoten), version untuk deteksi konflik field keuangan.
export function buatServerSimulasi() {
  const baris = {}
  const opDiterima = new Set()
  let urutan = 0
  const log = []
  return {
    get baris() { return baris },
    async terima(op) {
      if (opDiterima.has(op.opId)) return { status: 'duplikat' }
      const kunci = `${op.tabel}:${op.id}`
      const ada = baris[kunci]
      const versiServer = ada ? ada.version : 0
      if (ada && op.baseVersion !== versiServer && op.jenis !== 'tambah') {
        opDiterima.add(op.opId)
        return { status: 'konflik', baris: structuredClone(ada) }
      }
      opDiterima.add(op.opId)
      const baru = op.jenis === 'hapus'
        ? { ...(ada || { id: op.id, tabel: op.tabel }), deleted: true, version: versiServer + 1 }
        : { ...(ada || {}), ...op.data, id: op.id, tabel: op.tabel, version: versiServer + 1 }
      baris[kunci] = baru
      log.push({ urutan: ++urutan, baris: structuredClone(baru) })
      return { status: 'ok' }
    },
    async tarik(kursor) {
      const baru = log.filter((l) => l.urutan > kursor)
      return { baris: baru.map((l) => l.baris), kursor: urutan }
    },
  }
}
