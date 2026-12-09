// Uji skema/RLS/RPC terhadap Postgres sungguhan (PGlite WASM).
// Jalankan: npm i @electric-sql/pglite lalu node supabase/tests/uji-skema.mjs
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
const db = new PGlite()
const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'
let lulus = 0, gagal = 0
const cek = (nama, ok) => { ok ? lulus++ : gagal++; console.log(ok ? 'OK  ' : 'GAGAL', nama) }
await db.exec(`
  create schema auth;
  create table auth._sesi (uid uuid);
  insert into auth._sesi values ('${A}');
  create function auth.uid() returns uuid language sql stable as $$ select uid from auth._sesi limit 1 $$;
  create role authenticated; create role anon;
  grant usage on schema public, auth to authenticated, anon;
  grant select on auth._sesi to authenticated;
  grant execute on function auth.uid() to authenticated;
`)
await db.exec(readFileSync(new URL('../migrations/202612090001_skema_awal.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090002_agregat_rekonsiliasi.sql', import.meta.url), 'utf8'))
await db.exec(`grant select,insert,update,delete on all tables in schema public to authenticated;
  grant execute on all functions in schema public to authenticated;`)
const akun='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', utang='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('${akun}','${A}','Dompet',1000000);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('${utang}','${A}','Spinjam',229689,229689);`)
// RLS sebagai authenticated pengguna B: tidak boleh lihat baris A
await db.exec(`update auth._sesi set uid='${B}'; set role authenticated;`)
let r = await db.query(`select count(*)::int c from akun`)
cek('RLS: B tidak melihat akun A', r.rows[0].c === 0)
let ditolak = false
try { await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),'${utang}','${akun}',null,227189,229689,'2026-12-09')`) } catch { ditolak = true }
cek('RPC negatif: B bayar utang A ditolak', ditolak)
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)
const bayar='cccccccc-cccc-cccc-cccc-cccccccccccc', tx='dddddddd-dddd-dddd-dddd-dddddddddddd'
r = await db.query(`select bayar_utang('${bayar}','${tx}','${utang}','${akun}',null,227189,229689,'2026-12-09') h`)
cek('bayar_utang potongan: sisa 0', r.rows[0].h.sisa === 0)
r = await db.query(`select bayar_utang('${bayar}','${tx}','${utang}','${akun}',null,227189,229689,'2026-12-09') h`)
cek('bayar_utang idempoten duplikat', r.rows[0].h.status === 'duplikat')
await db.exec(`reset role;`)
r = await db.query(`select saldo_cache from akun where id='${akun}'`)
cek('saldo berkurang kas 227189', Number(r.rows[0].saldo_cache) === 1000000 - 227189)
// Outbox op: tambah, duplikat, konflik version
await db.exec(`set role authenticated;`)
const op1='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', tx2='ffffffff-ffff-ffff-ffff-ffffffffffff'
const data = JSON.stringify({jenis:'pengeluaran',jumlah:5000,akun_id:akun,tanggal:'2026-12-09',catatan:'Galon'})
r = await db.query(`select terapkan_op_transaksi('${op1}','${tx2}',0,'${data}') h`)
cek('op tambah ok', r.rows[0].h.status === 'ok')
r = await db.query(`select terapkan_op_transaksi('${op1}','${tx2}',0,'${data}') h`)
cek('op sama idempoten', r.rows[0].h.status === 'ok')
const op2='12121212-1212-1212-1212-121212121212'
r = await db.query(`select terapkan_op_transaksi('${op2}','${tx2}',5,'${data}') h`)
cek('op version salah konflik', r.rows[0].h.status === 'konflik')
await db.exec(`reset role; set role anon;`)
try {
  r = await db.query(`select count(*)::int c from akun`)
  cek('RLS: anon tidak melihat akun', r.rows[0].c === 0)
} catch { cek('RLS: anon tidak melihat akun', true) }
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select * from rekonsiliasi_utang()`)
cek('rekonsiliasi selisih 0 sesudah bayar potongan', r.rows.length===1 && Number(r.rows[0].selisih)===0)
r = await db.query(`select pengeluaran from ringkasan_bulanan`)
cek('agregat bulanan pengeluaran kas', r.rows.length===1 && Number(r.rows[0].pengeluaran)===232189)
await db.exec(`reset role;`)
console.log(`\n${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
