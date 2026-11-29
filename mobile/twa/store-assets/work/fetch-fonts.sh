#!/bin/bash
# Unduh font Manrope + Material Symbols Outlined (woff2) dari Google Fonts
# dan tulis fonts.css lokal (URL diganti ke /__fonts/). Dijalankan sekali;
# hasilnya masuk .gitignore (bisa diunduh ulang kapan pun).
set -e
cd "$(dirname "$0")"
mkdir -p fonts
UA="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
curl -s -A "$UA" "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" -o fonts/manrope.css
curl -s -A "$UA" "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=swap" -o fonts/symbols.css
grep -oh "https://[^)]*\.woff2" fonts/*.css | sort -u > fonts/urls.txt
while read -r u; do curl -s -o "fonts/$(basename "$u")" "$u"; done < fonts/urls.txt
# Manrope TTF (untuk feature graphic) dari repo google/fonts
curl -sL -o Manrope.ttf "https://github.com/google/fonts/raw/main/ofl/manrope/Manrope%5Bwght%5D.ttf"
python3 -c "
import re, pathlib
out = []
for f in ['manrope.css','symbols.css']:
    css = pathlib.Path('fonts/'+f).read_text()
    css = re.sub(r'https://fonts\.gstatic\.com/s/[^/]+/[^/]+/([^)]+\.woff2)', r'/__fonts/\1', css)
    out.append(css)
pathlib.Path('fonts/fonts.css').write_text('\n'.join(out))
print('font-face:', pathlib.Path('fonts/fonts.css').read_text().count('@font-face'))
"
