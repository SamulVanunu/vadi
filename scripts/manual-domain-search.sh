#!/bin/bash
# Manuel domain araştırma yardımcısı

echo "=== Manuel Domain Araştırma ==="
echo ""
echo "Her provider için şunu yap:"
echo "1. Google'da '[MARKA] yeni adres' ara"
echo "2. Twitter/X'de '[MARKA] domain' ara"
echo "3. Telegram kanalında duyuru var mı bak"
echo "4. Bulunan adresi providers/nuvio-tr/[MARKA].js'de güncelle"
echo ""

echo "Araştırılacak markalar:"
echo "- DDiziBox"
echo "- DiziBal"
echo "- DiziFilmNow"
echo "- HDFilmIzleyelim"
echo "- LiderFilmizle"
echo "- SetFilmIzle"
echo "- WebteIzle"
echo "- SinemaIzle"
echo ""

read -p "Hangi markayı araştırdın? (ör: ddizibox): " brand
read -p "Yeni adresi nedir? (ör: https://ddizibox.xyz): " new_url

if [ -n "$brand" ] && [ -n "$new_url" ]; then
  file="providers/nuvio-tr/${brand}.js"
  if [ -f "$file" ]; then
    echo "Güncelleniyor: $file"
    sed -i "s|https://[a-z0-9.-]*|${new_url}|g" "$file"
    echo "✓ Güncellendi: $new_url"
    echo "Şimdi manifest.json'da enabled: true yap"
  else
    echo "❌ Dosya bulunamadı: $file"
  fi
fi
