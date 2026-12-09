# Font lokal

## Manrope

`manrope-latin-v1.woff2` (31.680 byte) adalah subset latin + latin-ext
Manrope variabel (sumbu wght 200–800, dipakai 400–800) dengan fitur
`tnum` untuk angka tabular. Subset dibuat dengan fontTools dari berkas
variabel resmi `ofl/manrope/Manrope[wght].ttf` di repositori google/fonts.

Manrope dilisensikan di bawah SIL Open Font License 1.1; teks lisensi
lengkap ada di `Manrope-OFL.txt` di folder ini.

## Material Symbols

`material-symbols-subset-v1.woff2` adalah subset Material Symbols Outlined
(82 ikon yang dipakai MyDuit, daftar di `src/styles/material-symbols-icons.txt`)
dengan sumbu variabel opsz 20–48, wght 400–600, FILL 0–1.

Material Symbols dilisensikan di bawah Apache License 2.0 oleh Google.
Subset dibuat dari Google Fonts CSS API dengan parameter `icon_names`.
Bila menambah ikon baru: tambahkan namanya ke daftar, buat subset baru
dengan nama berkas versi berikutnya (mis. `-v2`), lalu perbarui
`index.html` dan `src/styles/index.css`.
