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
await db.exec(`grant select,insert,update,delete,truncate,references,trigger on all tables in schema public to authenticated, anon;
  grant execute on all functions in schema public to authenticated;`)
await db.exec(readFileSync(new URL('../migrations/202612090003_pengerasan_audit.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090004_op_umum_tarik.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090005_koreksi_hapus_khusus.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090006_ref_struk.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090007_mutasi_log.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090008_hapus_semua_data.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090009_mata_uang_profil.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090010_tutup_insert_langsung.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090011_saldo_awal_rebuild.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090012_larang_edit_multi_tabel.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090013_status_utang_turunan.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090014_penanda_migrasi.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090015_tutup_update_langsung.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090016_rebuild_tanpa_bump_palsu.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090017_kunci_basis_mata_uang.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090018_cabut_grant_berbahaya.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090019_tutup_fungsi_internal.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090020_tutup_delete_langsung.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090021_guard_kategori_terpakai.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090022_guard_baris_aktif.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090023_guard_transaksi_aktif.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090024_guard_pembayaran_aktif.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090025_guard_utang_tertaut.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090026_guard_total_utang.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090027_guard_op_racun.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090028_guard_hapus_khusus.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090029_guard_tautkan_impor.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090030_guard_op_racun_umum.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090031_guard_op_tidak_diizinkan.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090032_impor_ulang_rekening.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090033_impor_ulang_pindah.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090034_audit_purge_batas_op.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090035_jam_bayar_cicilan.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090036_guard_saldo_tidak_minus.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090037_batch_ops.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090038_hapus_khusus_tuntas.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090039_penanda_batch_hapus_tuntas.sql', import.meta.url), 'utf8'))
// 0039 idempoten: dijalankan ulang tidak error dan penanda tetap versi 39.
await db.exec(readFileSync(new URL('../migrations/202612090039_penanda_batch_hapus_tuntas.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090040_konfirmasi_hapus_baru.sql', import.meta.url), 'utf8'))
// 0040 idempoten: dijalankan ulang tidak error, penanda tetap versi 40.
await db.exec(readFileSync(new URL('../migrations/202612090040_konfirmasi_hapus_baru.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090041_tanggal_piutang_diberikan.sql', import.meta.url), 'utf8'))
// 0041 idempoten: dijalankan ulang tidak error, penanda tetap versi 41.
await db.exec(readFileSync(new URL('../migrations/202612090041_tanggal_piutang_diberikan.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090042_pulihkan_penanda_bukti.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090043_investasi.sql', import.meta.url), 'utf8'))
// 0043 idempoten DDL: dijalankan ulang tidak error, penanda tetap 43.
await db.exec(readFileSync(new URL('../migrations/202612090043_investasi.sql', import.meta.url), 'utf8'))
// 0042 idempoten: dijalankan ulang tidak error, penanda tetap versi 42.
await db.exec(readFileSync(new URL('../migrations/202612090042_pulihkan_penanda_bukti.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090043_investasi.sql', import.meta.url), 'utf8'))
// 0043 idempoten DDL: dijalankan ulang tidak error, penanda tetap 43.
await db.exec(readFileSync(new URL('../migrations/202612090043_investasi.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090044_investasi_koreksi.sql', import.meta.url), 'utf8'))
// 0044 idempoten DDL + urutan ulang 0043->0044: penanda tetap 44.
await db.exec(readFileSync(new URL('../migrations/202612090044_investasi_koreksi.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090043_investasi.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090044_investasi_koreksi.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090045_jam_pindah_saldo.sql', import.meta.url), 'utf8'))
// 0045 idempoten: dijalankan ulang tidak error, penanda tetap 45.
await db.exec(readFileSync(new URL('../migrations/202612090045_jam_pindah_saldo.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/202612090046_rincian_utang.sql', import.meta.url), 'utf8'))
// 0046 idempoten: dijalankan ulang tidak error, penanda tetap 46.
await db.exec(readFileSync(new URL('../migrations/202612090046_rincian_utang.sql', import.meta.url), 'utf8'))
const akun='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', utang='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('${akun}','${A}','Dompet',1000000);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('${utang}','${A}','Spinjam',229689,229689);`)
// RLS sebagai authenticated pengguna B: tidak boleh lihat baris A
await db.exec(`update auth._sesi set uid='${B}'; set role authenticated;`)
let r = await db.query(`select count(*)::int c from akun`)
cek('RLS: B tidak melihat akun A', r.rows[0].c === 0)
r = await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),'${utang}'::uuid,'${akun}'::uuid,null::uuid,227189,229689,'2026-12-09'::date) h`)
cek('RPC negatif: B bayar utang A ditolak', r.rows[0].h.status === 'tidak_ditemukan')
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)
const bayar='cccccccc-cccc-cccc-cccc-cccccccccccc', tx='dddddddd-dddd-dddd-dddd-dddddddddddd'
r = await db.query(`select bayar_utang('${bayar}'::uuid,'${tx}'::uuid,'${utang}'::uuid,'${akun}'::uuid,null::uuid,227189,229689,'2026-12-09'::date) h`)
cek('bayar_utang potongan: sisa 0', r.rows[0].h.sisa === 0)
r = await db.query(`select bayar_utang('${bayar}'::uuid,'${tx}'::uuid,'${utang}'::uuid,'${akun}'::uuid,null::uuid,227189,229689,'2026-12-09'::date) h`)
cek('bayar_utang idempoten duplikat', r.rows[0].h.status === 'duplikat')
await db.exec(`reset role;`)
r = await db.query(`select saldo_cache from akun where id='${akun}'`)
cek('saldo berkurang kas 227189', Number(r.rows[0].saldo_cache) === 1000000 - 227189)
// Regresi 0045: pindah saldo jam 13:14 + catatan tersimpan persis di
// server (dulu insert tanpa jam -> 00:00 sesudah sync).
const akun2p='45454545-4545-4545-4545-454545454545', txPindah45='45454545-4545-4545-4545-454545454546'
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('${akun2p}','${A}','Tujuan',0); update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select pindah_saldo(gen_random_uuid(),'${txPindah45}'::uuid,'${akun}'::uuid,'${akun2p}'::uuid,35000,'2026-12-14'::date,'13:14'::time,'tes pindah') h`)
cek('pindah_saldo 0045 ok', r.rows[0].h.status === 'ok')
await db.exec(`reset role;`)
r = await db.query(`select jam::text jam, catatan from transaksi where id='${txPindah45}'`)
cek('pindah_saldo jam 13:14 tersimpan', r.rows[0].jam.startsWith('13:14'))
cek('pindah_saldo catatan tersimpan', r.rows[0].catatan === 'tes pindah')
r = await db.query(`select saldo_cache from akun where id='${akun2p}'`)
cek('pindah_saldo saldo tujuan +35000', Number(r.rows[0].saldo_cache) === 35000)
// Regresi 0046: rincian item + catatan utang ikut op umum ke server.
const utang46='46464646-4646-4646-4646-464646464646'
const rincian46=JSON.stringify([{nama:'BPJS Kesehatan',nominal:35280,kelompok:'BNPL',tenor:'',status:''},{nama:'NEW LINKKK 06',nominal:25533,kelompok:'Installment',tenor:'[2/6]',status:''}])
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select terapkan_op(gen_random_uuid(),'utang','insert','${utang46}',null,$1::jsonb) h`,[JSON.stringify({nama_pihak:'Spaylater',deskripsi:'tagihan Des',rincian:JSON.parse(rincian46),arah:'utang',tipe:'Utang',total:60813,status:'Belum Lunas'})])
cek('op utang rincian 0046 ok', r.rows[0].h.status === 'ok')
await db.exec(`reset role;`)
r = await db.query(`select deskripsi, rincian from utang where id='${utang46}'`)
cek('rincian tersimpan persis', r.rows[0].rincian.length===2 && r.rows[0].rincian[0].nominal===35280 && r.rows[0].rincian[1].tenor==='[2/6]')
cek('catatan utang tersimpan', r.rows[0].deskripsi === 'tagihan Des')
await db.exec(`delete from utang where id='${utang46}'`)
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

// Pengerasan dari draf Fase 1 agent lain, disesuaikan nama skema MyDuit.
// FK komposit: B tidak bisa menautkan transaksi miliknya ke akun A.
await db.exec(`update auth._sesi set uid='${B}'; set role authenticated;`)
let fkDitolak = false
try { await db.query(`insert into transaksi(id,user_id,jenis,jumlah,akun_id,tanggal) values(gen_random_uuid(),'${B}','pengeluaran',1000,'${akun}','2026-12-09')`) } catch { fkDitolak = true }
cek('FK komposit: transaksi B tidak bisa memakai akun A', fkDitolak)
let updateLangsungDitolak = false
try { await db.query(`update akun set nama='Diretas' where id='${akun}' returning id`) } catch { updateLangsungDitolak = true }
cek('0015: UPDATE langsung akun ditolak izin (B maupun pemilik)', updateLangsungDitolak)
let syncDitolak = false
try { await db.query(`insert into sync_ops(op_id,user_id,hasil) values(gen_random_uuid(),'${B}','{}')`) } catch { syncDitolak = true }
cek('sync_ops: klien tidak bisa insert langsung', syncDitolak)
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)
// Op transaksi harus menjaga saldo_cache.
const saldoAwal = Number((await db.query(`select saldo_cache from akun where id='${akun}'`)).rows[0].saldo_cache)
const opSaldo='34343434-3434-3434-3434-343434343434', txSaldo='45454545-4545-4545-4545-454545454545'
const dataSaldo = JSON.stringify({jenis:'pengeluaran',jumlah:7000,akun_id:akun,tanggal:'2026-12-09',catatan:'Saldo op'})
r = await db.query(`select terapkan_op_transaksi('${opSaldo}','${txSaldo}',0,'${dataSaldo}') h`)
cek('op saldo tambah ok', r.rows[0].h.status === 'ok')
r = await db.query(`select saldo_cache from akun where id='${akun}'`)
cek('op tambah mengurangi saldo_cache', Number(r.rows[0].saldo_cache) === saldoAwal - 7000)
const opSaldo2='56565656-5656-5656-5656-565656565656'
const dataSaldo2 = JSON.stringify({jenis:'pengeluaran',jumlah:9000,akun_id:akun,tanggal:'2026-12-09',catatan:'Saldo op edit'})
r = await db.query(`select terapkan_op_transaksi('${opSaldo2}','${txSaldo}',1,'${dataSaldo2}') h`)
cek('op saldo edit ok', r.rows[0].h.status === 'ok')
r = await db.query(`select saldo_cache from akun where id='${akun}'`)
cek('op edit menyesuaikan saldo_cache', Number(r.rows[0].saldo_cache) === saldoAwal - 9000)
const opSaldo3='67676767-6767-6767-6767-676767676767'
const dataHapus = JSON.stringify({jenis:'pengeluaran',jumlah:9000,akun_id:akun,tanggal:'2026-12-09',catatan:'Saldo op edit',deleted:true})
r = await db.query(`select terapkan_op_transaksi('${opSaldo3}','${txSaldo}',2,'${dataHapus}') h`)
cek('op saldo hapus ok', r.rows[0].h.status === 'ok')
r = await db.query(`select saldo_cache from akun where id='${akun}'`)
cek('op hapus mengembalikan saldo_cache', Number(r.rows[0].saldo_cache) === saldoAwal)
// Pindah saldo atomik + idempoten.
const akun2='78787878-7878-7878-7878-787878787878'
await db.exec(`reset role; insert into akun(id,user_id,nama,saldo_cache) values('${akun2}','${A}','Tabungan',0); set role authenticated;`)
const opPindah='89898989-8989-8989-8989-898989898989', txPindah='90909090-9090-9090-9090-909090909090'
r = await db.query(`select pindah_saldo('${opPindah}','${txPindah}','${akun}','${akun2}',10000,'2026-12-09') h`)
cek('pindah_saldo ok', r.rows[0].h.status === 'ok')
r = await db.query(`select pindah_saldo('${opPindah}','${txPindah}','${akun}','${akun2}',10000,'2026-12-09') h`)
cek('pindah_saldo idempoten', r.rows[0].h.status === 'duplikat')
r = await db.query(`select saldo_cache from akun where id='${akun2}'`)
cek('pindah_saldo tidak dobel', Number(r.rows[0].saldo_cache) === 10000)
// Bayar utang base_version konflik tidak mengubah cache.
const utang2='a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1'
await db.exec(`reset role; insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('${utang2}','${A}','Tes',50000,50000); set role authenticated;`)
r = await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),'${utang2}'::uuid,'35353535-3535-3535-3535-353535353538'::uuid,null::uuid,10000,10000,'2026-12-09'::date,99) h`)
cek('bayar_utang base_version salah konflik', r.rows[0].h.status === 'konflik')
r = await db.query(`select sisa_cache from utang where id='${utang2}'`)
cek('konflik bayar tidak mengubah sisa', Number(r.rows[0].sisa_cache) === 50000)
// Rebuild sisa termasuk utang tanpa pembayaran.
await db.exec(`reset role; update utang set sisa_cache=1 where id='${utang2}'; set role authenticated; select rebuild_sisa_utang();`)
r = await db.query(`select sisa_cache from utang where id='${utang2}'`)
cek('rebuild sisa utang tanpa pembayaran', Number(r.rows[0].sisa_cache) === 50000)

// Migrasi 0004: direct CRUD tidak bisa menghapus fisik / mengutak-atik cache.
let hapusFisikDitolak = false
try { await db.query(`delete from akun where id='${akun2}'`) } catch { hapusFisikDitolak = true }
cek('direct delete fisik ditolak', hapusFisikDitolak)
let cacheDitolak = false
try { await db.query(`update akun set saldo_cache=999999 where id='${akun2}'`) } catch { cacheDitolak = true }
cek('direct update saldo_cache ditolak', cacheDitolak)
const versiSebelum = Number((await db.query(`select version from akun where id='${akun2}'`)).rows[0].version)
r = await db.query(`select terapkan_op(gen_random_uuid(),'akun','update','${akun2}',${versiSebelum},'{"nama":"Tabungan Baru"}') h`)
cek('0015: rename akun lewat op umum ok', r.rows[0].h.status === 'ok')
r = await db.query(`select version from akun where id='${akun2}'`)
cek('op umum update menaikkan version', Number(r.rows[0].version) === versiSebelum + 1)
// Op umum kategori + konflik + soft-delete.
const opKat='b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2', kat='c3c3c3c3-c3c3-c3c3-c3c3-c3c3c3c3c3c3'
r = await db.query(`select terapkan_op('${opKat}','kategori','insert','${kat}',0,'{"nama":"Transportasi","jenis":"pengeluaran","user_id":"${B}","version":99}') h`)
cek('op umum kategori insert abaikan user_id/version payload', r.rows[0].h.status === 'ok')
r = await db.query(`select user_id,version from kategori where id='${kat}'`)
cek('op umum paksa user pemanggil version 1', r.rows[0].user_id === A && Number(r.rows[0].version) === 1)
r = await db.query(`select terapkan_op(gen_random_uuid(),'kategori','update','${kat}',99,'{"nama":"Salah"}') h`)
cek('op umum version salah konflik', r.rows[0].h.status === 'konflik')
r = await db.query(`select terapkan_op(gen_random_uuid(),'kategori','delete','${kat}',1,'{}') h`)
cek('op umum soft-delete ok', r.rows[0].h.status === 'ok')
r = await db.query(`select deleted_at is not null terhapus from kategori where id='${kat}'`)
cek('op umum delete bukan fisik', r.rows[0].terhapus === true)
// Edit total utang menjaga jumlah terbayar.
r = await db.query(`select terapkan_op(gen_random_uuid(),'utang','update','${utang2}',(select version from utang where id='${utang2}'),'{"total":60000}') h`)
cek('op umum edit total utang ok', r.rows[0].h.status === 'ok')
r = await db.query(`select sisa_cache from utang where id='${utang2}'`)
cek('edit total menjaga terbayar', Number(r.rows[0].sisa_cache) === 60000)
// Tarik perubahan hanya milik pemanggil.
r = await db.query(`select tarik_perubahan('akun',null,null,100) h`)
cek('tarik perubahan akun milik A', r.rows[0].h.baris.length >= 2 && r.rows[0].h.baris.every((x) => x.user_id === A))
// Migrasi 0006: ref_struk ikut RPC transaksi, dinormalisasi server.
const txRef='d4d4d4d4-d4d4-d4d4-d4d4-d4d4d4d4d4d4'
const dataRef = JSON.stringify({jenis:'pengeluaran',jumlah:3000,akun_id:akun,tanggal:'2026-12-09',catatan:'Struk',ref_struk:'  INV-123  '})
r = await db.query(`select terapkan_op_transaksi(gen_random_uuid(),'${txRef}',0,'${dataRef}') h`)
cek('op transaksi ref_struk ok', r.rows[0].h.status === 'ok')
r = await db.query(`select ref_struk from transaksi where id='${txRef}'`)
cek('ref_struk tersimpan ter-trim', r.rows[0].ref_struk === 'INV-123')
let refPanjangDitolak = false
try { await db.exec(`reset role; update transaksi set ref_struk='${'x'.repeat(41)}' where id='${txRef}'`) } catch { refPanjangDitolak = true }
cek('check ref_struk maks 40 ditolak', refPanjangDitolak)
// Migrasi 0007: koreksi saldo menulis mutasi_log append-only, idempoten per op.
const opKoreksi = 'e7e7e7e7-e7e7-e7e7-e7e7-e7e7e7e7e7e7'
const saldoSebelum = Number((await db.query(`select saldo_cache from akun where id='${akun}'`)).rows[0].saldo_cache)
r = await db.query(`select koreksi_saldo('${opKoreksi}','${akun}',800000) h`)
cek('koreksi saldo ok + delta', r.rows[0].h.status === 'ok' && Number(r.rows[0].h.delta) === 800000 - saldoSebelum)
r = await db.query(`select koreksi_saldo('${opKoreksi}','${akun}',800000) h`)
cek('koreksi saldo retry idempoten', r.rows[0].h.status === 'ok')
r = await db.query(`select count(*)::int c, coalesce(sum(delta),0)::bigint total from mutasi_log`)
cek('mutasi_log tepat satu baris delta koreksi', r.rows[0].c === 1 && Number(r.rows[0].total) === 800000 - saldoSebelum)
r = await db.query(`select tarik_perubahan('mutasi_log',null,null,100) h`)
cek('tarik mutasi_log milik A', r.rows[0].h.baris.length === 1 && r.rows[0].h.baris[0].user_id === A)
let logInsertDitolak = false
try { await db.query(`insert into mutasi_log(id,user_id,akun_id,aksi,delta) values(gen_random_uuid(),'${A}','${akun}','koreksi saldo',1)`) } catch { logInsertDitolak = true }
cek('mutasi_log: klien tidak bisa insert langsung', logInsertDitolak)
await db.exec(`reset role; update auth._sesi set uid='${B}'; set role authenticated;`)
r = await db.query(`select count(*)::int c from mutasi_log`)
cek('RLS: B tidak melihat mutasi_log A', r.rows[0].c === 0)
// Migrasi 0008: hapus total hanya baris pemanggil, konfirmasi persis.
await db.exec(`reset role; insert into akun(id,user_id,nama,saldo_cache) values('99999999-9999-9999-9999-999999999999','${B}','Dompet B',5000) on conflict (id) do nothing; set role authenticated;`)
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)
let konfirmSalah = false
try { await db.query(`select hapus_semua_data('hapus')`) } catch { konfirmSalah = true }
cek('hapus total: konfirmasi salah ditolak', konfirmSalah)
r = await db.query(`select hapus_semua_data('HAPUS SEMUA') h`)
cek('hapus total A ok', r.rows[0].h.status === 'ok' && r.rows[0].h.total > 0)
await db.exec(`reset role;`)
r = await db.query(`select (select count(*)::int from akun where user_id='${A}') a, (select count(*)::int from akun where user_id='${B}') b, (select count(*)::int from transaksi where user_id='${A}') t, (select count(*)::int from mutasi_log where user_id='${A}') m, (select count(*)::int from sync_ops where user_id='${A}') o`)
cek('hapus total: data A habis, data B utuh', r.rows[0].a === 0 && r.rows[0].t === 0 && r.rows[0].m === 0 && r.rows[0].o === 0 && r.rows[0].b === 1)
await db.exec(`set role anon;`)
let anonDitolak = false
try { await db.query(`select hapus_semua_data('HAPUS SEMUA')`) } catch { anonDitolak = true }
cek('hapus total: anon ditolak', anonDitolak)
await db.exec(`reset role;`)
// Migrasi 0009: basis mata uang profil hanya bisa diubah pemiliknya.
await db.exec(`insert into profil(user_id,nama) values('${A}','A'),('${B}','B') on conflict (user_id) do nothing;
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`update profil set mata_uang='USD', mata_uang_ditetapkan=true where user_id='${A}' returning mata_uang`)
cek('profil: pemilik menetapkan mata uang', r.rows.length === 1 && r.rows[0].mata_uang === 'USD')
r = await db.query(`update profil set mata_uang='EUR' where user_id='${B}' returning mata_uang`)
cek('RLS: tidak bisa mengubah profil pengguna lain', r.rows.length === 0)
let kolomDitolak = false
try { await db.query(`update profil set user_id='${B}' where user_id='${A}'`) } catch { kolomDitolak = true }
cek('profil: kolom user_id tidak bisa diubah klien', kolomDitolak)
await db.exec(`reset role;`)
// Migrasi 0010 (F-03): insert langsung semua tabel data ditolak klien;
// impor + profil hanya lewat RPC security definer yang memaksa user_id.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [tabel, sql] of [
  ['profil', `insert into profil(user_id,nama) values('${A}','X')`],
  ['akun', `insert into akun(id,user_id,nama) values(gen_random_uuid(),'${A}','X')`],
  ['kategori', `insert into kategori(id,user_id,nama,jenis) values(gen_random_uuid(),'${A}','X','pengeluaran')`],
  ['utang', `insert into utang(id,user_id,nama_pihak,total,sisa_cache) values(gen_random_uuid(),'${A}','X',1000,1000)`],
  ['transaksi', `insert into transaksi(id,user_id,jenis,jumlah,akun_id,tanggal) values(gen_random_uuid(),'${A}','pengeluaran',1000,'99999999-9999-9999-9999-999999999999','2026-12-09')`],
  ['pembayaran_utang', `insert into pembayaran_utang(id,user_id,utang_id,jumlah,kredit,tanggal) values(gen_random_uuid(),'${A}',gen_random_uuid(),1000,1000,'2026-12-09')`],
  ['budget', `insert into budget(id,user_id,kategori_id,bulan,batas) values(gen_random_uuid(),'${A}',gen_random_uuid(),'2026-12',1000)`],
]) {
  let ditolakInsert = false
  try { await db.query(sql) } catch { ditolakInsert = true }
  cek(`F-03: insert langsung ${tabel} ditolak`, ditolakInsert)
}
const akunImpor = 'abababab-abab-abab-abab-abababababab'
const barisImpor = JSON.stringify([{ id: akunImpor, user_id: B, nama: 'Impor', tipe: 'Bank', saldo_cache: 12345, version: 99 }])
r = await db.query(`select impor_baris('akun','${barisImpor}') h`)
cek('impor_baris akun ok', r.rows[0].h.status === 'ok' && Number(r.rows[0].h.dimasukkan) === 1)
r = await db.query(`select user_id, version, saldo_cache from akun where id='${akunImpor}'`)
cek('impor_baris paksa user pemanggil, version 1', r.rows[0].user_id === A && Number(r.rows[0].version) === 1)
r = await db.query(`select impor_baris('akun','${barisImpor}') h`)
cek('impor_baris ulang ignore-duplicates', Number(r.rows[0].h.dimasukkan) === 0)
let tabelSalah = false
try { await db.query(`select impor_baris('sync_ops','[]')`) } catch { tabelSalah = true }
cek('impor_baris tabel di luar whitelist ditolak', tabelSalah)
let bukanArray = false
try { await db.query(`select impor_baris('akun','{}')`) } catch { bukanArray = true }
cek('impor_baris bukan array ditolak', bukanArray)
r = await db.query(`select pastikan_profil('Nama Baru') h`)
cek('pastikan_profil idempoten profil lama utuh', r.rows[0].h.status === 'ok')
r = await db.query(`select nama from profil where user_id='${A}'`)
cek('pastikan_profil tidak menimpa nama lama', r.rows[0].nama === 'A')
await db.exec(`reset role; set role anon;`)
let anonImpor = false
try { await db.query(`select impor_baris('akun','[]')`) } catch { anonImpor = true }
cek('impor_baris: anon ditolak', anonImpor)
let anonProfil = false
try { await db.query(`select pastikan_profil('X')`) } catch { anonProfil = true }
cek('pastikan_profil: anon ditolak', anonProfil)
await db.exec(`reset role;`)
// Migrasi 0011 (F-02): cache impor tidak dipercaya; server membangun ulang
// saldo_cache = saldo_awal + delta transaksi aktif. Koreksi saldo ikut
// menggeser saldo_awal agar rebuild tidak membatalkannya.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
const akunF02 = 'cdcdcdcd-cdcd-cdcd-cdcd-cdcdcdcdcdcd'
const barisF02 = JSON.stringify([{ id: akunF02, nama: 'F02', tipe: 'Bank', saldo_awal: 110000, saldo_cache: 999999 }])
r = await db.query(`select impor_baris('akun','${barisF02}') h`)
cek('F-02: impor akun ok', Number(r.rows[0].h.dimasukkan) === 1)
r = await db.query(`select saldo_awal, saldo_cache from akun where id='${akunF02}'`)
cek('F-02: saldo_cache payload diabaikan, mulai dari saldo_awal',
  Number(r.rows[0].saldo_awal) === 110000 && Number(r.rows[0].saldo_cache) === 110000)
const txF02 = JSON.stringify([{ id: 'dededede-dede-dede-dede-dededededede', jenis: 'pengeluaran',
  jumlah: 10000, akun_id: akunF02, tanggal: '2026-12-09' }])
await db.query(`select impor_baris('transaksi','${txF02}') h`)
r = await db.query(`select * from rebuild_saldo_cache()`)
const hasilF02 = r.rows.find((x) => x.akun_id === akunF02)
cek('F-02: rebuild server 110000-10000=100000', Number(hasilF02?.saldo_cache) === 100000)
r = await db.query(`select koreksi_saldo(gen_random_uuid(),'${akunF02}',90000) h`)
cek('F-02: koreksi saldo ok', r.rows[0].h.status === 'ok')
r = await db.query(`select * from rebuild_saldo_cache()`)
cek('F-02: rebuild sesudah koreksi tetap 90000',
  Number(r.rows.find((x) => x.akun_id === akunF02)?.saldo_cache) === 90000)
r = await db.query(`select * from rekonsiliasi_saldo()`)
cek('F-02: rekonsiliasi selisih nol sesudah rebuild',
  r.rows.every((x) => Number(x.selisih) === 0))
const akunBaruF02 = 'efefefef-efef-efef-efef-efefefefefef'
r = await db.query(`select terapkan_op(gen_random_uuid(),'akun','insert','${akunBaruF02}',0,'{"nama":"Baru","tipe":"Tunai","saldo_cache":7000}') h`)
cek('F-02: op insert akun saldo awal ok', r.rows[0].h.status === 'ok')
r = await db.query(`select saldo_awal, saldo_cache from akun where id='${akunBaruF02}'`)
cek('F-02: saldo awal akun baru tercatat sebagai saldo_awal',
  Number(r.rows[0].saldo_awal) === 7000 && Number(r.rows[0].saldo_cache) === 7000)
await db.exec(`reset role; set role anon;`)
let anonRebuild = false
try { await db.query(`select * from rebuild_saldo_cache()`) } catch { anonRebuild = true }
cek('F-02: rebuild anon ditolak', anonRebuild)
await db.exec(`reset role;`)

// F-07: operasi multi-baris hapus pembayaran utang + hapus pindah saldo
// di server (sebelumnya hanya rencana klien yang diuji): atomik, idempoten,
// konflik versi tidak mengubah cache, user lain/anon tidak bisa menyentuh.
const akunF07='10101010-1010-1010-1010-101010101010', akunF07b='20202020-2020-2020-2020-202020202020'
const utangF07='30303030-3030-3030-3030-303030303030'
await db.exec(`insert into akun(id,user_id,nama,saldo_awal,saldo_cache) values
  ('${akunF07}','${A}','F07',500000,500000),('${akunF07b}','${A}','F07B',0,0);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('${utangF07}','${A}','F07',100000,100000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
const bayarF07='40404040-4040-4040-4040-404040404040', txBayarF07='50505050-5050-5050-5050-505050505050'
r = await db.query(`select bayar_utang('${bayarF07}'::uuid,'${txBayarF07}'::uuid,'${utangF07}'::uuid,'${akunF07}'::uuid,null::uuid,90000,100000,'2026-12-09'::date) h`)
cek('F-07: bayar utang potongan sisa 0', r.rows[0].h.sisa === 0)
// Konflik versi: tidak mengubah apa pun.
r = await db.query(`select hapus_pembayaran_utang(gen_random_uuid(),'${txBayarF07}',99) h`)
cek('F-07: hapus pembayaran versi salah konflik', r.rows[0].h.status === 'konflik')
r = await db.query(`select sisa_cache from utang where id='${utangF07}'`)
cek('F-07: konflik hapus pembayaran sisa tetap 0', Number(r.rows[0].sisa_cache) === 0)
// User lain tidak bisa menghapus pembayaran A.
await db.exec(`reset role; update auth._sesi set uid='${B}'; set role authenticated;`)
r = await db.query(`select hapus_pembayaran_utang(gen_random_uuid(),'${txBayarF07}') h`)
cek('F-07: B hapus pembayaran A duplikat tanpa menyentuh', r.rows[0].h.status === 'duplikat')
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)
const opHapusBayar='60606060-6060-6060-6060-606060606060'
r = await db.query(`select hapus_pembayaran_utang('${opHapusBayar}','${txBayarF07}') h`)
cek('F-07: hapus pembayaran ok sisa pulih kredit 100000', r.rows[0].h.status === 'ok' && Number(r.rows[0].h.sisa) === 100000)
r = await db.query(`select (select saldo_cache from akun where id='${akunF07}') saldo,
  (select status from utang where id='${utangF07}') status,
  (select deleted_at is not null from transaksi where id='${txBayarF07}') tx_terhapus,
  (select deleted_at is not null from pembayaran_utang where id='${bayarF07}') bayar_terhapus`)
cek('F-07: saldo pulih kas 90000, status Belum Lunas, baris soft-delete',
  Number(r.rows[0].saldo) === 500000 && r.rows[0].status === 'Belum Lunas' &&
  r.rows[0].tx_terhapus === true && r.rows[0].bayar_terhapus === true)
r = await db.query(`select hapus_pembayaran_utang('${opHapusBayar}','${txBayarF07}') h`)
cek('F-07: hapus pembayaran retry op sama idempoten', r.rows[0].h.status === 'ok')
r = await db.query(`select hapus_pembayaran_utang(gen_random_uuid(),'${txBayarF07}') h`)
cek('F-07: hapus pembayaran ulang op baru duplikat', r.rows[0].h.status === 'duplikat')
r = await db.query(`select saldo_cache from akun where id='${akunF07}'`)
cek('F-07: hapus pembayaran tidak dobel saldo', Number(r.rows[0].saldo_cache) === 500000)
// Hapus pindah saldo.
const txPindahF07='70707070-7070-7070-7070-707070707070'
r = await db.query(`select pindah_saldo(gen_random_uuid(),'${txPindahF07}','${akunF07}','${akunF07b}',50000,'2026-12-09') h`)
cek('F-07: pindah saldo ok', r.rows[0].h.status === 'ok')
r = await db.query(`select hapus_pindah_saldo(gen_random_uuid(),'${txPindahF07}',99) h`)
cek('F-07: hapus pindah versi salah konflik', r.rows[0].h.status === 'konflik')
await db.exec(`reset role; update auth._sesi set uid='${B}'; set role authenticated;`)
r = await db.query(`select hapus_pindah_saldo(gen_random_uuid(),'${txPindahF07}') h`)
cek('F-07: B hapus pindah A duplikat tanpa menyentuh', r.rows[0].h.status === 'duplikat')
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)
const opHapusPindah='80808080-8080-8080-8080-808080808080'
r = await db.query(`select hapus_pindah_saldo('${opHapusPindah}','${txPindahF07}') h`)
cek('F-07: hapus pindah ok', r.rows[0].h.status === 'ok')
r = await db.query(`select hapus_pindah_saldo('${opHapusPindah}','${txPindahF07}') h`)
cek('F-07: hapus pindah retry idempoten', r.rows[0].h.status === 'ok')
r = await db.query(`select hapus_pindah_saldo(gen_random_uuid(),'${txPindahF07}') h`)
cek('F-07: hapus pindah ulang duplikat', r.rows[0].h.status === 'duplikat')
r = await db.query(`select (select saldo_cache from akun where id='${akunF07}') asal,
  (select saldo_cache from akun where id='${akunF07b}') tujuan`)
cek('F-07: saldo pindah pulih 500000/0 tanpa dobel',
  Number(r.rows[0].asal) === 500000 && Number(r.rows[0].tujuan) === 0)
r = await db.query(`select * from rekonsiliasi_saldo()`)
cek('F-07: rekonsiliasi saldo selisih nol sesudah hapus multi-baris',
  r.rows.every((x) => Number(x.selisih) === 0))
await db.exec(`reset role; set role anon;`)
let anonHapusBayar = false, anonHapusPindah = false
try { await db.query(`select hapus_pembayaran_utang(gen_random_uuid(),'${txBayarF07}')`) } catch { anonHapusBayar = true }
try { await db.query(`select hapus_pindah_saldo(gen_random_uuid(),'${txPindahF07}')`) } catch { anonHapusPindah = true }
cek('F-07: anon hapus pembayaran ditolak', anonHapusBayar)
cek('F-07: anon hapus pindah ditolak', anonHapusPindah)
await db.exec(`reset role;`)

// F-07 lanjutan (migrasi 0012): baris multi-tabel tidak boleh diedit/dihapus
// lewat op transaksi umum — pembayaran utang dan pindah saldo hanya lewat
// RPC khusus, kalau tidak sisa_cache/pembayaran/dari-ke ikut rusak diam-diam.
const akunG='11111111-2222-4333-8444-555555555555', akunG2='22222222-3333-4444-8555-666666666666'
const utangG='33333333-4444-4555-8666-777777777777'
await db.exec(`insert into akun(id,user_id,nama,saldo_awal,saldo_cache) values
  ('${akunG}','${A}','G',300000,300000),('${akunG2}','${A}','G2',0,0);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('${utangG}','${A}','G',100000,100000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
const bayarG='44444444-5555-4666-8777-888888888888', txBayarG='55555555-6666-4777-8888-999999999999'
r = await db.query(`select bayar_utang('${bayarG}'::uuid,'${txBayarG}'::uuid,'${utangG}'::uuid,'${akunG}'::uuid,null::uuid,40000,40000,'2026-12-09'::date) h`)
cek('F-07G: bayar utang ok sisa 60000', r.rows[0].h.sisa === 60000)
const versiTxBayar = Number((await db.query(`select version from transaksi where id='${txBayarG}'`)).rows[0].version)
const editBayar = JSON.stringify({ jenis: 'pengeluaran', jumlah: 99999, akun_id: akunG, tanggal: '2026-12-09' })
r = await db.query(`select terapkan_op_transaksi(gen_random_uuid(),'${txBayarG}',${versiTxBayar},'${editBayar}') h`)
cek('F-07G: edit transaksi pembayaran via op umum konflik', r.rows[0].h.status === 'konflik')
const hapusBayar = JSON.stringify({ jenis: 'pengeluaran', jumlah: 40000, akun_id: akunG, tanggal: '2026-12-09', deleted: true })
r = await db.query(`select terapkan_op_transaksi(gen_random_uuid(),'${txBayarG}',${versiTxBayar},'${hapusBayar}') h`)
cek('F-07G: hapus transaksi pembayaran via op umum konflik', r.rows[0].h.status === 'konflik')
r = await db.query(`select (select jumlah from transaksi where id='${txBayarG}') jumlah,
  (select deleted_at is null from transaksi where id='${txBayarG}') aktif,
  (select sisa_cache from utang where id='${utangG}') sisa,
  (select saldo_cache from akun where id='${akunG}') saldo`)
cek('F-07G: konflik op umum tidak mengubah jumlah/sisa/saldo',
  Number(r.rows[0].jumlah) === 40000 && r.rows[0].aktif === true &&
  Number(r.rows[0].sisa) === 60000 && Number(r.rows[0].saldo) === 260000)
const txPindahG='66666666-7777-4888-8999-aaaaaaaaaaaa'
r = await db.query(`select pindah_saldo(gen_random_uuid(),'${txPindahG}','${akunG}','${akunG2}',50000,'2026-12-09') h`)
cek('F-07G: pindah saldo ok', r.rows[0].h.status === 'ok')
const versiTxPindah = Number((await db.query(`select version from transaksi where id='${txPindahG}'`)).rows[0].version)
r = await db.query(`select terapkan_op_transaksi(gen_random_uuid(),'${txPindahG}',${versiTxPindah},'${editBayar}') h`)
cek('F-07G: edit transaksi pindah via op umum konflik', r.rows[0].h.status === 'konflik')
r = await db.query(`select (select jenis from transaksi where id='${txPindahG}') jenis,
  (select saldo_cache from akun where id='${akunG}') asal,
  (select saldo_cache from akun where id='${akunG2}') tujuan`)
cek('F-07G: konflik edit pindah tidak mengubah jenis/saldo',
  r.rows[0].jenis === 'pindah' && Number(r.rows[0].asal) === 210000 && Number(r.rows[0].tujuan) === 50000)
// Akun tujuan/sumber terhapus di perangkat lain: RPC khusus menolak utuh.
await db.exec(`reset role; update akun set deleted_at=now() where id='${akunG2}';
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select pindah_saldo(gen_random_uuid(),gen_random_uuid(),'${akunG}','${akunG2}',10000,'2026-12-09') h`)
cek('F-07G: pindah ke akun terhapus tidak ditemukan', r.rows[0].h.status === 'tidak_ditemukan')
r = await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),'${utangG}'::uuid,'${akunG2}'::uuid,null::uuid,10000,10000,'2026-12-09'::date) h`)
cek('F-07G: bayar utang dari akun terhapus ditolak', r.rows[0].h.status === 'tidak_ditemukan')
r = await db.query(`select (select saldo_cache from akun where id='${akunG}') saldo,
  (select sisa_cache from utang where id='${utangG}') sisa`)
cek('F-07G: penolakan akun terhapus tidak mengubah saldo/sisa',
  Number(r.rows[0].saldo) === 210000 && Number(r.rows[0].sisa) === 60000)
await db.exec(`reset role;`)

// Migrasi 0013: status utang turunan sisa_cache di server (payload klien /
// impor / PATCH langsung tidak dipercaya). Bulan budget 01-12 regresi 0003.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
const utangS='77777777-8888-4999-8aaa-bbbbbbbbbbbb'
r = await db.query(`select terapkan_op(gen_random_uuid(),'utang','insert','${utangS}',0,'{"nama_pihak":"S","total":50000,"status":"Lunas"}') h`)
cek('0013: insert utang status Lunas payload ok', r.rows[0].h.status === 'ok')
r = await db.query(`select status, sisa_cache from utang where id='${utangS}'`)
cek('0013: sisa>0 status dipaksa Belum Lunas', r.rows[0].status === 'Belum Lunas' && Number(r.rows[0].sisa_cache) === 50000)
const utangImporS='88888888-9999-4aaa-8bbb-cccccccccccc'
const barisUtangS = JSON.stringify([{ id: utangImporS, nama_pihak: 'ImporS', total: 10000, sisa_cache: 0, status: 'Ngawur' }])
r = await db.query(`select impor_baris('utang','${barisUtangS}') h`)
cek('0013: impor utang sisa 0 ok', Number(r.rows[0].h.dimasukkan) === 1)
r = await db.query(`select status from utang where id='${utangImporS}'`)
cek('0013: sisa 0 status dipaksa Lunas', r.rows[0].status === 'Lunas')
let patchStatusDitolak = false
try { await db.query(`update utang set status='Ngawur' where id='${utangS}'`) } catch { patchStatusDitolak = true }
cek('0013: PATCH langsung status ditolak (least privilege)', patchStatusDitolak)
await db.exec(`reset role; insert into kategori(id,user_id,nama,jenis) values('c3c3c3c3-c3c3-c3c3-c3c3-c3c3c3c3c3c4','${A}','KatBulan','pengeluaran') on conflict (id) do nothing;
  update auth._sesi set uid='${A}'; set role authenticated;`)
// Sejak 0030 penolakannya berupa tidak_valid tersimpan, bukan exception.
r = await db.query(`select terapkan_op(gen_random_uuid(),'budget','insert',gen_random_uuid(),0,'{"kategori_id":"c3c3c3c3-c3c3-c3c3-c3c3-c3c3c3c3c3c4","bulan":"2026-13","batas":1000}') h`)
cek('regresi 0003: budget bulan 13 ditolak tidak_valid', r.rows[0].h.status === 'tidak_valid')
await db.exec(`reset role;`)

// Migrasi 0014: penanda_migrasi membuktikan guard 0012 + trigger/constraint
// 0013 dari katalog; anon ditolak (least privilege).
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select penanda_migrasi() h`)
cek('0029: penanda versi >=39 semua bukti katalog termasuk guard kategori+baris+transaksi+pembayaran+utang tertaut+total utang terbukti',
  r.rows[0].h.versi >= 39 && r.rows[0].h.guard_op_racun === true && r.rows[0].h.guard_total_utang === true && r.rows[0].h.guard_utang_tertaut === true && r.rows[0].h.guard_pembayaran_aktif === true && r.rows[0].h.guard_transaksi_aktif === true && r.rows[0].h.guard_baris_aktif === true && r.rows[0].h.guard_multi_tabel === true && r.rows[0].h.status_utang_turunan === true && r.rows[0].h.update_langsung_tertutup === true && r.rows[0].h.rebuild_tanpa_bump_palsu === true && r.rows[0].h.kunci_basis_mata_uang === true && r.rows[0].h.grant_berbahaya_tertutup === true && r.rows[0].h.fungsi_internal_tertutup === true && r.rows[0].h.delete_langsung_tertutup === true && r.rows[0].h.guard_kategori_terpakai === true)
await db.exec(`reset role; set role anon;`)
let penandaAnonDitolak = false
try { await db.query(`select penanda_migrasi()`) } catch { penandaAnonDitolak = true }
cek('0014: anon ditolak penanda_migrasi', penandaAnonDitolak)
await db.exec(`reset role;`)


// Migrasi 0015: UPDATE langsung tabel data ditutup (bypass version/cache),
// tautan impor lewat RPC tervalidasi, profil hanya mata uang.
await db.exec(`reset role; insert into profil(user_id,nama) values('${A}','Boss')
  on conflict (user_id) do nothing;
  update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, sql] of [
  ['akun nama', `update akun set nama='X' where id='${akun}'`],
  ['akun deleted_at', `update akun set deleted_at=now() where id='${akun}'`],
  ['utang arah', `update utang set arah='piutang' where id='${utang}'`],
  ['transaksi deleted_at', `update transaksi set deleted_at=now() where id='${tx}'`],
  ['transaksi tautan', `update transaksi set pembayaran_utang_id=null where id='${tx}'`],
  ['pembayaran deleted_at', `update pembayaran_utang set deleted_at=now() where id='${bayar}'`],
  ['budget batas', `update budget set batas=1`],
  ['kategori nama', `update kategori set nama='X'`],
  ['profil nama', `update profil set nama='X' where user_id='${A}'`],
]) {
  let ditolak = false
  try { await db.query(sql) } catch { ditolak = true }
  cek(`0015: UPDATE langsung ${nama} ditolak`, ditolak)
}
await db.query(`update profil set mata_uang='USD', mata_uang_ditetapkan=true where user_id='${A}'`)
r = await db.query(`select mata_uang from profil where user_id='${A}'`)
cek('0015: PATCH profil mata_uang tetap boleh', r.rows[0].mata_uang === 'USD')
const utangT='99999999-8888-4777-8666-555555555555', bayarT='99999999-8888-4777-8666-444444444444', txT='99999999-8888-4777-8666-333333333333'
const akunT='99999999-8888-4777-8666-222222222222'
await db.exec(`reset role; insert into akun(id,user_id,nama,saldo_cache,saldo_awal) values('${akunT}','${A}','Taut',100000,100000); insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('${utangT}','${A}','Taut',10000,10000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
await db.query(`select bayar_utang('${bayarT}'::uuid,'${txT}'::uuid,'${utangT}'::uuid,'${akunT}'::uuid,null::uuid,10000,10000,'2026-12-09'::date) h`)
r = await db.query(`select tautkan_pembayaran_impor('${txT}','${bayarT}') h`)
cek('0015: tautkan pasangan sah idempoten ok', r.rows[0].h.status === 'ok')
let tautanSalahDitolak = false
try { await db.query(`select tautkan_pembayaran_impor('${tx2}','${bayarT}')`) } catch { tautanSalahDitolak = true }
cek('0015: tautkan pembayaran ke transaksi lain ditolak', tautanSalahDitolak)
await db.exec(`reset role; set role anon;`)
let tautanAnonDitolak = false
try { await db.query(`select tautkan_pembayaran_impor('${txT}','${bayarT}')`) } catch { tautanAnonDitolak = true }
cek('0015: anon ditolak tautkan_pembayaran_impor', tautanAnonDitolak)
await db.exec(`reset role;`)

// Migrasi 0016 (F-06): rebuild yang hasilnya sama tidak boleh menaikkan
// version — bump palsu membuat op perangkat lain konflik tanpa perubahan.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
const vAkunT0 = Number((await db.query(`select version from akun where id='${akunT}'`)).rows[0].version)
const vUtangT0 = Number((await db.query(`select version from utang where id='${utangT}'`)).rows[0].version)
r = await db.query(`select * from rebuild_saldo_cache()`)
cek('0016: rebuild saldo tetap mengembalikan semua akun aktif',
  r.rows.some((x) => x.akun_id === akunT && Number(x.saldo_cache) === 90000))
await db.query(`select rebuild_sisa_utang()`)
await db.query(`select * from rebuild_saldo_cache()`)
await db.query(`select rebuild_sisa_utang()`)
r = await db.query(`select (select version from akun where id='${akunT}') va,
  (select version from utang where id='${utangT}') vu`)
cek('0016: rebuild tanpa perubahan tidak menaikkan version akun/utang',
  Number(r.rows[0].va) === vAkunT0 && Number(r.rows[0].vu) === vUtangT0)
// Drift nyata tetap diperbaiki dan version naik tepat sekali.
await db.exec(`reset role; update akun set saldo_cache=1 where id='${akunT}';
  update utang set sisa_cache=9999 where id='${utangT}';
  update auth._sesi set uid='${A}'; set role authenticated;`)
const vAkunDrift = Number((await db.query(`select version from akun where id='${akunT}'`)).rows[0].version)
const vUtangDrift = Number((await db.query(`select version from utang where id='${utangT}'`)).rows[0].version)
await db.query(`select * from rebuild_saldo_cache()`)
await db.query(`select rebuild_sisa_utang()`)
r = await db.query(`select (select saldo_cache from akun where id='${akunT}') s,
  (select version from akun where id='${akunT}') va,
  (select sisa_cache from utang where id='${utangT}') sisa,
  (select version from utang where id='${utangT}') vu`)
cek('0016: drift saldo/sisa diperbaiki, version naik sekali',
  Number(r.rows[0].s) === 90000 && Number(r.rows[0].va) === vAkunDrift + 1 &&
  Number(r.rows[0].sisa) === 0 && Number(r.rows[0].vu) === vUtangDrift + 1)
await db.exec(`reset role;`)

// Migrasi 0017 (F-03 lanjutan): basis mata uang yang sudah ditetapkan
// terkunci di server. PATCH profil masih terbuka per kolom sejak 0015,
// jadi tanpa guard ini klien bisa mengganti basis sesudah data ada dan
// semua nominal berubah arti; format kode juga belum divalidasi server.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, sql] of [
  ['ganti basis terkunci USD->EUR', `update profil set mata_uang='EUR' where user_id='${A}'`],
  ['lepas penanda ditetapkan', `update profil set mata_uang_ditetapkan=false where user_id='${A}'`],
  ['format kode kecil', `update profil set mata_uang='usd' where user_id='${A}'`],
]) {
  let ditolak = false
  try { await db.query(sql) } catch { ditolak = true }
  cek(`0017: ${nama} ditolak`, ditolak)
}
await db.query(`update profil set mata_uang='USD', mata_uang_ditetapkan=true where user_id='${A}'`)
r = await db.query(`select mata_uang, mata_uang_ditetapkan from profil where user_id='${A}'`)
cek('0017: tulis ulang basis sama idempoten ok',
  r.rows[0].mata_uang === 'USD' && r.rows[0].mata_uang_ditetapkan === true)
const C = '33333333-3333-3333-3333-333333333333'
await db.exec(`reset role; insert into profil(user_id,nama) values('${C}','Baru')
  on conflict (user_id) do nothing;
  update auth._sesi set uid='${C}'; set role authenticated;`)
for (const kode of ['sgd', 'SGDD', 'S1D', '']) {
  let ditolak = false
  try { await db.query(`update profil set mata_uang='${kode}', mata_uang_ditetapkan=true where user_id='${C}'`) } catch { ditolak = true }
  cek(`0017: kode mata uang '${kode}' ditolak`, ditolak)
}
await db.query(`update profil set mata_uang='SGD', mata_uang_ditetapkan=true where user_id='${C}'`)
r = await db.query(`select mata_uang from profil where user_id='${C}'`)
cek('0017: penetapan pertama basis sah ok', r.rows[0].mata_uang === 'SGD')
const D = '44444444-4444-4444-4444-444444444444'
await db.exec(`reset role; insert into profil(user_id,nama) values('${D}','Lama')
  on conflict (user_id) do nothing;
  update auth._sesi set uid='${D}'; set role authenticated;`)
await db.query(`update profil set mata_uang='EUR', mata_uang_ditetapkan=false where user_id='${D}'`)
r = await db.query(`select mata_uang_ditetapkan from profil where user_id='${D}'`)
cek('0017: basis non-IDR otomatis terkunci (setara logika klien)',
  r.rows[0].mata_uang_ditetapkan === true)
await db.exec(`reset role;`)

// F-03/OWASP API1: composite FK (id,user_id) sejak 0003 harus menolak
// impor/op yang menunjuk akun/kategori/utang pengguna lain
// (referensi lintas tenant) di semua jalur tulis.
const akunB = 'b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1'
const katB = 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2'
const utangB = 'b3b3b3b3-b3b3-b3b3-b3b3-b3b3b3b3b3b3'
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('${akunB}','${B}','Dompet B',5000)
  on conflict (id) do nothing;
  insert into kategori(id,user_id,nama,jenis) values('${katB}','${B}','Kat B','pengeluaran')
  on conflict (id) do nothing;
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('${utangB}','${B}','Pihak B',7000,7000)
  on conflict (id) do nothing;
  update auth._sesi set uid='${A}'; set role authenticated;`)
const akunSendiri = 'e7e7e7e7-e7e7-e7e7-e7e7-e7e7e7e7e7e7'
await db.query(`select impor_baris('akun','[{"id":"${akunSendiri}","nama":"Sendiri","saldo_awal":50000}]')`)
for (const [nama, sql] of [
  ['impor transaksi ke akun user lain',
    `select impor_baris('transaksi','[{"id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","jenis":"pengeluaran","jumlah":1000,"akun_id":"${akunB}","tanggal":"2026-12-09"}]')`],
  ['impor transaksi ke kategori user lain',
    `select impor_baris('transaksi','[{"id":"e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2","jenis":"pengeluaran","jumlah":1000,"akun_id":"${akunSendiri}","kategori_id":"${katB}","tanggal":"2026-12-09"}]')`],
  ['impor pembayaran ke utang user lain',
    `select impor_baris('pembayaran_utang','[{"id":"e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3","utang_id":"${utangB}","jumlah":1000,"kredit":1000,"tanggal":"2026-12-09"}]')`],
  ['impor budget ke kategori user lain',
    `select impor_baris('budget','[{"id":"e4e4e4e4-e4e4-e4e4-e4e4-e4e4e4e4e4e4","kategori_id":"${katB}","bulan":"2026-12","batas":1000}]')`],
  ['op budget ke kategori user lain',
    `select terapkan_op(gen_random_uuid(),'budget','insert','e5e5e5e5-e5e5-e5e5-e5e5-e5e5e5e5e5e5',0,'{"kategori_id":"${katB}","bulan":"2026-12","batas":1000}')`],
]) {
  let ditolak = false
  try {
    const hasil = await db.query(sql)
    // 0021: op budget lintas tenant ditolak sebagai status, bukan exception.
    const h = hasil.rows[0]?.terapkan_op ?? hasil.rows[0]?.h
    ditolak = h?.status === 'tidak_ditemukan' || h?.status === 'konflik'
  } catch { ditolak = true }
  cek(`referensi lintas tenant: ${nama} ditolak`, ditolak)
}
// Referensi milik sendiri tetap jalan.
r = await db.query(`select impor_baris('transaksi','[{"id":"e6e6e6e6-e6e6-e6e6-e6e6-e6e6e6e6e6e6","jenis":"pengeluaran","jumlah":1000,"akun_id":"${akunSendiri}","tanggal":"2026-12-09"}]') h`)
cek('referensi milik sendiri: impor transaksi akun sendiri ok', r.rows[0].h.dimasukkan === 1)
await db.exec(`reset role;`)

// 0018: grant bawaan Supabase (truncate/references/trigger) tertutup.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, sql] of [
  ['truncate akun', 'truncate akun'],
  ['truncate transaksi', 'truncate transaksi'],
]) {
  let ditolak=false; try{ await db.query(sql)}catch{ditolak=true}
  cek(`0018: authenticated ${nama} ditolak`, ditolak)
}
r = await db.query(`select has_table_privilege('authenticated','public.akun','references') ref, has_table_privilege('authenticated','public.akun','trigger') trg, has_table_privilege('anon','public.akun','truncate') anon_trunc, has_table_privilege('authenticated','public.akun','select') sel`)
cek('0018: references/trigger/anon-truncate tertutup, select tetap', r.rows[0].ref===false && r.rows[0].trg===false && r.rows[0].anon_trunc===false && r.rows[0].sel===true)
await db.exec(`reset role;`)

// 0019: fungsi internal/trigger tidak bisa dipanggil klien langsung
// (default privileges Supabase memberi execute ke authenticated; revoke
// dari public/anon saja tidak mencabut grant eksplisit itu).
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, sql] of [
  ['_delta_transaksi', `select _delta_transaksi('pemasukan', 1000)`],
  ['_jaga_version', `select _jaga_version()`],
  ['_saldo_awal_dari_cache', `select _saldo_awal_dari_cache()`],
  ['_status_utang_turunan', `select _status_utang_turunan()`],
  ['_kunci_basis_mata_uang', `select _kunci_basis_mata_uang()`],
]) {
  let ditolak=false; try{ await db.query(sql)}catch{ditolak=true}
  cek(`0019: authenticated panggil ${nama} ditolak`, ditolak)
}
// Trigger + RPC resmi tetap jalan sesudah pencabutan.
r = await db.query(`select terapkan_op('19191919-1919-1919-1919-191919191919','kategori','insert','19191919-1919-1919-1919-191919191920',0,'{"nama":"Uji0019","jenis":"pengeluaran"}') h`)
cek('0019: RPC resmi + trigger version tetap jalan', r.rows[0].h.status === 'ok')
await db.exec(`reset role;`)

// 0020: DELETE fisik langsung ditolak izin, termasuk baris sendiri yang
// tidak dirujuk FK (tes lama hanya membuktikan penolakan FK). Soft-delete
// lewat RPC dan hapus_semua_data tetap jalan sebagai pemilik fungsi.
await db.exec(`insert into kategori(id,user_id,nama,jenis) values('20202020-2020-2020-2020-202020202020','${A}','Uji0020','pengeluaran');
  update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, sql] of [
  ['delete kategori sendiri', `delete from kategori where id='20202020-2020-2020-2020-202020202020'`],
  ['delete transaksi sendiri', `delete from transaksi where id='${tx2}'`],
  ['delete akun sendiri', `delete from akun where id='${akun}'`],
  ['delete profil sendiri', `delete from profil where user_id='${A}'`],
]) {
  let ditolak=false; try{ await db.query(sql)}catch{ditolak=true}
  cek(`0020: authenticated ${nama} ditolak`, ditolak)
}
r = await db.query(`select terapkan_op('20202020-2020-2020-2020-202020202021','kategori','delete','20202020-2020-2020-2020-202020202020',1,'{}') h`)
cek('0020: soft-delete lewat RPC tetap jalan', r.rows[0].h.status === 'ok')
await db.exec(`reset role;`)


// 0021: hapus kategori terpakai = konflik server (bukan hanya cek lokal
// klien); budget tidak boleh menunjuk kategori terhapus. Jalur sah tetap ok.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('21212121-2121-2121-2121-212121212120','${A}','Uji0021',100000);
  insert into kategori(id,user_id,nama,jenis) values
  ('21212121-2121-2121-2121-212121212121','${A}','Uji0021Tx','pengeluaran'),
  ('21212121-2121-2121-2121-212121212122','${A}','Uji0021Budget','pengeluaran'),
  ('21212121-2121-2121-2121-212121212123','${A}','Uji0021Hapus','pengeluaran');
  update kategori set deleted_at=now() where id='21212121-2121-2121-2121-212121212123';
  insert into transaksi(id,user_id,jenis,jumlah,akun_id,kategori_id,tanggal)
    values('21212121-2121-2121-2121-212121212124','${A}','pengeluaran',1000,'21212121-2121-2121-2121-212121212120','21212121-2121-2121-2121-212121212121','2026-12-09');
  insert into budget(id,user_id,kategori_id,bulan,batas)
    values('21212121-2121-2121-2121-212121212125','${A}','21212121-2121-2121-2121-212121212122','2026-12',100000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select terapkan_op('21212121-2121-2121-2121-212121212126','kategori','delete','21212121-2121-2121-2121-212121212121',1,'{}') h`)
cek('0021: hapus kategori dipakai transaksi konflik', r.rows[0].h.status === 'konflik' && r.rows[0].h.alasan === 'kategori_masih_dipakai')
r = await db.query(`select terapkan_op('21212121-2121-2121-2121-212121212127','kategori','delete','21212121-2121-2121-2121-212121212122',1,'{}') h`)
cek('0021: hapus kategori dipakai budget konflik', r.rows[0].h.status === 'konflik' && r.rows[0].h.alasan === 'kategori_masih_dipakai')
r = await db.query(`select terapkan_op('21212121-2121-2121-2121-212121212128','budget','insert','21212121-2121-2121-2121-212121212129',0,'{"kategori_id":"21212121-2121-2121-2121-212121212123","bulan":"2026-12","batas":50000}') h`)
cek('0021: budget kategori terhapus tidak_ditemukan', r.rows[0].h.status === 'tidak_ditemukan' && r.rows[0].h.alasan === 'kategori_tidak_aktif')
r = await db.query(`select terapkan_op('21212121-2121-2121-2121-21212121212a','budget','insert','21212121-2121-2121-2121-21212121212b',0,'{"kategori_id":"21212121-2121-2121-2121-212121212121","bulan":"2026-12","batas":50000}') h`)
cek('0021: budget kategori aktif tetap ok', r.rows[0].h.status === 'ok')
await db.exec(`reset role;`)
r = await db.query(`select deleted_at from kategori where id='21212121-2121-2121-2121-212121212121'`)
cek('0021: kategori terpakai tidak ikut terhapus', r.rows[0].deleted_at === null)

// 0022: op update/delete tidak boleh mengubah baris yang sudah
// soft-delete (rename/hapus ulang/ubah total utang terhapus), walau
// base_version cocok. Baris aktif tetap bisa diubah.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache,deleted_at) values('22222222-2222-2222-2222-222222222220','${A}','Uji0022Akun',0,now());
  insert into kategori(id,user_id,nama,jenis,deleted_at) values('22222222-2222-2222-2222-222222222221','${A}','Uji0022Kat','pengeluaran',now());
  insert into utang(id,user_id,nama_pihak,arah,tipe,total,sisa_cache,deleted_at) values('22222222-2222-2222-2222-222222222222','${A}','Uji0022','utang','Utang',100000,100000,now());
  insert into budget(id,user_id,kategori_id,bulan,batas,deleted_at) values('22222222-2222-2222-2222-222222222223','${A}','21212121-2121-2121-2121-212121212121','2027-01',100000,now());
  insert into kategori(id,user_id,nama,jenis) values('22222222-2222-2222-2222-222222222224','${A}','Uji0022Aktif','pengeluaran');
  update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, sql] of [
  ['rename akun terhapus', `select terapkan_op('22222222-2222-2222-2222-222222222230','akun','update','22222222-2222-2222-2222-222222222220',1,'{"nama":"Baru"}') h`],
  ['hapus ulang kategori terhapus', `select terapkan_op('22222222-2222-2222-2222-222222222231','kategori','delete','22222222-2222-2222-2222-222222222221',1,'{}') h`],
  ['ubah total utang terhapus', `select terapkan_op('22222222-2222-2222-2222-222222222232','utang','update','22222222-2222-2222-2222-222222222222',1,'{"total":50000}') h`],
  ['ubah budget terhapus', `select terapkan_op('22222222-2222-2222-2222-222222222233','budget','update','22222222-2222-2222-2222-222222222223',1,'{"batas":50000}') h`],
]) {
  r = await db.query(sql)
  cek(`0022: ${nama} konflik`, r.rows[0].h.status === 'konflik')
}
r = await db.query(`select terapkan_op('22222222-2222-2222-2222-222222222234','kategori','update','22222222-2222-2222-2222-222222222224',1,'{"nama":"Uji0022Aktif2"}') h`)
cek('0022: rename kategori aktif tetap ok', r.rows[0].h.status === 'ok')
r = await db.query(`select penanda_migrasi() h`)
cek('0028: penanda versi >=39 + guard baris/transaksi/pembayaran aktif', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_baris_aktif === true && r.rows[0].h.guard_transaksi_aktif === true && r.rows[0].h.guard_pembayaran_aktif === true)
await db.exec(`reset role;`)


// 0023: op transaksi tidak boleh mengedit (menghidupkan lagi + saldo
// dobel) atau menghapus ulang transaksi yang sudah soft-delete.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('23232323-2323-2323-2323-232323232320','${A}','Uji0023',100000);
  insert into transaksi(id,user_id,jenis,jumlah,akun_id,tanggal,deleted_at) values('23232323-2323-2323-2323-232323232321','${A}','pengeluaran',30000,'23232323-2323-2323-2323-232323232320','2026-12-09',now());
  insert into transaksi(id,user_id,jenis,jumlah,akun_id,tanggal) values('23232323-2323-2323-2323-232323232322','${A}','pengeluaran',10000,'23232323-2323-2323-2323-232323232320','2026-12-09');
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select terapkan_op_transaksi('23232323-2323-2323-2323-232323232330','23232323-2323-2323-2323-232323232321',1,'{"jenis":"pengeluaran","jumlah":30000,"akun_id":"23232323-2323-2323-2323-232323232320","tanggal":"2026-12-09"}') h`)
cek('0023: edit transaksi terhapus konflik', r.rows[0].h.status === 'konflik' && r.rows[0].h.alasan === 'transaksi_sudah_terhapus')
r = await db.query(`select terapkan_op_transaksi('23232323-2323-2323-2323-232323232331','23232323-2323-2323-2323-232323232321',1,'{"jenis":"pengeluaran","jumlah":30000,"akun_id":"23232323-2323-2323-2323-232323232320","tanggal":"2026-12-09","deleted":true}') h`)
cek('0023: hapus ulang transaksi terhapus konflik', r.rows[0].h.status === 'konflik')
r = await db.query(`select terapkan_op_transaksi('23232323-2323-2323-2323-232323232332','23232323-2323-2323-2323-232323232322',1,'{"jenis":"pengeluaran","jumlah":15000,"akun_id":"23232323-2323-2323-2323-232323232320","tanggal":"2026-12-09"}') h`)
cek('0023: edit transaksi aktif tetap ok', r.rows[0].h.status === 'ok')
await db.exec(`reset role;`)
r = await db.query(`select (select saldo_cache from akun where id='23232323-2323-2323-2323-232323232320') saldo,
  (select deleted_at is not null from transaksi where id='23232323-2323-2323-2323-232323232321') tetap_terhapus,
  (select version from transaksi where id='23232323-2323-2323-2323-232323232321') versi`)
cek('0023: saldo hanya berubah edit aktif, baris terhapus utuh', Number(r.rows[0].saldo) === 95000 && r.rows[0].tetap_terhapus === true && r.rows[0].versi === 1)

// 0024: pembayaran sudah soft-delete tetapi transaksi pasangannya masih
// aktif (impor tidak konsisten) — hapus khusus tidak boleh memulihkan
// sisa utang + saldo akun untuk kedua kalinya.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('24242424-2424-2424-2424-242424242420','${A}','Uji0024',70000);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('24242424-2424-2424-2424-242424242421','${A}','Uji0024',100000,70000);
  insert into pembayaran_utang(id,user_id,utang_id,akun_id,jumlah,kredit,tanggal,deleted_at) values('24242424-2424-2424-2424-242424242422','${A}','24242424-2424-2424-2424-242424242421','24242424-2424-2424-2424-242424242420',30000,30000,'2026-12-09',now());
  insert into transaksi(id,user_id,jenis,jumlah,akun_id,utang_id,pembayaran_utang_id,tanggal) values('24242424-2424-2424-2424-242424242423','${A}','pengeluaran',30000,'24242424-2424-2424-2424-242424242420','24242424-2424-2424-2424-242424242421','24242424-2424-2424-2424-242424242422','2026-12-09');
  update pembayaran_utang set transaksi_id='24242424-2424-2424-2424-242424242423' where id='24242424-2424-2424-2424-242424242422';
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select hapus_pembayaran_utang('24242424-2424-2424-2424-242424242430','24242424-2424-2424-2424-242424242423') h`)
cek('0038: hapus pembayaran terhapus tuntas ok', r.rows[0].h.status === 'ok')
await db.exec(`reset role;`)
r = await db.query(`select (select saldo_cache from akun where id='24242424-2424-2424-2424-242424242420') saldo,
  (select sisa_cache from utang where id='24242424-2424-2424-2424-242424242421') sisa,
  (select deleted_at is null from transaksi where id='24242424-2424-2424-2424-242424242423') tx_aktif`)
cek('0038: saldo/sisa tidak pulih dobel, transaksi ikut terhapus', Number(r.rows[0].saldo) === 70000 && Number(r.rows[0].sisa) === 70000 && r.rows[0].tx_aktif === false)
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select penanda_migrasi() h`)
cek('0028: penanda versi >=39 + guard pembayaran aktif', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_pembayaran_aktif === true)
await db.exec(`reset role;`)

// 0025: transaksi bertaut utang_id tetapi tanpa pembayaran_utang_id
// (tautan impor belum/tidak terbentuk) tidak boleh diedit/dihapus lewat
// op umum — sisa utang tidak akan disesuaikan dan drift diam-diam.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('25252525-2525-2525-2525-252525252520','${A}','Uji0025',70000);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('25252525-2525-2525-2525-252525252521','${A}','Uji0025',100000,70000);
  insert into transaksi(id,user_id,jenis,jumlah,akun_id,utang_id,tanggal) values('25252525-2525-2525-2525-252525252522','${A}','pengeluaran',30000,'25252525-2525-2525-2525-252525252520','25252525-2525-2525-2525-252525252521','2026-12-09');
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select terapkan_op_transaksi('25252525-2525-2525-2525-252525252530','25252525-2525-2525-2525-252525252522',1,'{"jenis":"pengeluaran","jumlah":10000,"akun_id":"25252525-2525-2525-2525-252525252520","tanggal":"2026-12-09"}') h`)
cek('0025: edit transaksi tertaut utang tanpa pembayaran konflik', r.rows[0].h.status === 'konflik' && r.rows[0].h.alasan === 'transaksi_tertaut_utang')
r = await db.query(`select terapkan_op_transaksi('25252525-2525-2525-2525-252525252531','25252525-2525-2525-2525-252525252522',1,'{"jenis":"pengeluaran","jumlah":30000,"akun_id":"25252525-2525-2525-2525-252525252520","tanggal":"2026-12-09","deleted":true}') h`)
cek('0025: hapus transaksi tertaut utang tanpa pembayaran konflik', r.rows[0].h.status === 'konflik' && r.rows[0].h.alasan === 'transaksi_tertaut_utang')
await db.exec(`reset role;`)
r = await db.query(`select (select saldo_cache from akun where id='25252525-2525-2525-2525-252525252520') saldo,
  (select sisa_cache from utang where id='25252525-2525-2525-2525-252525252521') sisa,
  (select deleted_at is null and jumlah = 30000 and version = 1 from transaksi where id='25252525-2525-2525-2525-252525252522') tx_utuh`)
cek('0025: saldo/sisa/transaksi utuh', Number(r.rows[0].saldo) === 70000 && Number(r.rows[0].sisa) === 70000 && r.rows[0].tx_utuh === true)
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select penanda_migrasi() h`)
cek('0028: penanda versi >=39 + guard utang tertaut', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_utang_tertaut === true && r.rows[0].h.guard_pembayaran_aktif === true)
await db.exec(`reset role;`)

// 0026: edit total utang di bawah yang sudah terbayar tidak boleh
// meng-clamp sisa ke 0/Lunas diam-diam (terbayar turunan jadi lebih
// kecil dari pembayaran nyata). Total = terbayar tetap boleh (lunas).
await db.exec(`insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('26262626-2626-2626-2626-262626262621','${A}','Uji0026',100000,30000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select terapkan_op('26262626-2626-2626-2626-262626262630','utang','update','26262626-2626-2626-2626-262626262621',1,'{"total":50000}') h`)
cek('0026: total di bawah terbayar konflik', r.rows[0].h.status === 'konflik' && r.rows[0].h.alasan === 'total_di_bawah_terbayar')
r = await db.query(`select terapkan_op('26262626-2626-2626-2626-262626262631','utang','update','26262626-2626-2626-2626-262626262621',1,'{"total":0}') h`)
cek('0026: total nol tidak_valid bukan exception', r.rows[0].h.status === 'tidak_valid')
r = await db.query(`select terapkan_op('26262626-2626-2626-2626-262626262632','utang','update','26262626-2626-2626-2626-262626262621',1,'{"total":70000}') h`)
cek('0026: total sama dengan terbayar ok lunas', r.rows[0].h.status === 'ok')
await db.exec(`reset role;`)
r = await db.query(`select total, sisa_cache, status from utang where id='26262626-2626-2626-2626-262626262621'`)
cek('0026: total/sisa/status akhir 70000/0/Lunas', Number(r.rows[0].total) === 70000 && Number(r.rows[0].sisa_cache) === 0 && r.rows[0].status === 'Lunas')
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select penanda_migrasi() h`)
cek('0028: penanda versi >=39 + guard total utang', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_total_utang === true && r.rows[0].h.guard_utang_tertaut === true)
await db.exec(`reset role;`)

// 0027: bayar_utang/pindah_saldo deterministik gagal (kredit melebihi
// sisa sesudah perangkat lain membayar, utang/akun terhapus, nominal
// tidak valid) tidak boleh exception — exception menghentikan antrean
// outbox selamanya (op racun di kepala antrean, pull ikut tertahan).
// Harus status konflik/tidak_valid/tidak_ditemukan untuk pop-up manual.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('27272727-2727-2727-2727-272727272720','${A}','Uji0027',70000);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('27272727-2727-2727-2727-272727272721','${A}','Uji0027',100000,30000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),'27272727-2727-2727-2727-272727272721'::uuid,'27272727-2727-2727-2727-272727272720'::uuid,null::uuid,40000,40000,'2026-12-09'::date) h`)
cek('0027: kredit melebihi sisa konflik bukan exception', r.rows[0].h.status === 'konflik' && r.rows[0].h.alasan === 'kredit_melebihi_sisa')
r = await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),'27272727-2727-2727-2727-272727272721'::uuid,'27272727-2727-2727-2727-272727272720'::uuid,null::uuid,0,0,'2026-12-09'::date) h`)
cek('0027: nominal nol tidak_valid bukan exception', r.rows[0].h.status === 'tidak_valid')
r = await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'27272727-2727-2727-2727-272727272720'::uuid,null::uuid,10000,10000,'2026-12-09'::date) h`)
cek('0027: utang tidak ada tidak_ditemukan bukan exception', r.rows[0].h.status === 'tidak_ditemukan' && r.rows[0].h.alasan === 'utang_tidak_aktif')
r = await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),'27272727-2727-2727-2727-272727272721'::uuid,gen_random_uuid(),null::uuid,10000,10000,'2026-12-09'::date) h`)
cek('0027: akun tidak ada tidak_ditemukan bukan exception', r.rows[0].h.status === 'tidak_ditemukan' && r.rows[0].h.alasan === 'akun_tidak_aktif')
r = await db.query(`select pindah_saldo(gen_random_uuid(),gen_random_uuid(),'27272727-2727-2727-2727-272727272720','27272727-2727-2727-2727-272727272720',10000,'2026-12-09') h`)
cek('0027: pindah ke akun sama tidak_valid bukan exception', r.rows[0].h.status === 'tidak_valid')
await db.exec(`reset role;`)
r = await db.query(`select (select saldo_cache from akun where id='27272727-2727-2727-2727-272727272720') saldo,
  (select sisa_cache from utang where id='27272727-2727-2727-2727-272727272721') sisa,
  (select count(*)::int from pembayaran_utang where utang_id='27272727-2727-2727-2727-272727272721') bayar`)
cek('0027: saldo/sisa utuh, tanpa pembayaran hantu', Number(r.rows[0].saldo) === 70000 && Number(r.rows[0].sisa) === 30000 && r.rows[0].bayar === 0)
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select penanda_migrasi() h`)
cek('0028: penanda versi >=39 + guard op racun', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_op_racun === true && r.rows[0].h.guard_total_utang === true)
await db.exec(`reset role;`)

// 0028: hapus khusus dengan pasangan terhapus/tautan tidak cocok dan
// koreksi saldo null harus konflik/tidak_valid, cache tidak disentuh.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache,deleted_at) values
    ('28282828-2828-2828-2828-282828282820','${A}','Aktif0028',50000,null),
    ('28282828-2828-2828-2828-282828282821','${A}','Hapus0028',20000,now());
  insert into transaksi(id,user_id,jenis,jumlah,dari_id,ke_id,tanggal) values
    ('28282828-2828-2828-2828-282828282822','${A}','pindah',10000,
     '28282828-2828-2828-2828-282828282820','28282828-2828-2828-2828-282828282821','2026-12-09');
  insert into utang(id,user_id,nama_pihak,total,sisa_cache,deleted_at) values
    ('28282828-2828-2828-2828-282828282823','${A}','Hapus0028',100000,60000,now());
  insert into transaksi(id,user_id,jenis,jumlah,akun_id,utang_id,tanggal) values
    ('28282828-2828-2828-2828-282828282824','${A}','pengeluaran',40000,
     '28282828-2828-2828-2828-282828282820','28282828-2828-2828-2828-282828282823','2026-12-09');
  insert into pembayaran_utang(id,user_id,utang_id,transaksi_id,akun_id,jumlah,kredit,tanggal) values
    ('28282828-2828-2828-2828-282828282825','${A}','28282828-2828-2828-2828-282828282823',
     '28282828-2828-2828-2828-282828282824','28282828-2828-2828-2828-282828282820',40000,40000,'2026-12-09');
  update transaksi set pembayaran_utang_id='28282828-2828-2828-2828-282828282825'
    where id='28282828-2828-2828-2828-282828282824';
  update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select hapus_pindah_saldo(gen_random_uuid(),'28282828-2828-2828-2828-282828282822') h`)
cek('0038: hapus pindah ke akun terhapus tuntas ok', r.rows[0].h.status === 'ok')
r = await db.query(`select hapus_pembayaran_utang(gen_random_uuid(),'28282828-2828-2828-2828-282828282824') h`)
cek('0038: hapus pembayaran utang terhapus tuntas ok', r.rows[0].h.status === 'ok')
r = await db.query(`select koreksi_saldo(gen_random_uuid(),'28282828-2828-2828-2828-282828282820',null) h`)
cek('0028: koreksi saldo null tidak_valid bukan exception', r.rows[0].h.status === 'tidak_valid' && r.rows[0].h.alasan === 'saldo_tidak_valid')
await db.exec(`reset role;`)
r = await db.query(`select (select saldo_cache from akun where id='28282828-2828-2828-2828-282828282820') saldo,
  (select saldo_cache from akun where id='28282828-2828-2828-2828-282828282821') saldo_hapus,
  (select sisa_cache from utang where id='28282828-2828-2828-2828-282828282823') sisa,
  (select count(*)::int from transaksi where id in ('28282828-2828-2828-2828-282828282822','28282828-2828-2828-2828-282828282824') and deleted_at is null) tx_aktif`)
cek('0038: saldo/sisa pulih tepat sekali, transaksi terhapus', Number(r.rows[0].saldo) === 100000 && Number(r.rows[0].saldo_hapus) === 10000 && Number(r.rows[0].sisa) === 100000 && r.rows[0].tx_aktif === 0)
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select penanda_migrasi() h`)
cek('0028: penanda versi >=39 + guard hapus khusus', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_hapus_khusus === true && r.rows[0].h.guard_op_racun === true)
await db.exec(`reset role;`)

// 0029: tautkan impor pasangan tidak cocok ditolak; terhapus-duanya sah.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values
    ('29292929-2929-2929-2929-292929292920','${A}','Aktif0029',50000),
    ('29292929-2929-2929-2929-292929292921','${A}','Lain0029',50000);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values
    ('29292929-2929-2929-2929-292929292922','${A}','Satu0029',100000,60000),
    ('29292929-2929-2929-2929-292929292923','${A}','Dua0029',100000,60000);
  insert into transaksi(id,user_id,jenis,jumlah,akun_id,utang_id,tanggal) values
    ('29292929-2929-2929-2929-292929292924','${A}','pengeluaran',40000,
     '29292929-2929-2929-2929-292929292920','29292929-2929-2929-2929-292929292922','2026-12-09');
  insert into pembayaran_utang(id,user_id,utang_id,akun_id,jumlah,kredit,tanggal) values
    ('29292929-2929-2929-2929-292929292925','${A}','29292929-2929-2929-2929-292929292923',
     '29292929-2929-2929-2929-292929292920',40000,40000,'2026-12-09'),
    ('29292929-2929-2929-2929-292929292926','${A}','29292929-2929-2929-2929-292929292922',
     '29292929-2929-2929-2929-292929292921',40000,40000,'2026-12-09');
  insert into transaksi(id,user_id,jenis,jumlah,akun_id,utang_id,tanggal,deleted_at) values
    ('29292929-2929-2929-2929-292929292927','${A}','pengeluaran',10000,
     '29292929-2929-2929-2929-292929292920','29292929-2929-2929-2929-292929292922','2026-12-09',now());
  insert into pembayaran_utang(id,user_id,utang_id,akun_id,jumlah,kredit,tanggal,deleted_at) values
    ('29292929-2929-2929-2929-292929292928','${A}','29292929-2929-2929-2929-292929292922',
     '29292929-2929-2929-2929-292929292920',10000,10000,'2026-12-09',now()),
    ('29292929-2929-2929-2929-292929292929','${A}','29292929-2929-2929-2929-292929292922',
     '29292929-2929-2929-2929-292929292920',10000,10000,'2026-12-09',null);
  update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, txId, bayarId] of [
  ['utang beda', '29292929-2929-2929-2929-292929292924', '29292929-2929-2929-2929-292929292925'],
  ['akun beda', '29292929-2929-2929-2929-292929292924', '29292929-2929-2929-2929-292929292926'],
  ['status hapus beda', '29292929-2929-2929-2929-292929292927', '29292929-2929-2929-2929-292929292929'],
]) {
  let ditolak = false
  try { await db.query(`select tautkan_pembayaran_impor('${txId}','${bayarId}')`) } catch { ditolak = true }
  cek(`0029: tautkan pasangan ${nama} ditolak`, ditolak)
}
r = await db.query(`select tautkan_pembayaran_impor('29292929-2929-2929-2929-292929292927','29292929-2929-2929-2929-292929292928') h`)
cek('0029: tautkan pasangan terhapus-duanya sah', r.rows[0].h.status === 'ok')
r = await db.query(`select penanda_migrasi() h`)
cek('0029: penanda versi >=39 + guard tautkan impor', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_tautkan_impor === true && r.rows[0].h.guard_hapus_khusus === true)
await db.exec(`reset role;`)

// 0030: payload op umum/transaksi yang tidak valid deterministik harus
// tidak_valid tersimpan di sync_ops, bukan exception yang meracuni antrean.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values
    ('30303030-3030-3030-3030-303030303020','${A}','Aktif0030',50000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, sql] of [
  ['utang total nol', `select terapkan_op('30303030-3030-3030-3030-303030303001','utang','insert','30303030-3030-3030-3030-303030303021',0,'{"nama_pihak":"X","total":0}') h`],
  ['kategori jenis salah', `select terapkan_op('30303030-3030-3030-3030-303030303002','kategori','insert','30303030-3030-3030-3030-303030303022',0,'{"nama":"X","jenis":"salah"}') h`],
  ['budget kategori bukan uuid', `select terapkan_op('30303030-3030-3030-3030-303030303003','budget','insert','30303030-3030-3030-3030-303030303023',0,'{"kategori_id":"bukan-uuid","bulan":"2026-12","batas":1000}') h`],
  ['transaksi jumlah bukan angka', `select terapkan_op_transaksi('30303030-3030-3030-3030-303030303004','30303030-3030-3030-3030-303030303024',0,'{"jenis":"pengeluaran","jumlah":"abc","akun_id":"30303030-3030-3030-3030-303030303020","tanggal":"2026-12-09"}') h`],
  ['transaksi tanggal salah', `select terapkan_op_transaksi('30303030-3030-3030-3030-303030303005','30303030-3030-3030-3030-303030303025',0,'{"jenis":"pengeluaran","jumlah":1000,"akun_id":"30303030-3030-3030-3030-303030303020","tanggal":"bukan-tanggal"}') h`],
]) {
  let hasil = null
  try { hasil = (await db.query(sql)).rows[0].h } catch { hasil = null }
  cek(`0030: ${nama} tidak_valid bukan exception`, hasil?.status === 'tidak_valid')
}
r = await db.query(`select terapkan_op('30303030-3030-3030-3030-303030303001','utang','insert','30303030-3030-3030-3030-303030303021',0,'{"nama_pihak":"X","total":0}') h`)
cek('0030: retry op tidak_valid idempoten', r.rows[0].h.status === 'tidak_valid')
await db.exec(`reset role;`)
r = await db.query(`select (select saldo_cache from akun where id='30303030-3030-3030-3030-303030303020') saldo,
  (select count(*)::int from transaksi where id in ('30303030-3030-3030-3030-303030303024','30303030-3030-3030-3030-303030303025')) tx`)
cek('0030: saldo utuh tanpa transaksi hantu', Number(r.rows[0].saldo) === 50000 && r.rows[0].tx === 0)
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r = await db.query(`select penanda_migrasi() h`)
cek('0030: penanda versi >=39 + guard op racun umum', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_op_racun_umum === true && r.rows[0].h.guard_tautkan_impor === true)
await db.exec(`reset role;`)

// 0031: tabel/operasi di luar allowlist atau payload bukan objek JSON
// harus tidak_valid tersimpan, bukan raise P0001 yang di-retry selamanya.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
for (const [nama, sql] of [
  ['tabel tidak dikenal', `select terapkan_op('31313131-3131-3131-3131-313131313001','transaksi','insert','31313131-3131-3131-3131-313131313021',0,'{"nama":"X"}') h`],
  ['operasi tidak dikenal', `select terapkan_op('31313131-3131-3131-3131-313131313002','akun','upsert','31313131-3131-3131-3131-313131313022',0,'{"nama":"X"}') h`],
  ['tabel null', `select terapkan_op('31313131-3131-3131-3131-313131313003',null::text,'insert','31313131-3131-3131-3131-313131313023',0,'{"nama":"X"}') h`],
  ['payload array', `select terapkan_op('31313131-3131-3131-3131-313131313004','akun','insert','31313131-3131-3131-3131-313131313024',0,'[1,2]') h`],
  ['payload string', `select terapkan_op('31313131-3131-3131-3131-313131313005','akun','insert','31313131-3131-3131-3131-313131313025',0,'"teks"') h`],
]) {
  let hasil = null
  try { hasil = (await db.query(sql)).rows[0].h } catch { hasil = null }
  cek(`0031: ${nama} tidak_valid bukan exception`, hasil?.status === 'tidak_valid' && hasil?.alasan === 'op_tidak_diizinkan')
}
r = await db.query(`select terapkan_op('31313131-3131-3131-3131-313131313001','transaksi','insert','31313131-3131-3131-3131-313131313021',0,'{"nama":"X"}') h`)
cek('0031: retry op tidak diizinkan idempoten', r.rows[0].h.status === 'tidak_valid')
r = await db.query(`select penanda_migrasi() h`)
cek('0031: penanda versi >=39 + guard op tidak diizinkan', r.rows[0].h.versi >= 39 && r.rows[0].h.guard_op_tidak_diizinkan === true && r.rows[0].h.guard_op_racun_umum === true)
await db.exec(`reset role;`)

// 0032: impor ulang dengan pilihan rekening eksplisit harus memperbarui
// akun_id pasangan + saldo_awal baris lama (ignore-duplicates lama membuat
// tautkan raise 'pasangan tidak cocok' P0001 di produksi).
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
const a32a='32323232-3232-3232-3232-323232323201', a32b='32323232-3232-3232-3232-323232323202'
const u32='32323232-3232-3232-3232-323232323203', t32='32323232-3232-3232-3232-323232323204', b32='32323232-3232-3232-3232-323232323205'
await db.query(`select impor_baris('akun',$1::jsonb)`,[JSON.stringify([
  {id:a32a,nama:'Lama',tipe:'Lainnya',saldo_awal:100000},
  {id:a32b,nama:'Baru',tipe:'Lainnya',saldo_awal:0}])])
await db.query(`select impor_baris('utang',$1::jsonb)`,[JSON.stringify([
  {id:u32,nama_pihak:'X',arah:'utang',tipe:'Utang',total:50000,sisa_cache:0,status:'Lunas'}])])
await db.query(`select impor_baris('transaksi',$1::jsonb)`,[JSON.stringify([
  {id:t32,jenis:'pengeluaran',jumlah:50000,akun_id:a32a,utang_id:u32,tanggal:'2026-12-01',jam:'00:00',catatan:''}])])
await db.query(`select impor_baris('pembayaran_utang',$1::jsonb)`,[JSON.stringify([
  {id:b32,utang_id:u32,transaksi_id:t32,akun_id:a32b,jumlah:50000,kredit:50000,potongan:0,tanggal:'2026-12-01'}])])
// Impor ulang: pasangan disamakan ke a32b, saldo_awal disesuaikan pilihan.
await db.query(`select impor_baris('akun',$1::jsonb)`,[JSON.stringify([
  {id:a32a,nama:'Lama',tipe:'Lainnya',saldo_awal:150000},
  {id:a32b,nama:'Baru',tipe:'Lainnya',saldo_awal:-50000}])])
await db.query(`select impor_baris('transaksi',$1::jsonb)`,[JSON.stringify([
  {id:t32,jenis:'pengeluaran',jumlah:50000,akun_id:a32b,utang_id:u32,tanggal:'2026-12-01',jam:'00:00',catatan:''}])])
await db.query(`select impor_baris('pembayaran_utang',$1::jsonb)`,[JSON.stringify([
  {id:b32,utang_id:u32,transaksi_id:t32,akun_id:a32b,jumlah:50000,kredit:50000,potongan:0,tanggal:'2026-12-01'}])])
let taut32=null
try { taut32=(await db.query(`select tautkan_pembayaran_impor('${t32}','${b32}') h`)).rows[0].h } catch { taut32=null }
cek('0032: tautkan sesudah impor ulang pilihan rekening ok', taut32?.status==='ok')
r = await db.query(`select (select akun_id from transaksi where id='${t32}') tx_akun,
  (select saldo_awal from akun where id='${a32a}') awal_a,
  (select saldo_awal from akun where id='${a32b}') awal_b`)
cek('0032: akun pasangan + saldo_awal terbarui', r.rows[0].tx_akun===a32b && Number(r.rows[0].awal_a)===150000 && Number(r.rows[0].awal_b)===-50000)
r = await db.query(`select penanda_migrasi() h`)
cek('0032: penanda versi >=39 + impor ulang rekening', r.rows[0].h.versi>=39 && r.rows[0].h.impor_ulang_rekening===true)
await db.exec(`reset role;`)

// 0033: baris pindah saldo hasil impor lama tersimpan pengeluaran+akun
// pertama (pemetaan lama belum kenal 'pindah saldo'); impor ulang 0032
// men-null-kan akun_id baris itu -> 23514 transaksi_check. Impor ulang
// harus mengoreksi jenis/dari/ke sekalian, bukan akun_id saja.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
const a33a='33333333-3333-3333-3333-333333333301', a33b='33333333-3333-3333-3333-333333333302'
const t33='33333333-3333-3333-3333-333333333303'
await db.query(`select impor_baris('akun',$1::jsonb)`,[JSON.stringify([
  {id:a33a,nama:'Asal',tipe:'Lainnya',saldo_awal:100000},
  {id:a33b,nama:'Tujuan',tipe:'Lainnya',saldo_awal:0}])])
await db.query(`select impor_baris('transaksi',$1::jsonb)`,[JSON.stringify([
  {id:t33,jenis:'pengeluaran',jumlah:40000,akun_id:a33a,tanggal:'2026-12-01',jam:'00:00',catatan:''}])])
let impor33=null
try {
  impor33=(await db.query(`select impor_baris('transaksi',$1::jsonb) h`,[JSON.stringify([
    {id:t33,jenis:'pindah',jumlah:40000,akun_id:null,dari_id:a33a,ke_id:a33b,tanggal:'2026-12-01',jam:'00:00',catatan:''}])])).rows[0].h
} catch { impor33=null }
cek('0033: impor ulang pindah lama tidak 23514', impor33?.status==='ok')
r = await db.query(`select jenis, akun_id, dari_id, ke_id from transaksi where id='${t33}'`)
cek('0033: baris lama terkoreksi jadi pindah dari-ke', r.rows[0].jenis==='pindah' && r.rows[0].akun_id===null && r.rows[0].dari_id===a33a && r.rows[0].ke_id===a33b)
r = await db.query(`select penanda_migrasi() h`)
cek('0033: penanda versi >=39 + impor ulang pindah', r.rows[0].h.versi>=39 && r.rows[0].h.impor_ulang_pindah===true)
// 0034: payload injeksi/XSS tersimpan sebagai teks, IDOR ditolak,
// purge hanya soft-delete tua milik pemanggil, audit tidak bisa dipalsu.
const a35='35353535-3535-3535-3535-353535353501', t35='35353535-3535-3535-3535-353535353502'
await db.exec(`reset role; insert into akun(id,user_id,nama,saldo_cache) values('${a35}','${A}','<script>alert(1)</script>',100000); update auth._sesi set uid='${A}'; set role authenticated;`)
const payload=JSON.stringify({jenis:'pengeluaran',jumlah:1000,akun_id:a35,tanggal:'2026-12-09',catatan:"'; drop table akun; -- <img src=x onerror=alert(1)>",user_id:B})
r=await db.query(`select terapkan_op_transaksi(gen_random_uuid(),'${t35}',0,$1::jsonb) h`,[payload])
cek('0034: payload injeksi/XSS jadi data teks', r.rows[0].h.status==='ok')
r=await db.query(`select user_id,catatan from transaksi where id='${t35}'`)
cek('0034: mass-assignment user_id payload diabaikan', r.rows[0].user_id===A && r.rows[0].catatan.includes('drop table'))
await db.exec(`reset role; update auth._sesi set uid='${B}'; set role authenticated;`)
r=await db.query(`select count(*)::int c from transaksi where id='${t35}'`)
cek('0034: IDOR B tidak melihat transaksi A', r.rows[0].c===0)
let auditPalsu=false
try{await db.query(`insert into audit_keamanan(user_id,aksi) values('${A}','hapus_akun')`)}catch{auditPalsu=true}
cek('0034: klien tidak bisa memalsu audit', auditPalsu)
await db.exec(`reset role; update transaksi set deleted_at=now()-interval '100 days' where id='${t35}'; update auth._sesi set uid='${A}'; set role authenticated;`)
let retensiDitolak=false
try{await db.query(`select purge_soft_delete(30)`)}catch{retensiDitolak=true}
cek('0034: purge retensi <90 hari ditolak', retensiDitolak)
r=await db.query(`select purge_soft_delete(90) h`)
cek('0034: purge soft-delete tua ok', r.rows[0].h.status==='ok' && r.rows[0].h.total>=1)
r=await db.query(`select count(*)::int c from transaksi where id='${t35}'`)
cek('0034: baris purge hilang fisik', r.rows[0].c===0)
r=await db.query(`select count(*)::int c from audit_keamanan where aksi='purge_soft_delete'`)
cek('0034: audit purge tercatat milik A', r.rows[0].c===1)
await db.exec(`reset role; delete from sync_ops where user_id='${A}'; insert into sync_ops(op_id,user_id,hasil) select gen_random_uuid(),'${A}','{}' from generate_series(1,300); update auth._sesi set uid='${A}'; set role authenticated;`)
let batasOp=false
try{await db.query(`select terapkan_op_transaksi(gen_random_uuid(),gen_random_uuid(),0,$1::jsonb)`,[JSON.stringify({jenis:'pengeluaran',jumlah:1,akun_id:a35,tanggal:'2026-12-09'})])}catch(e){batasOp=String(e.message).includes('BATAS_OP')}
cek('0034: batas 300 op/menit/user menahan op berikutnya', batasOp)
await db.exec(`reset role; delete from sync_ops where user_id='${A}';`)
await db.exec(`reset role;`)

// Dua sesi perangkat yang sama (user A, base_version basi di sesi 2):
// edit-vs-edit, hapus-vs-edit, dan bayar cicilan sama harus satu ok +
// satu konflik utuh, cache hanya berubah sekali. Tanpa data Boss.
const a34='34343434-3434-3434-3434-343434343401', u34='34343434-3434-3434-3434-343434343402'
const t34='34343434-3434-3434-3434-343434343403'
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('${a34}','${A}','DuaSesi',200000);
  insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('${u34}','${A}','DuaSesi',100000,100000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
const tx34 = (jumlah, extra={}) => JSON.stringify({jenis:'pengeluaran',jumlah,akun_id:a34,tanggal:'2026-12-09',catatan:'Dua sesi',...extra})
r = await db.query(`select terapkan_op_transaksi('34343434-3434-3434-3434-343434343411','${t34}',0,'${tx34(10000)}') h`)
cek('dua sesi: tambah transaksi ok', r.rows[0].h.status==='ok')
r = await db.query(`select terapkan_op_transaksi('34343434-3434-3434-3434-343434343412','${t34}',1,'${tx34(12000)}') h`)
cek('dua sesi: edit sesi 1 ok', r.rows[0].h.status==='ok')
r = await db.query(`select terapkan_op_transaksi('34343434-3434-3434-3434-343434343413','${t34}',1,'${tx34(15000)}') h`)
cek('dua sesi: edit sesi 2 base basi konflik', r.rows[0].h.status==='konflik')
r = await db.query(`select (select jumlah from transaksi where id='${t34}') jumlah,
  (select saldo_cache from akun where id='${a34}') saldo`)
cek('dua sesi: edit konflik tidak mengubah jumlah/saldo', Number(r.rows[0].jumlah)===12000 && Number(r.rows[0].saldo)===188000)
r = await db.query(`select terapkan_op_transaksi('34343434-3434-3434-3434-343434343414','${t34}',2,'${tx34(12000,{deleted:true})}') h`)
cek('dua sesi: hapus sesi 1 ok', r.rows[0].h.status==='ok')
r = await db.query(`select terapkan_op_transaksi('34343434-3434-3434-3434-343434343415','${t34}',2,'${tx34(15000)}') h`)
cek('dua sesi: edit sesudah hapus konflik', r.rows[0].h.status==='konflik')
r = await db.query(`select bayar_utang('34343434-3434-3434-3434-343434343421'::uuid,'34343434-3434-3434-3434-343434343422'::uuid,'${u34}'::uuid,'${a34}'::uuid,null::uuid,60000,60000,'2026-12-09'::date,1) h`)
cek('dua sesi: bayar cicilan sesi 1 ok', r.rows[0].h.status==='ok' && Number(r.rows[0].h.sisa)===40000)
r = await db.query(`select bayar_utang('34343434-3434-3434-3434-343434343423'::uuid,'34343434-3434-3434-3434-343434343424'::uuid,'${u34}'::uuid,'${a34}'::uuid,null::uuid,60000,60000,'2026-12-09'::date,1) h`)
cek('dua sesi: bayar cicilan sama sesi 2 konflik', r.rows[0].h.status==='konflik')
await db.exec(`reset role;`)
r = await db.query(`select (select saldo_cache from akun where id='${a34}') saldo,
  (select sisa_cache from utang where id='${u34}') sisa,
  (select count(*)::int from pembayaran_utang where utang_id='${u34}' and deleted_at is null) bayar,
  (select deleted_at is not null from transaksi where id='${t34}') terhapus`)
cek('dua sesi: cache berubah tepat sekali', Number(r.rows[0].saldo)===140000 && Number(r.rows[0].sisa)===40000 && r.rows[0].bayar===1 && r.rows[0].terhapus===true)

// 0035: cicilan + jam tersimpan di transaksi & pembayaran.
await db.exec(`reset role; update auth._sesi set uid='${A}'; insert into akun(id,user_id,nama,saldo_cache) values('35353535-3535-3535-3535-353535353538','${A}','Go-Pay',1000000); insert into utang(id,user_id,nama_pihak,tipe,total,sisa_cache) values('35353535-3535-3535-3535-353535353535','${A}','Spinjam','Cicilan',100000,100000); set role authenticated;`)
r = await db.query(`select bayar_utang('35353535-3535-3535-3535-353535353536'::uuid,'35353535-3535-3535-3535-353535353537'::uuid,'35353535-3535-3535-3535-353535353535'::uuid,'35353535-3535-3535-3535-353535353538'::uuid,null::uuid,10000,10000,'2026-08-14'::date,null,'13:45'::time) h`)
cek('0035: bayar cicilan ok', r.rows[0].h.status==='ok')
await db.exec(`reset role;`)
r = await db.query(`select (select catatan from transaksi where id='35353535-3535-3535-3535-353535353537') catatan,(select jam::text from transaksi where id='35353535-3535-3535-3535-353535353537') jam_tx,(select jam::text from pembayaran_utang where id='35353535-3535-3535-3535-353535353536') jam_bayar`)
cek('0035: catatan cicilan + jam 13:45', r.rows[0].catatan==='Bayar cicilan Spinjam' && r.rows[0].jam_tx.startsWith('13:45') && r.rows[0].jam_bayar.startsWith('13:45'))

// 0036: op baru tidak boleh membuat saldo minus; impor historis tetap bisa.
await db.exec(`reset role; insert into akun(id,user_id,nama,saldo_cache) values('36363636-3636-3636-3636-363636363601','${A}','Kosong',0),('36363636-3636-3636-3636-363636363602','${A}','Ada',100000); insert into utang(id,user_id,nama_pihak,total,sisa_cache) values('36363636-3636-3636-3636-363636363603','${A}','X',100000,100000); update auth._sesi set uid='${A}'; set role authenticated;`)
r=await db.query(`select terapkan_op_transaksi(gen_random_uuid(),gen_random_uuid(),0,$1::jsonb) h`,[JSON.stringify({jenis:'pengeluaran',jumlah:1,akun_id:'36363636-3636-3636-3636-363636363601',tanggal:'2026-12-09'})])
cek('0036: pengeluaran saldo 0 ditolak', r.rows[0].h.status==='tidak_valid' && r.rows[0].h.alasan==='saldo_tidak_mencukupi')
r=await db.query(`select pindah_saldo(gen_random_uuid(),gen_random_uuid(),'36363636-3636-3636-3636-363636363601','36363636-3636-3636-3636-363636363602',1,'2026-12-09') h`)
cek('0036: pindah saldo kurang ditolak', r.rows[0].h.alasan==='saldo_tidak_mencukupi')
r=await db.query(`select bayar_utang(gen_random_uuid(),gen_random_uuid(),'36363636-3636-3636-3636-363636363603','36363636-3636-3636-3636-363636363601',null,1,1,'2026-12-09',null,null) h`)
cek('0036: bayar cicilan saldo kurang ditolak', r.rows[0].h.alasan==='saldo_tidak_mencukupi')
r=await db.query(`select penanda_migrasi() h`)
cek('0036: penanda guard saldo', r.rows[0].h.versi>=39 && r.rows[0].h.guard_saldo_tidak_minus===true)
// 0037 batch: 2 op transaksi + 1 tipe tak didukung, hasil per op.
await db.exec(`set role authenticated;`)
const batchOps = JSON.stringify([
  {tipe:'transaksi',op_id:'37373737-3737-3737-3737-373737373701',id:'37373737-3737-3737-3737-373737373711',base_version:0,data:{jenis:'pemasukan',jumlah:1000,akun_id:'36363636-3636-3636-3636-363636363602',tanggal:'2026-12-09'}},
  {tipe:'transaksi',op_id:'37373737-3737-3737-3737-373737373702',id:'37373737-3737-3737-3737-373737373712',base_version:0,data:{jenis:'pemasukan',jumlah:2000,akun_id:'36363636-3636-3636-3636-363636363602',tanggal:'2026-12-09'}},
  {tipe:'bayar_utang',op_id:'37373737-3737-3737-3737-373737373703',id:'37373737-3737-3737-3737-373737373713',base_version:0,data:{}},
])
r=await db.query(`select terapkan_ops_batch($1::jsonb) h`,[batchOps])
cek('0037: batch 2 ok + 1 tidak_valid', r.rows[0].h.hasil.length===3 && r.rows[0].h.hasil[0].status==='ok' && r.rows[0].h.hasil[1].status==='ok' && r.rows[0].h.hasil[2].status==='tidak_valid')
r=await db.query(`select terapkan_ops_batch($1::jsonb) h`,[batchOps])
cek('0037: batch ulang idempoten', r.rows[0].h.hasil[0].status==='duplikat' || r.rows[0].h.hasil[0].status==='ok')
await db.exec(`reset role;`)
r=await db.query(`select saldo_cache from akun where id='36363636-3636-3636-3636-363636363602'`)
cek('0037: batch ulang tidak menggandakan saldo', Number(r.rows[0].saldo_cache)===103000)
// 0037: konflik + op racun di tengah batch tidak menggagalkan tetangganya
// (simulasi dua perangkat: edit base_version basi sesudah perangkat lain
// menang), urutan hasil dipertahankan, cache hanya berubah untuk op ok.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
const akunAda='36363636-3636-3636-3636-363636363602'
const batchCampur = JSON.stringify([
  {tipe:'transaksi',op_id:'37373737-3737-3737-3737-373737373704',id:'37373737-3737-3737-3737-373737373714',base_version:0,data:{jenis:'pemasukan',jumlah:500,akun_id:akunAda,tanggal:'2026-12-09'}},
  {tipe:'transaksi',op_id:'37373737-3737-3737-3737-373737373705',id:'37373737-3737-3737-3737-373737373711',base_version:99,data:{jenis:'pemasukan',jumlah:9999,akun_id:akunAda,tanggal:'2026-12-09'}},
  {tipe:'transaksi',op_id:'bukan-uuid',id:'37373737-3737-3737-3737-373737373715',base_version:0,data:{jenis:'pemasukan',jumlah:1,akun_id:akunAda,tanggal:'2026-12-09'}},
  {tipe:'transaksi',op_id:'37373737-3737-3737-3737-373737373706',id:'37373737-3737-3737-3737-373737373716',base_version:0,data:{jenis:'pemasukan',jumlah:700,akun_id:akunAda,tanggal:'2026-12-09'}},
])
r=await db.query(`select terapkan_ops_batch($1::jsonb) h`,[batchCampur])
cek('0037: batch ok+konflik+racun+ok berurutan', r.rows[0].h.hasil.map(x=>x.status).join(',')==='ok,konflik,tidak_valid,ok')
await db.exec(`reset role;`)
r=await db.query(`select (select saldo_cache from akun where id='${akunAda}') saldo,
  (select jumlah from transaksi where id='37373737-3737-3737-3737-373737373711') jumlah`)
cek('0037: konflik/racun batch tidak mengubah jumlah, saldo hanya op ok', Number(r.rows[0].jumlah)===1000 && Number(r.rows[0].saldo)===104200)
// 0037: batas ukuran + bentuk payload ditolak keras, bukan diproses sebagian.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
let batchBesar=false
try{await db.query(`select terapkan_ops_batch($1::jsonb)`,[JSON.stringify(Array.from({length:101},()=>({tipe:'transaksi'})))])}catch(e){batchBesar=String(e.message).includes('maksimal 100')}
cek('0037: batch 101 op ditolak', batchBesar)
let batchBukanArray=false
try{await db.query(`select terapkan_ops_batch('{}'::jsonb)`)}catch(e){batchBukanArray=String(e.message).includes('harus array')}
cek('0037: batch bukan array ditolak', batchBukanArray)
// 0037: user B tidak bisa menyentuh baris/akun A lewat batch.
await db.exec(`reset role; update auth._sesi set uid='${B}'; set role authenticated;`)
const batchB = JSON.stringify([
  {tipe:'transaksi',op_id:'37373737-3737-3737-3737-373737373707',id:'37373737-3737-3737-3737-373737373711',base_version:1,data:{jenis:'pemasukan',jumlah:8888,akun_id:akunAda,tanggal:'2026-12-09'}},
  {tipe:'transaksi',op_id:'37373737-3737-3737-3737-373737373708',id:'37373737-3737-3737-3737-373737373717',base_version:0,data:{jenis:'pemasukan',jumlah:8888,akun_id:akunAda,tanggal:'2026-12-09'}},
])
r=await db.query(`select terapkan_ops_batch($1::jsonb) h`,[batchB])
cek('0037: batch user B atas data A tidak ada yang ok', r.rows[0].h.hasil.every(x=>x.status!=='ok'))
await db.exec(`reset role;`)
r=await db.query(`select (select saldo_cache from akun where id='${akunAda}') saldo,
  (select jumlah from transaksi where id='37373737-3737-3737-3737-373737373711') jumlah,
  (select count(*)::int from transaksi where id='37373737-3737-3737-3737-373737373717') sisipan_b`)
cek('0037: batch B tidak mengubah data A', Number(r.rows[0].saldo)===104200 && Number(r.rows[0].jumlah)===1000 && r.rows[0].sisipan_b===0)
// 0037: anon tidak bisa memanggil batch sama sekali.
await db.exec(`set role anon;`)
let batchAnon=false
try{await db.query(`select terapkan_ops_batch('[]'::jsonb)`)}catch{batchAnon=true}
cek('0037: anon ditolak memanggil batch', batchAnon)
await db.exec(`reset role;`)
// 0038: target hapus khusus sudah tidak ada = duplikat, bukan konflik
// tidak_ditemukan yang berputar selamanya di halaman konflik.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r=await db.query(`select hapus_pembayaran_utang(gen_random_uuid(),'38383838-3838-3838-3838-383838383838') h`)
cek('0038: hapus pembayaran target hilang duplikat', r.rows[0].h.status==='duplikat')
r=await db.query(`select hapus_pindah_saldo(gen_random_uuid(),'38383838-3838-3838-3838-383838383839') h`)
cek('0038: hapus pindah target hilang duplikat', r.rows[0].h.status==='duplikat')
// 0039: penanda versi 39 membuktikan batch 0037 + hapus tuntas 0038;
// fungsi internal penanda lama tidak bisa dipanggil langsung klien.
r=await db.query(`select penanda_migrasi() h`)
cek('0039: penanda versi >=39 batch+hapus tuntas true', r.rows[0].h.versi>=39 && r.rows[0].h.batch_ops_0037===true && r.rows[0].h.hapus_khusus_tuntas_0038===true)
let penandaInternalDitolak=false
try{await db.query(`select penanda_migrasi_0036()`)}catch{penandaInternalDitolak=true}
cek('0039: penanda internal ditolak untuk authenticated', penandaInternalDitolak)
await db.exec(`reset role; set role anon;`)
let penanda0039AnonDitolak=false
try{await db.query(`select penanda_migrasi()`)}catch{penanda0039AnonDitolak=true}
cek('0039: anon ditolak memanggil penanda', penanda0039AnonDitolak)
await db.exec(`reset role;`)
// 0040: frasa konfirmasi hapus baku 'DELETE ALL DATA' kedua bahasa UI;
// frasa lama persis masih diterima masa transisi cache PWA lama, sisanya
// ditolak tanpa pelonggaran server (tanpa trim/lipat huruf), audit +
// isolasi per-user + anon ditolak tetap seperti 0034.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values
  ('40404040-4040-4040-4040-404040404001','${A}','Dompet 0040 A',1000),
  ('40404040-4040-4040-4040-404040404002','${B}','Dompet 0040 B',2000)
  on conflict (id) do nothing;
  update auth._sesi set uid='${A}'; set role authenticated;`)
const audit0040Awal=Number((await db.query(`select count(*)::int c from audit_keamanan where user_id='${A}' and aksi='hapus_semua_data'`)).rows[0].c)
for (const salah of ['delete all data',' DELETE ALL DATA ','DELETE  ALL DATA','DELETE ALL','DELETE MY DATA','']) {
  let ditolak=false
  try{await db.query(`select hapus_semua_data($1)`,[salah])}catch{ditolak=true}
  cek(`0040: frasa ${JSON.stringify(salah)} ditolak server`, ditolak)
}
let konfirmNull0040=false
try{await db.query(`select hapus_semua_data(null)`)}catch{konfirmNull0040=true}
cek('0040: konfirmasi null ditolak', konfirmNull0040)
r=await db.query(`select hapus_semua_data('DELETE ALL DATA') h`)
cek('0040: frasa baru persis menghapus data pemanggil', r.rows[0].h.status==='ok' && r.rows[0].h.total>0)
await db.exec(`reset role;`)
r=await db.query(`select (select count(*)::int from akun where user_id='${A}') a,
  (select count(*)::int from akun where id='40404040-4040-4040-4040-404040404002') b,
  (select count(*)::int from audit_keamanan where user_id='${A}' and aksi='hapus_semua_data') audit`)
cek('0040: data A habis, data B utuh, audit bertambah satu', r.rows[0].a===0 && r.rows[0].b===1 && r.rows[0].audit===audit0040Awal+1)
// Transisi: klien lama ter-cache yang mengirim frasa lama persis tetap bisa.
await db.exec(`insert into akun(id,user_id,nama,saldo_cache) values('40404040-4040-4040-4040-404040404003','${A}','Dompet lama A',3000);
  update auth._sesi set uid='${A}'; set role authenticated;`)
r=await db.query(`select hapus_semua_data('HAPUS SEMUA') h`)
cek('0040: frasa lama persis masih diterima masa transisi', r.rows[0].h.status==='ok' && r.rows[0].h.total>=1)
r=await db.query(`select penanda_migrasi() h`)
cek('0040: penanda konfirmasi_hapus_0040 + bukti 0039 tetap (versi kini 42)', r.rows[0].h.versi===46 && r.rows[0].h.konfirmasi_hapus_0040===true && r.rows[0].h.batch_ops_0037===true && r.rows[0].h.hapus_khusus_tuntas_0038===true)
let penanda0039InternalDitolak=false
try{await db.query(`select penanda_migrasi_0039()`)}catch{penanda0039InternalDitolak=true}
cek('0040: penanda internal 0039 ditolak untuk authenticated', penanda0039InternalDitolak)
await db.exec(`reset role; set role anon;`)
let hapus0040AnonDitolak=false
try{await db.query(`select hapus_semua_data('DELETE ALL DATA')`)}catch{hapus0040AnonDitolak=true}
cek('0040: anon ditolak walau frasa benar', hapus0040AnonDitolak)
let penanda0040AnonDitolak=false
try{await db.query(`select penanda_migrasi()`)}catch{penanda0040AnonDitolak=true}
cek('0040: anon ditolak memanggil penanda', penanda0040AnonDitolak)
await db.exec(`reset role;`)
r=await db.query(`select (select count(*)::int from akun where id='40404040-4040-4040-4040-404040404002') b,
  (select count(*)::int from audit_keamanan where user_id='${A}' and aksi='hapus_semua_data') audit`)
cek('0040: data B tetap utuh, audit dua hapus tercatat', r.rows[0].b===1 && r.rows[0].audit===audit0040Awal+2)

// 0041: tanggal piutang diberikan tersimpan lewat op umum + impor,
// koreksi update mengubahnya, payload rusak tidak_valid, penanda 41.
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
const utang0041='41414141-4141-4141-4141-414141414101'
r=await db.query(`select terapkan_op(gen_random_uuid(),'utang','insert','${utang0041}'::uuid,0,$1::jsonb) h`,
  [JSON.stringify({nama_pihak:'Teman 0041',arah:'piutang',tipe:'Utang',total:50000,tgl_diberikan:'2026-12-05',status:'Belum Lunas'})])
cek('0041: insert piutang bertanggal diberikan ok', r.rows[0].h.status==='ok')
await db.exec(`reset role;`)
r=await db.query(`select tgl_diberikan::text t from utang where id='${utang0041}'`)
cek('0041: tgl_diberikan tersimpan persis', r.rows[0].t==='2026-12-05')
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r=await db.query(`select terapkan_op(gen_random_uuid(),'utang','update','${utang0041}'::uuid,1,$1::jsonb) h`,
  [JSON.stringify({nama_pihak:'Teman 0041',arah:'piutang',tipe:'Utang',total:50000,tgl_diberikan:'2026-12-01',status:'Belum Lunas'})])
cek('0041: koreksi tanggal diberikan ok', r.rows[0].h.status==='ok')
r=await db.query(`select terapkan_op(gen_random_uuid(),'utang','update','${utang0041}'::uuid,2,$1::jsonb) h`,
  [JSON.stringify({nama_pihak:'Teman 0041',arah:'piutang',tipe:'Utang',total:50000,tgl_diberikan:'bukan-tanggal',status:'Belum Lunas'})])
cek('0041: tanggal rusak tidak_valid tersimpan', r.rows[0].h.status==='tidak_valid')
const utangImpor0041='41414141-4141-4141-4141-414141414102'
r=await db.query(`select impor_baris('utang',$1::jsonb) h`,
  [JSON.stringify([{id:utangImpor0041,nama_pihak:'Impor 0041',arah:'piutang',tipe:'Utang',total:70000,sisa_cache:70000,tgl_diberikan:'2026-11-20',status:'Belum Lunas'}])])
await db.exec(`reset role;`)
r=await db.query(`select tgl_diberikan::text t from utang where id='${utangImpor0041}'`)
cek('0041: impor backup membawa tgl_diberikan', r.rows[0]?.t==='2026-11-20')
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)
r=await db.query(`select penanda_migrasi() h`)
cek('0041: penanda tgl_diberikan_0041 + bukti 0040 tetap (versi kini 42)', r.rows[0].h.versi===46 && r.rows[0].h.tgl_diberikan_0041===true && r.rows[0].h.konfirmasi_hapus_0040===true)
// 0042: enam field bukti yang hilang di produksi pulih + penanda_bukti_0042.
cek('0042: penanda versi 42 + enam bukti pulih', r.rows[0].h.penanda_bukti_0042===true && r.rows[0].h.guard_baris_aktif===true && r.rows[0].h.guard_total_utang===true && r.rows[0].h.guard_op_racun_umum===true && r.rows[0].h.guard_op_tidak_diizinkan===true && r.rows[0].h.impor_ulang_rekening===true && r.rows[0].h.impor_ulang_pindah===true)
let penanda0041InternalDitolak=false
try{await db.query(`select penanda_migrasi_0041()`)}catch{penanda0041InternalDitolak=true}
cek('0042: penanda internal 0041 ditolak untuk authenticated', penanda0041InternalDitolak)
let penanda0040InternalDitolak=false
try{await db.query(`select penanda_migrasi_0040()`)}catch{penanda0040InternalDitolak=true}
cek('0041: penanda internal 0040 ditolak untuk authenticated', penanda0040InternalDitolak)
await db.exec(`reset role;`)
// 0043 investasi: beli pindah kantong, jual untung/rugi, tukar atomik.
await db.exec(`reset role; insert into akun(id,user_id,nama,saldo_cache,saldo_awal) values('43434343-4343-4343-4343-434343434301','${A}','Krom Inv',1000000,1000000) on conflict (id) do update set saldo_cache=1000000;
  update auth._sesi set uid='${A}'; set role authenticated;`)
const akunInv='43434343-4343-4343-4343-434343434301'
const asetEmas='43434343-4343-4343-4343-434343434302'
const opBeli='43434343-4343-4343-4343-434343434303'
r=await db.query(`select investasi_beli('${opBeli}','${asetEmas}','43434343-4343-4343-4343-434343434304','43434343-4343-4343-4343-434343434305','43434343-4343-4343-4343-434343434306','Emas','emas','gram',0.5,1000000,5000,'${akunInv}',null,null,'2026-12-12'::date,'10:00'::time,0) h`)
cek('0043: beli ok nilai 500000', r.rows[0].h.status==='ok' && Number(r.rows[0].h.nilai)===500000)
r=await db.query(`select investasi_beli('${opBeli}','${asetEmas}','43434343-4343-4343-4343-434343434304','43434343-4343-4343-4343-434343434305','43434343-4343-4343-4343-434343434306','Emas','emas','gram',0.5,1000000,5000,'${akunInv}',null,null,'2026-12-12'::date,'10:00'::time,0) h`)
cek('0043: beli idempoten op sama', r.rows[0].h.status==='ok')
await db.exec(`reset role;`)
r=await db.query(`select saldo_cache from akun where id='${akunInv}'`)
cek('0043: saldo turun tepat sekali nilai+fee', Number(r.rows[0].saldo_cache)===1000000-505000)
r=await db.query(`select count(*)::int c from transaksi where investasi_tipe='beli'`)
cek('0043: baris pokok+fee tampil di transaksi', r.rows[0].c===2)
await db.exec(`set role authenticated;`)
r=await db.query(`select investasi_beli(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Mahal','saham','lembar',10,1000000,0,'${akunInv}',null,null,'2026-12-12'::date,'10:00'::time,0) h`)
cek('0043: beli saldo kurang ditolak', r.rows[0].h.status==='tidak_valid' && r.rows[0].h.alasan==='saldo_tidak_mencukupi')
// Jual sebagian 0,2 gram @1.200.000: nilai 240000 modal 200000 untung 40000 fee 2000
r=await db.query(`select investasi_jual(gen_random_uuid(),'${asetEmas}',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),0.2,1200000,2000,'${akunInv}',null,null,null,'2026-12-12'::date,'11:00'::time,1) h`)
cek('0043: jual sebagian untung proporsional', r.rows[0].h.status==='ok' && Number(r.rows[0].h.modal_terlepas)===200000 && Number(r.rows[0].h.untung_rugi)===40000)
r=await db.query(`select investasi_jual(gen_random_uuid(),'${asetEmas}',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),99,1200000,0,'${akunInv}',null,null,null,'2026-12-12'::date,'11:00'::time,2) h`)
cek('0043: jual melebihi milik ditolak', r.rows[0].h.status==='tidak_valid' && r.rows[0].h.alasan==='jual_melebihi_milik')
// Tukar sisa 0,3 emas @1.100.000 (nilai 330000 modal 300000 untung 30000)
// ke reksadana baru 300 unit @1000 (nilai 300000), fee 1000:
// tunai delta = 330000-300000-1000 = +29000.
const asetReksa='43434343-4343-4343-4343-434343434307'
const opTukar='43434343-4343-4343-4343-434343434308'
const saldoSebelumTukar=1000000-505000+238000
r=await db.query(`select investasi_tukar('${opTukar}','${asetEmas}','${asetReksa}',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Reksadana','reksadana','unit',0.3,1100000,300,1000,1000,'${akunInv}',null,null,null,null,'2026-12-12'::date,'12:00'::time,2,0) h`)
cek('0043: tukar atomik untung terealisasi + selisih tunai', r.rows[0].h.status==='ok' && Number(r.rows[0].h.untung_rugi)===30000 && Number(r.rows[0].h.tunai_delta)===29000)
r=await db.query(`select investasi_tukar('${opTukar}','${asetEmas}','${asetReksa}',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Reksadana','reksadana','unit',0.3,1100000,300,1000,1000,'${akunInv}',null,null,null,null,'2026-12-12'::date,'12:00'::time,2,0) h`)
cek('0043: tukar idempoten op sama', r.rows[0].h.status==='ok')
await db.exec(`reset role;`)
r=await db.query(`select (select saldo_cache from akun where id='${akunInv}') saldo,
  (select jumlah from investasi_aset where id='${asetEmas}') emas,
  (select modal_total from investasi_aset where id='${asetReksa}') modal_reksa,
  (select count(*)::int from transaksi where investasi_tipe='tukar') baris_tukar`)
cek('0043: tukar saldo/aset/baris konsisten', Number(r.rows[0].saldo)===saldoSebelumTukar+29000 && Number(r.rows[0].emas)===0 && Number(r.rows[0].modal_reksa)===300000 && r.rows[0].baris_tukar===4)
// Tukar gagal (melebihi milik) tidak mengubah apa pun.
await db.exec(`set role authenticated;`)
r=await db.query(`select investasi_tukar(gen_random_uuid(),'${asetReksa}',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Saham','saham','lembar',999,1000,10,1000,0,'${akunInv}',null,null,null,null,'2026-12-12'::date,'12:30'::time,1,0) h`)
cek('0043: tukar gagal ditolak', r.rows[0].h.status==='tidak_valid')
await db.exec(`reset role;`)
r=await db.query(`select jumlah, modal_total from investasi_aset where id='${asetReksa}'`)
cek('0043: tukar gagal aset utuh', Number(r.rows[0].jumlah)===300 && Number(r.rows[0].modal_total)===300000)
// Harga manual + konflik versi.
await db.exec(`set role authenticated;`)
r=await db.query(`select investasi_harga(gen_random_uuid(),'${asetReksa}',1100,1) h`)
cek('0043: perbarui harga manual ok', r.rows[0].h.status==='ok')
r=await db.query(`select investasi_harga(gen_random_uuid(),'${asetReksa}',1200,1) h`)
cek('0043: harga versi basi konflik', r.rows[0].h.status==='konflik')
r=await db.query(`select penanda_migrasi() h`)
cek('0044: penanda versi 44 + investasi_0043/0044', r.rows[0].h.versi===46 && r.rows[0].h.investasi_0044===true && r.rows[0].h.investasi_0043===true && r.rows[0].h.penanda_bukti_0042===true)
r=await db.query(`select tarik_perubahan('investasi_aset') h`)
cek('0043: tarik investasi_aset', Array.isArray(r.rows[0].h.baris) && r.rows[0].h.baris.length>=2)
// RLS + tutup insert langsung + anon.
await db.exec(`reset role; update auth._sesi set uid='${B}'; set role authenticated;`)
r=await db.query(`select count(*)::int c from investasi_aset`)
cek('0043: RLS B tidak melihat aset A', r.rows[0].c===0)
let invInsertDitolak=false
try{await db.query(`insert into investasi_aset(id,user_id,nama,jenis,satuan) values(gen_random_uuid(),'${B}','X','emas','gram')`)}catch{invInsertDitolak=true}
cek('0043: insert langsung investasi ditolak', invInsertDitolak)
await db.exec(`reset role; set role anon;`)
let invAnonDitolak=false
try{await db.query(`select investasi_harga(gen_random_uuid(),'${asetReksa}',1,1)`)}catch{invAnonDitolak=true}
cek('0043: anon ditolak RPC investasi', invAnonDitolak)
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)

// 0044 koreksi investasi: replay edit/hapus + aset koreksi.
await db.exec(`reset role; insert into akun(id,user_id,nama,saldo_cache,saldo_awal) values
  ('44444444-4444-4444-4444-444444444401','${A}','Krom Koreksi',100000,100000),
  ('44444444-4444-4444-4444-444444444410','${A}','Krom Koreksi 2',50000,50000)
  on conflict (id) do update set saldo_cache=excluded.saldo_cache;
  update auth._sesi set uid='${A}'; set role authenticated;`)
const akunK='44444444-4444-4444-4444-444444444401', akunK2='44444444-4444-4444-4444-444444444410'
const asetK='44444444-4444-4444-4444-444444444402'
const beliK='44444444-4444-4444-4444-444444444403', jualK='44444444-4444-4444-4444-444444444406'
const koreksi=(op,aksi,inv,jumlah,harga,fee,akunId,tanggal,base,txBaru={},jmlTujuan=null,hargaTujuan=null,baseTujuan=null)=>
  db.query(`select investasi_koreksi($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,null,null,null,null,null,null,$11::jsonb,$12,$13) h`,
    [op,aksi,inv,jumlah,harga,fee,akunId,tanggal,jmlTujuan,hargaTujuan,JSON.stringify(txBaru),base,baseTujuan])
const uuidK=(n)=>`44444444-4444-4444-4444-4444444444${String(n).padStart(2,'0')}`
r=await db.query(`select investasi_beli(gen_random_uuid(),'${asetK}','${beliK}','${uuidK(4)}','${uuidK(5)}','Emas Koreksi','emas','gram',10,1000,0,'${akunK}',null,null,'2026-12-01'::date,'10:00'::time,0) h`)
cek('0044: beli awal ok', r.rows[0].h.status==='ok')
r=await db.query(`select investasi_jual(gen_random_uuid(),'${asetK}','${jualK}','${uuidK(7)}','${uuidK(9)}','${uuidK(8)}',5,1500,0,'${akunK}',null,null,null,'2026-12-02'::date,'10:00'::time,1) h`)
cek('0044: jual awal untung 2500', r.rows[0].h.status==='ok' && Number(r.rows[0].h.untung_rugi)===2500)
// Edit harga beli 1000->2000: replay modal sisa 10000, untung jual -2500.
const opKoreksi44=uuidK(50)
r=await koreksi(opKoreksi44,'edit',beliK,10,2000,0,akunK,'2026-12-01',2)
cek('0044: edit beli replay ok versi 3', r.rows[0].h.status==='ok' && r.rows[0].h.version===3)
r=await koreksi(opKoreksi44,'edit',beliK,10,2000,0,akunK,'2026-12-01',2)
cek('0044: koreksi idempoten op sama', r.rows[0].h.status==='ok')
await db.exec(`reset role;`)
r=await db.query(`select (select saldo_cache from akun where id='${akunK}') saldo,
  (select modal_total from investasi_aset where id='${asetK}') modal,
  (select harga_sekarang from investasi_aset where id='${asetK}') harga,
  (select untung_rugi from investasi_transaksi where id='${jualK}') untung,
  (select jenis||':'||jumlah||':'||catatan from transaksi where id='${uuidK(8)}') hasil,
  (select jumlah from transaksi where id='${uuidK(7)}') pokok_jual`)
cek('0044: replay saldo/modal/harga tetap/flip hasil', Number(r.rows[0].saldo)===87500
  && Number(r.rows[0].modal)===10000 && Number(r.rows[0].harga)===1500
  && Number(r.rows[0].untung)===-2500 && r.rows[0].hasil==='pengeluaran:2500:Rugi jual Emas Koreksi'
  && Number(r.rows[0].pokok_jual)===10000)
await db.exec(`set role authenticated;`)
r=await koreksi(uuidK(51),'edit',beliK,10,2000,0,akunK,'2026-12-01',2)
cek('0044: versi basi konflik', r.rows[0].h.status==='konflik')
r=await koreksi(uuidK(52),'hapus',beliK,null,null,null,null,null,3)
cek('0044: hapus beli sebelum jual ditolak merusak riwayat',
  r.rows[0].h.status==='tidak_valid' && r.rows[0].h.alasan==='koreksi_merusak_riwayat')
r=await koreksi(uuidK(53),'edit',beliK,10,100000,0,akunK,'2026-12-01',3)
cek('0044: edit membuat saldo minus ditolak',
  r.rows[0].h.status==='tidak_valid' && r.rows[0].h.alasan==='saldo_tidak_mencukupi')
// Fee 0->500 baris fee muncul id klien, lalu 500->0 hilang soft-delete.
r=await koreksi(uuidK(54),'edit',beliK,10,2000,500,akunK,'2026-12-01',3,{[`${beliK}:fee`]:uuidK(5)})
cek('0044: fee muncul ok', r.rows[0].h.status==='ok' && r.rows[0].h.version===4)
r=await koreksi(uuidK(55),'edit',beliK,10,2000,0,akunK,'2026-12-01',4)
cek('0044: fee hilang ok', r.rows[0].h.status==='ok' && r.rows[0].h.version===5)
await db.exec(`reset role;`)
r=await db.query(`select (select saldo_cache from akun where id='${akunK}') saldo,
  (select deleted_at is not null from transaksi where id='${uuidK(5)}') fee_terhapus,
  (select transaksi_fee_id from investasi_transaksi where id='${beliK}') pointer_fee`)
cek('0044: fee soft-delete + pointer kosong + saldo kembali',
  Number(r.rows[0].saldo)===87500 && r.rows[0].fee_terhapus===true && r.rows[0].pointer_fee===null)
await db.exec(`set role authenticated;`)
// Ganti rekening beli: delta pindah akunK -> akunK2 lalu kembali.
r=await koreksi(uuidK(56),'edit',beliK,10,2000,0,akunK2,'2026-12-01',5)
cek('0044: ganti rekening ok', r.rows[0].h.status==='ok')
await db.exec(`reset role;`)
r=await db.query(`select (select saldo_cache from akun where id='${akunK}') s1,
  (select saldo_cache from akun where id='${akunK2}') s2,
  (select akun_id from transaksi where id='${uuidK(4)}') akun_pokok`)
cek('0044: saldo pindah rekening', Number(r.rows[0].s1)===107500
  && Number(r.rows[0].s2)===30000 && r.rows[0].akun_pokok===akunK2)
await db.exec(`set role authenticated;`)
r=await koreksi(uuidK(57),'edit',beliK,10,2000,0,akunK,'2026-12-01',6)
cek('0044: rekening kembali ok versi 7', r.rows[0].h.status==='ok' && r.rows[0].h.version===7)
// Rename aset memperbarui catatan tunai; hapus aset berriwayat ditolak.
r=await db.query(`select investasi_aset_koreksi(gen_random_uuid(),'edit','${asetK}','Emas Antam','emas','gram',7) h`)
cek('0044: rename aset ok', r.rows[0].h.status==='ok' && r.rows[0].h.version===8)
await db.exec(`reset role;`)
r=await db.query(`select catatan from transaksi where id='${uuidK(4)}'`)
cek('0044: catatan tunai ikut nama baru', r.rows[0].catatan==='Emas Antam · 10 gram')
await db.exec(`set role authenticated;`)
r=await db.query(`select investasi_aset_koreksi(gen_random_uuid(),'hapus','${asetK}',null,null,null,8) h`)
cek('0044: hapus aset berriwayat ditolak',
  r.rows[0].h.status==='tidak_valid' && r.rows[0].h.alasan==='aset_masih_punya_transaksi')
// Hapus jual: kepemilikan kembali; hapus ulang duplikat; edit terhapus konflik.
r=await koreksi(uuidK(58),'hapus',jualK,null,null,null,null,null,8)
cek('0044: hapus jual ok versi 9', r.rows[0].h.status==='ok' && r.rows[0].h.version===9)
r=await koreksi(uuidK(59),'hapus',jualK,null,null,null,null,null,9)
cek('0044: hapus ulang duplikat tanpa delta', r.rows[0].h.status==='duplikat')
r=await koreksi(uuidK(60),'edit',jualK,5,1500,0,akunK,'2026-12-02',9)
cek('0044: edit terhapus konflik',
  r.rows[0].h.status==='konflik' && r.rows[0].h.alasan==='investasi_sudah_terhapus')
await db.exec(`reset role;`)
r=await db.query(`select (select saldo_cache from akun where id='${akunK}') saldo,
  (select jumlah from investasi_aset where id='${asetK}') jumlah,
  (select modal_total from investasi_aset where id='${asetK}') modal`)
cek('0044: hapus jual saldo/kepemilikan konsisten', Number(r.rows[0].saldo)===80000
  && Number(r.rows[0].jumlah)===10 && Number(r.rows[0].modal)===20000)
await db.exec(`set role authenticated;`)
// Tukar dua kaki: edit harga tujuan mengubah modal tujuan + jual sesudahnya.
const asetC=uuidK(20), asetD=uuidK(27), beliC=uuidK(21), tukarK=uuidK(23), jualD=uuidK(28)
r=await db.query(`select investasi_beli(gen_random_uuid(),'${asetC}','${beliC}','${uuidK(22)}',gen_random_uuid(),'Saham C','saham','lembar',10,1000,0,'${akunK}',null,null,'2026-12-01'::date,'09:00'::time,0) h`)
cek('0044: tukar beli asal ok', r.rows[0].h.status==='ok')
r=await db.query(`select investasi_tukar(gen_random_uuid(),'${asetC}','${asetD}','${tukarK}','${uuidK(24)}','${uuidK(25)}',gen_random_uuid(),'${uuidK(26)}','Reksa D','reksadana','unit',5,1500,15,500,0,'${akunK}',null,null,null,null,'2026-12-02'::date,'09:00'::time,1,0) h`)
cek('0044: tukar ok', r.rows[0].h.status==='ok')
r=await db.query(`select investasi_jual(gen_random_uuid(),'${asetD}','${jualD}','${uuidK(29)}',gen_random_uuid(),'${uuidK(30)}',15,600,0,'${akunK}',null,null,null,'2026-12-03'::date,'09:00'::time,1) h`)
cek('0044: jual tujuan ok untung 1500', r.rows[0].h.status==='ok' && Number(r.rows[0].h.untung_rugi)===1500)
r=await koreksi(uuidK(61),'edit',tukarK,5,1500,0,akunK,'2026-12-02',2,{},15,400,2)
cek('0044: edit kaki tujuan tukar ok dua versi',
  r.rows[0].h.status==='ok' && r.rows[0].h.version===3 && r.rows[0].h.version_tujuan===3)
await db.exec(`reset role;`)
r=await db.query(`select (select untung_rugi from investasi_transaksi where id='${jualD}') untung_d,
  (select jumlah from transaksi where id='${uuidK(25)}') pokok_tujuan,
  (select saldo_cache from akun where id='${akunK}') saldo`)
cek('0044: kaki tujuan replay modal/saldo', Number(r.rows[0].untung_d)===3000
  && Number(r.rows[0].pokok_tujuan)===6000 && Number(r.rows[0].saldo)===80500)
await db.exec(`set role authenticated;`)
// Aset kosong: hapus ok, hapus ulang duplikat.
const asetKosong=uuidK(11)
r=await db.query(`select impor_baris('investasi_aset',$1::jsonb) h`,
  [JSON.stringify([{id:asetKosong,nama:'Kosong',jenis:'lainnya',satuan:'unit',jumlah:0,modal_total:0,harga_sekarang:0}])])
cek('0044: impor aset kosong ok', r.rows[0].h.status==='ok')
r=await db.query(`select investasi_aset_koreksi(gen_random_uuid(),'hapus','${asetKosong}',null,null,null,1) h`)
cek('0044: hapus aset kosong ok', r.rows[0].h.status==='ok')
r=await db.query(`select investasi_aset_koreksi(gen_random_uuid(),'hapus','${asetKosong}',null,null,null,2) h`)
cek('0044: hapus aset ulang duplikat', r.rows[0].h.status==='duplikat')
// Penanda 44 + internal 0043 tertutup + RLS/anon.
r=await db.query(`select penanda_migrasi() h`)
cek('0044: penanda versi 44 investasi_0044', r.rows[0].h.versi===46
  && r.rows[0].h.investasi_0044===true && r.rows[0].h.investasi_0043===true)
let penanda0043InternalDitolak=false
try{await db.query(`select penanda_migrasi_0043()`)}catch{penanda0043InternalDitolak=true}
cek('0044: penanda internal 0043 ditolak authenticated', penanda0043InternalDitolak)
await db.exec(`reset role; update auth._sesi set uid='${B}'; set role authenticated;`)
r=await koreksi(uuidK(62),'hapus',beliK,null,null,null,null,null,9)
cek('0044: RLS B koreksi aset A tidak ditemukan', r.rows[0].h.status==='tidak_ditemukan')
await db.exec(`reset role; set role anon;`)
let koreksiAnonDitolak=false
try{await koreksi(uuidK(63),'hapus',beliK,null,null,null,null,null,9)}catch{koreksiAnonDitolak=true}
cek('0044: anon ditolak RPC koreksi', koreksiAnonDitolak)
await db.exec(`reset role; update auth._sesi set uid='${A}'; set role authenticated;`)
// Soft-delete ikut pull, lalu purge sesudah retensi.
r=await db.query(`select tarik_perubahan('investasi_transaksi') h`)
cek('0044: pull memuat soft-delete koreksi',
  r.rows[0].h.baris.some((b)=>b.id===jualK && b.deleted_at))
await db.exec(`reset role;
  update investasi_transaksi set deleted_at=now()-interval '100 days' where id='${jualK}';
  update transaksi set deleted_at=now()-interval '100 days'
    where investasi_transaksi_id='${jualK}';
  update auth._sesi set uid='${A}'; set role authenticated;`)
r=await db.query(`select purge_soft_delete(90) h`)
await db.exec(`reset role;`)
r=await db.query(`select count(*)::int c from investasi_transaksi where id='${jualK}'`)
cek('0044: purge menghapus soft-delete koreksi', r.rows[0].c===0)
await db.exec(`update auth._sesi set uid='${A}'; set role authenticated;`)

// Impor investasi dua tahap.
const asetImpor='43434343-4343-4343-4343-434343434309'
r=await db.query(`select impor_baris('investasi_aset',$1::jsonb) h`,[JSON.stringify([{id:asetImpor,nama:'Impor Emas',jenis:'emas',satuan:'gram',jumlah:1,modal_total:900000,harga_sekarang:1000000}])])
cek('0043: impor aset investasi ok', r.rows[0].h.status==='ok')
// Hapus semua data ikut menghapus investasi A.
r=await db.query(`select hapus_semua_data('DELETE ALL DATA') h`)
await db.exec(`reset role;`)
r=await db.query(`select (select count(*)::int from investasi_aset where user_id='${A}') aset,
  (select count(*)::int from investasi_transaksi where user_id='${A}') tx`)
cek('0043: hapus semua data menghapus investasi', r.rows[0].aset===0 && r.rows[0].tx===0)

console.log(`\n${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
