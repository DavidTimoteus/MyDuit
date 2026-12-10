import assert from 'node:assert/strict'
import { bacaUrutanRekening, geserUrutan, pindahUrutan, simpanUrutanRekening, urutkanAkun } from './urutanRekening.js'

const akun = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
assert.deepEqual(urutkanAkun(akun, ['c', 'a']).map((x) => x.id), ['c', 'a', 'b'], 'baru di belakang')
assert.deepEqual(urutkanAkun(akun, []).map((x) => x.id), ['a', 'b', 'c'])
assert.deepEqual(urutkanAkun(akun, ['x', 'b']).map((x) => x.id), ['b', 'a', 'c'], 'id terhapus diabaikan')
assert.deepEqual(pindahUrutan(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a'])
assert.deepEqual(pindahUrutan(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b'])
assert.deepEqual(pindahUrutan(['a'], 'a', 'x'), ['a'])
assert.deepEqual(geserUrutan(['a', 'b'], 'a', 1), ['b', 'a'])
assert.deepEqual(geserUrutan(['a', 'b'], 'a', -1), ['a', 'b'])

const store = new Map()
const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
simpanUrutanRekening('u1', ['b', 'a', 'b', ''], storage)
assert.deepEqual(bacaUrutanRekening('u1', storage), ['b', 'a'])
assert.deepEqual(bacaUrutanRekening('u2', storage), [], 'per-UID terpisah')
store.set('myduit:urutan-rekening:u1', '{rusak')
assert.deepEqual(bacaUrutanRekening('u1', storage), [])
console.log('urutanRekening: semua lulus')
