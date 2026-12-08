// Server uji lokal: menyajikan dist/ MyDuit, tapi link Google Fonts diganti
// fonts.css lokal (font yang sama persis dengan yang dimuat perangkat asli
// dari CDN — headless shell di VM ini tidak bisa mencapai internet).
// HANYA untuk screenshot; TIDAK mengubah repo/dist.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

const DIST = '/home/hatch/workspace/MyDuit/dist'
const FONTS = '/home/hatch/workspace/MyDuit/mobile/twa/store-assets/work/fonts'
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname.startsWith('/__fonts/')) {
      const f = await readFile(join(FONTS, url.pathname.slice(9)))
      res.writeHead(200, { 'content-type': MIME[extname(url.pathname)] || 'application/octet-stream' })
      return res.end(f)
    }
    let path = url.pathname === '/' ? '/index.html' : url.pathname
    let buf = await readFile(join(DIST, path))
    if (path.endsWith('.html')) {
      let html = buf.toString('utf8')
      // Ganti kedua <link> Google Fonts dengan fonts.css lokal
      html = html.replace(/<link[^>]*fonts\.googleapis\.com[^>]*>/g, '<link rel="stylesheet" href="/__fonts/fonts.css">')
      buf = Buffer.from(html)
    }
    res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' })
    res.end(buf)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})
server.listen(8932, '127.0.0.1', () => console.log('serve 8932 jalan'))
