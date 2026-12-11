// Hapus akun login Supabase. Deploy: npm run deploy:hapus-akun
// (SUPABASE_ACCESS_TOKEN operator; service_role hanya secret server). Klien tidak pernah
// memegang service_role. Urutan: verifikasi JWT pemilik -> hapus data
// lewat RPC sebagai pemilik -> audit -> hapus user auth admin.
const url = Deno.env.get('SUPABASE_URL') ?? ''
const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const asalDiizinkan = new Set([
  'https://myduit001.web.app',
  'https://myduit001--cutover-supabase-st25qqq7.web.app',
])

function jawab(req: Request, status: number, body: unknown) {
  const asal = req.headers.get('origin') ?? ''
  // 204 wajib tanpa body; Response berbody untuk 204 melempar -> preflight 500.
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...(asalDiizinkan.has(asal) ? {
        'access-control-allow-origin': asal,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
        vary: 'origin',
      } : {}),
    },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return asalDiizinkan.has(req.headers.get('origin') ?? '')
      ? jawab(req, 204, {})
      : jawab(req, 403, { error: 'asal tidak diizinkan' })
  }
  if (req.method !== 'POST') return jawab(req, 405, { error: 'metode tidak diizinkan' })
  if (!url || !anon || !service) return jawab(req, 503, { error: 'layanan belum dikonfigurasi' })
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return jawab(req, 401, { error: 'tidak login' })
  let konfirmasi = ''
  try { konfirmasi = String((await req.json())?.konfirmasi ?? '') } catch { /* ditolak di bawah */ }
  if (konfirmasi !== 'HAPUS AKUN') return jawab(req, 400, { error: 'konfirmasi tidak cocok' })

  const userRes = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, authorization: `Bearer ${token}` },
  })
  if (!userRes.ok) return jawab(req, 401, { error: 'sesi tidak sah' })
  const user = await userRes.json()
  if (!user?.id) return jawab(req, 401, { error: 'sesi tidak sah' })

  const hapusData = await fetch(`${url}/rest/v1/rpc/hapus_semua_data`, {
    method: 'POST',
    headers: { apikey: anon, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    // Frasa baku migrasi 0040 — deploy function ini SESUDAH migrasi 0040 terpasang.
    body: JSON.stringify({ p_konfirmasi: 'DELETE ALL DATA' }),
  })
  if (!hapusData.ok) return jawab(req, 502, { error: 'hapus data gagal, akun tidak dihapus' })

  await fetch(`${url}/rest/v1/audit_keamanan`, {
    method: 'POST',
    headers: { apikey: service, authorization: `Bearer ${service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: user.id, aksi: 'hapus_akun', detail: {} }),
  }).catch(() => null)

  const hapusUser = await fetch(`${url}/auth/v1/admin/users/${user.id}`, {
    method: 'DELETE',
    headers: { apikey: service, authorization: `Bearer ${service}` },
  })
  if (!hapusUser.ok) return jawab(req, 502, { error: 'data terhapus, akun login gagal dihapus' })
  return jawab(req, 200, { status: 'ok' })
})
