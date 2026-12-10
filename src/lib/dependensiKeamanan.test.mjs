import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const baca = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'))
const pkg = baca('../../package.json')
const lock = baca('../../package-lock.json')
const desktop = baca('../../desktop/package-lock.json')

const banding = (a, b) => {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i]
  return 0
}
const versi = (l, nama) => Object.entries(l.packages)
  .filter(([path]) => path.endsWith(`node_modules/${nama}`))
  .map(([, p]) => p.version)
const minimal = (l, nama, min) => {
  for (const v of versi(l, nama)) {
    assert.ok(banding(v, min) >= 0, `${nama}@${v} < patched ${min}`)
  }
}

assert.equal(pkg.dependencies.impeccable, undefined, 'impeccable tak terpakai wajib dihapus')
// Produksi (transitive firebase) — patched minimum dari GHSA.
minimal(lock, 'websocket-driver', '0.8.3')
minimal(lock, '@grpc/grpc-js', '1.13.6')
minimal(lock, 'protobufjs', '7.6.6')
// xlsx vendor 0.20.3 > range rentan GHSA (<0.20.2); OSV false positive.
assert.match(pkg.dependencies.xlsx, /xlsx-0\.20\.3\.tgz/)
// Dev root.
for (const [nama, min] of [
  ['tar', '8.0.2'], ['glob', '14.0.6'], ['minimatch', '11.0.8'],
  ['cross-spawn', '7.1.1'], ['qs', '6.16.1'], ['uuid', '11.1.1'],
  ['terser', '5.51.3'], ['ws', '8.23.0'], ['@opentelemetry/core', '2.8.0'],
]) minimal(lock, nama, min)
// Desktop (dev, tapi Electron ikut terdistribusi di EXE).
for (const [nama, min] of [
  ['electron', '42.11.16'], ['app-builder-lib', '26.15.0'],
  ['builder-util-runtime', '9.7.0'], ['tar', '8.0.2'], ['glob', '14.0.6'],
  ['minimatch', '11.0.8'], ['cross-spawn', '7.1.1'],
]) minimal(desktop, nama, min)
assert.equal(versi(desktop, 'extract-zip').length, 0, 'extract-zip tanpa patch wajib hilang')
console.log('dependensiKeamanan: lulus')
