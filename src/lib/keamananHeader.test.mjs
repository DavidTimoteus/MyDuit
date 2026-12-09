import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const fb = readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8')
const csp = fb.match(/default-src[^"]+/)[0]
const dir = (n) => csp.split(';').find((d) => d.trim().startsWith(n)) || ''
assert.ok(!dir('script-src').includes('jsdelivr'), 'script-src tanpa CDN umum')
assert.ok(!dir('worker-src').includes('jsdelivr'), 'worker-src tanpa CDN umum')
assert.ok(dir('connect-src').includes('cdn.jsdelivr.net'), 'kurs tetap bisa connect')
assert.ok(csp.includes("object-src 'none'") && csp.includes("frame-ancestors 'none'"))
assert.ok(existsSync(new URL('../../.github/dependabot.yml', import.meta.url)), 'Dependabot ada')
assert.ok(existsSync(new URL('../../.github/workflows/codeql.yml', import.meta.url)), 'CodeQL ada')
console.log('keamananHeader: lulus')
