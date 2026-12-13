#!/usr/bin/env bash
# Melengkapi penggantian "Jurkon Studio" -> "DME Studio" di repo smartphone-empire.
# Jalankan dari ROOT repo:  bash lengkapi-dme.sh
# Aman diulang. Tidak menyentuh: jurkon.my.id, URL repo GitHub, paket Android, Integrity.js, README, LICENSE-ASSETS.
set -euo pipefail
[ -f index.html ] && [ -f web.html ] || { echo "Jalankan dari root repo (ada index.html dan web.html)."; exit 1; }
[ -f apply-dme-studio.sh ] || { echo "apply-dme-studio.sh tidak ada di repo."; exit 1; }
head -1 apply-dme-studio.sh | grep -q '^#!/usr/bin/env bash' || { echo "apply-dme-studio.sh rusak (bukan skrip). Upload ulang lewat menu Upload."; exit 1; }

echo "== 1) Teks, logo footer, dan 6 gambar (loading, cover, OG) =="
bash apply-dme-studio.sh

echo; echo "== 2) Sisa teks huruf kecil (meta keywords) =="
if grep -q 'jurkon studio' game/index.html; then
  sed -i 's/jurkon studio/dme studio/g' game/index.html
  echo "game/index.html: keywords diganti"
else echo "sudah bersih"; fi

echo; echo "== 3) Pemeriksaan =="
echo "Masih bertuliskan 'Jurkon Studio' (yang boleh tersisa: README.md, game/README.md, LICENSE-ASSETS.md, apply-dme-studio.sh):"
grep -rIil "jurkon studio" . --exclude-dir=.git --exclude-dir=node_modules || true
[ -f smartphone-empire-main-dme.zip ] && echo "PERHATIAN: hapus dulu smartphone-empire-main-dme.zip sebelum git add -A  ->  rm smartphone-empire-main-dme.zip"
echo; echo "Lanjut:  git add -A && git commit -m 'Branding DME Studio' && git push"
