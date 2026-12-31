#!/bin/bash

echo "=== 1. Domain taraması ==="
node scripts/find-new-domains.js
if [ $? -ne 0 ]; then
  echo "⚠ Tarama başarısız, devam ediliyor..."
fi

# Dosya oluştu mu kontrol et
if [ ! -f "sources/domain-migrations.candidates.json" ]; then
  echo "❌ domain-migrations.candidates.json oluşmadı. Çıkılıyor."
  exit 1
fi

echo ""
echo "=== 2. Ölü domainleri güncelle ==="
node scripts/rewrite-provider.js --apply || echo "⚠ rewrite başarısız"

echo ""
echo "=== 3. Redirect domainleri güncelle ==="
node scripts/update-domains.js --apply || echo "⚠ update başarısız"

echo ""
echo "=== 4. Manifest'te aç ==="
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
echo "=== 5. Commit & push ==="
git add providers/ manifest.json sources/ scripts/
git commit -m "fix: auto-renew domains for all disabled providers" || echo "Değişiklik yok"
git push || echo "⚠ push başarısız"

echo ""
echo "=== BİTTİ ==="
echo "Nuvio'da: Ayarlar → Medya → Yüklü Depolar → Türkçe Kaynaklar → ↻ (yenile)"
