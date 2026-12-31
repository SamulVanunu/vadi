#!/bin/bash
# Manuel hızlı yenileme (GitHub Actions'ı beklemeden)

echo "=== Manuel Domain Yenileme ==="
echo ""

cd "$(dirname "$0")/.."

echo "[1/5] Domain taraması..."
node scripts/find-new-domains.js

echo ""
echo "[2/5] Ölü domainleri güncelle..."
node scripts/rewrite-provider.js --apply || echo "⚠ rewrite başarısız"

echo ""
echo "[3/5] Redirect domainleri güncelle..."
node scripts/update-domains.js --apply || echo "⚠ update başarısız"

echo ""
echo "[4/5] Manifest'i güncelle..."
node -e "
const fs=require('fs');
const m=JSON.parse(fs.readFileSync('manifest.json','utf8'));
const cand=JSON.parse(fs.readFileSync('sources/domain-migrations.candidates.json','utf8'));
const ids=[...cand.migrations.map(x=>x.id.split('-').slice(0,3).join('-')), ...cand._rewriteNeeded.map(x=>x.id)];
m.scrapers.forEach(s=>{ if(ids.includes(s.id)) s.enabled=true; });
fs.writeFileSync('manifest.json', JSON.stringify(m, null, 2));
console.log('✓ Manifest güncellendi');
" || echo "⚠ manifest güncellenemedi"

echo ""
echo "[5/5] Kalite raporu..."
node scripts/quality-check.js || echo "⚠ kalite kontrol başarısız"

echo ""
echo "=== BİTTİ ==="
echo "Şimdi: git add . && git commit && git push"
