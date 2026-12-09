// Kontrak CI F-11: firestore.rules wajib diuji emulator di GitHub Actions,
// bukan hanya script lokal test:rules yang butuh Java khusus VM.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ci = readFileSync(new URL('../../.github/workflows/ci-check.yml', import.meta.url), 'utf8')

assert.match(ci, /firestore-rules:/, 'job firestore-rules harus ada')
assert.match(ci, /actions\/setup-java@[0-9a-f]{40}/, 'emulator butuh Java di CI')
assert.match(ci, /java-version:\s*['"]?21/, 'Firestore emulator butuh Java 21')
assert.match(
  ci,
  /emulators:exec --only firestore,auth --project myduit001 "node src\/lib\/firestoreRules\.test\.mjs"/,
  'job harus menjalankan uji rules lewat emulator',
)
assert.match(ci, /feat\/cutover-supabase/, 'push branch cutover harus memicu CI')

console.log('ciRules: ok')
