// Runner uji render panel investasi (JSX + import.meta.env -> esbuild).
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const keluar = path.resolve('node_modules/.myduit-test')
const hasil = path.join(keluar, 'investasi.render.test.bundle.mjs')
await build({
  entryPoints: [path.resolve('src/features/investasi/investasiRender.test.jsx')],
  bundle: true,
  external: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/server', 'firebase', 'firebase/*'],
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  define: { 'import.meta.env': '{}' },
  loader: { '.css': 'empty' },
  outfile: hasil,
  logLevel: 'warning',
})
await import(pathToFileURL(hasil).href)
