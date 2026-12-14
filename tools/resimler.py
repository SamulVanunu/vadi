# Canlı TV kanalları için kare kapak resimleri üretir (katalog/resimler/<id>.png).
# Kullanım: python3 tools/resimler.py   (Pillow ve DejaVu yazı tipi gerekir)
import json, os
from PIL import Image, ImageDraw, ImageFont

KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'katalog')
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
RENK = {
    'Ulusal': (0x1f, 0x3a, 0x68), 'Haber': (0x8a, 0x1c, 0x1c), 'Spor': (0x1b, 0x6b, 0x3a),
    'Çocuk': (0xc2, 0x6a, 0x0a), 'Belgesel': (0x4a, 0x5a, 0x23), 'Müzik': (0x6b, 0x23, 0x7a),
    'Dini': (0x0e, 0x5e, 0x5e), 'Eğitim': (0x3d, 0x4a, 0x8c),
}
BOY = 400


def buyuk(m):
    return m.replace('i', 'İ').replace('ı', 'I').upper()


def yaz(yol, metin, alt, renk):
    img = Image.new('RGB', (BOY, BOY), renk)
    d = ImageDraw.Draw(img)
    koyu = tuple(max(0, c - 40) for c in renk)
    d.rectangle([0, BOY - 70, BOY, BOY], fill=koyu)
    satirlar = metin.split(' ') if len(metin) > 10 else [metin]
    if len(satirlar) > 2:
        yarim = (len(satirlar) + 1) // 2
        satirlar = [' '.join(satirlar[:yarim]), ' '.join(satirlar[yarim:])]
    boyut = 120
    while boyut > 24:
        f = ImageFont.truetype(FONT, boyut)
        if all(d.textlength(s, font=f) <= BOY - 50 for s in satirlar) and boyut * 1.15 * len(satirlar) <= BOY - 130:
            break
        boyut -= 4
    f = ImageFont.truetype(FONT, boyut)
    toplam = boyut * 1.15 * len(satirlar)
    y = (BOY - 70 - toplam) / 2
    for s in satirlar:
        d.text(((BOY - d.textlength(s, font=f)) / 2, y), s, font=f, fill=(255, 255, 255))
        y += boyut * 1.15
    fa = ImageFont.truetype(FONT, 30)
    d.text(((BOY - d.textlength(alt, font=fa)) / 2, BOY - 52), alt, font=fa, fill=(235, 235, 235))
    img.save(yol)


kaynak = json.load(open(os.path.join(KOK, 'kanallar.json'), encoding='utf-8'))
os.makedirs(os.path.join(KOK, 'resimler'), exist_ok=True)
for k in kaynak['canli']:
    yaz(os.path.join(KOK, 'resimler', k['id'] + '.png'), k['ad'], buyuk(k['tur']), RENK[k['tur']])
yaz(os.path.join(KOK, 'resimler', 'vadi.png'), 'Vadi', 'KATALOG', (0x15, 0x20, 0x33))
print(len(kaynak['canli']) + 1, 'resim')
