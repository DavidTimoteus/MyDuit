#!/usr/bin/env python3
"""Bangun feature-graphic.html (1024x500) dari ikon asli + screenshot Transaksi
asli + font Manrope lokal — semua di-inline base64 supaya render deterministik.
Jalankan dari work/:  python3 make-feature-graphic.py
Lalu screenshot: chrome-headless-shell --headless --no-sandbox --disable-gpu
  --hide-scrollbars --window-size=1024,500
  --screenshot=../feature-graphic.png "file://$PWD/feature-graphic.html"
"""
import base64
import pathlib

WORK = pathlib.Path(__file__).parent
ROOT = WORK.parent.parent.parent  # ~/workspace/MyDuit


def b64(p):
    return base64.b64encode(pathlib.Path(p).read_bytes()).decode()


icon = b64(ROOT / 'public/icons/icon-512.png')
shot = b64(WORK.parent / 'screenshot-transaksi.png')
font = b64(WORK / 'Manrope.ttf')
html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: 'Manrope'; src: url(data:font/ttf;base64,{font}) format('truetype'); font-weight: 200 800; }}
* {{ margin: 0; padding: 0; box-sizing: border-box; }}
body {{ width: 1024px; height: 500px; overflow: hidden; font-family: 'Manrope', sans-serif;
  background: radial-gradient(700px 420px at 82% 20%, #2B8C63 0%, #1B4332 55%, #143626 100%); color: #fff; }}
.wrap {{ display: flex; width: 1024px; height: 500px; }}
.left {{ width: 640px; padding: 64px 0 56px 60px; display: flex; flex-direction: column; justify-content: center; }}
.brand {{ display: flex; align-items: center; gap: 20px; }}
.brand img {{ width: 92px; height: 92px; border-radius: 22px; box-shadow: 0 10px 28px rgba(0,0,0,.35); }}
h1 {{ font-size: 66px; font-weight: 800; letter-spacing: -1px; line-height: 1; }}
.tag {{ margin-top: 22px; font-size: 21px; font-weight: 500; line-height: 1.45; color: #D8EFE3; max-width: 520px; }}
.chips {{ display: flex; gap: 10px; margin-top: 28px; }}
.chip {{ font-size: 15px; font-weight: 700; padding: 9px 16px; border-radius: 999px;
  background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.28); color: #EAF7F0; }}
.right {{ flex: 1; display: flex; align-items: center; justify-content: center; }}
.phone {{ width: 216px; height: 404px; border-radius: 30px; overflow: hidden;
  border: 5px solid rgba(255,255,255,.85); box-shadow: 0 18px 44px rgba(0,0,0,.45); background: #f8faf9; }}
.phone img {{ width: 100%; height: 100%; object-fit: cover; object-position: top center; display: block; }}
</style></head><body><div class="wrap">
<div class="left">
  <div class="brand"><img src="data:image/png;base64,{icon}" alt="MyDuit"><h1>MyDuit</h1></div>
  <p class="tag">Catatan keuangan pribadi yang rapi &mdash; transaksi, anggaran, utang, dan laporan PDF. Semua offline.</p>
  <div class="chips"><span class="chip">Offline-first</span><span class="chip">Multi-akun</span><span class="chip">Laporan PDF</span></div>
</div>
<div class="right"><div class="phone"><img src="data:image/png;base64,{shot}" alt="Tampilan aplikasi MyDuit"></div></div>
</div></body></html>"""
(WORK / 'feature-graphic.html').write_text(html)
print('feature-graphic.html bytes:', len(html))
