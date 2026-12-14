// Vadi Katalog üreticisi (Stremio katalog protokolü, durağan JSON dosyaları).
//
//   node tools/katalog.mjs            → canlı TV dosyaları + kanal dizi katalogları ve dizi sayfaları + manifest
//   node tools/katalog.mjs --canli    → yalnız canlı TV dosyaları ve manifest
//
// Kaynaklar: katalog/kanallar.json (kanallar, yayın adresleri), katalog/diziler/<kanal>.txt
// (kanalın dizileri) ve katalog/bolumler.json (dizilerin bölüm listeleri; listede olmayan dizi atlanır). Çıktı: katalog/ altındaki manifest.json, catalog/, meta/, stream/. Ağ gerekmez.

import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'katalog');
const HAM = 'https://raw.githubusercontent.com/SamulVanunu/vadi/master/katalog';
const kaynak = JSON.parse(readFileSync(join(KOK, 'kanallar.json'), 'utf8'));
const yalnizCanli = process.argv.includes('--canli');

function yaz(yol, veri, sikistir) {
  const tam = join(KOK, yol);
  mkdirSync(dirname(tam), { recursive: true });
  writeFileSync(tam, (sikistir ? JSON.stringify(veri) : JSON.stringify(veri, null, 1)) + '\n');
}

function oku(yol) {
  try { return JSON.parse(readFileSync(join(KOK, yol), 'utf8')); } catch (e) { return null; }
}

// ---- canlı TV ----

function canliMeta(k) {
  return {
    id: 'vaditv-' + k.id,
    type: 'tv',
    name: k.ad,
    poster: HAM + '/resimler/' + k.id + '.png',
    posterShape: 'square',
    logo: HAM + '/resimler/' + k.id + '.png',
    background: HAM + '/resimler/' + k.id + '.png',
    genres: [k.tur],
    description: k.ad + ' canlı yayın'
  };
}

function canliUret() {
  for (const alt of ['meta/tv', 'stream/tv', 'catalog/tv']) {
    if (existsSync(join(KOK, alt))) rmSync(join(KOK, alt), { recursive: true, force: true });
  }
  const metas = kaynak.canli.map(canliMeta);
  yaz('catalog/tv/vadi-canli.json', { metas: metas.map(m => ({ id: m.id, type: m.type, name: m.name, poster: m.poster, posterShape: m.posterShape, genres: m.genres })) });
  for (const tur of kaynak.turler) {
    const liste = metas.filter(m => m.genres[0] === tur);
    if (liste.length) yaz('catalog/tv/vadi-canli/genre=' + tur + '.json', { metas: liste.map(m => ({ id: m.id, type: m.type, name: m.name, poster: m.poster, posterShape: m.posterShape, genres: m.genres })) });
  }
  kaynak.canli.forEach((k, i) => {
    yaz('meta/tv/vaditv-' + k.id + '.json', { meta: metas[i] });
    yaz('stream/tv/vaditv-' + k.id + '.json', {
      streams: k.akislar.map((url, j) => {
        const s = {
          name: 'Vadi',
          title: k.ad + ' · Canlı' + (k.akislar.length > 1 ? ' (' + (j + 1) + ')' : ''),
          url,
          behaviorHints: { notWebReady: true }
        };
        if (k.basliklar) {
          s.behaviorHints.proxyHeaders = { request: k.basliklar };
          s.headers = k.basliklar;
        }
        return s;
      })
    });
  });
}

// ---- dizi katalogları (katalog/diziler/<kanal>.txt: "tt…|ad|yıllar" satırları) ----

const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();

// Dizi sayfası (meta) için kaynak veri: katalog/bolumler.json (IMDb kimliği → bölüm listesi, açıklama…).
const TUR = {
  Action: 'Aksiyon', Adventure: 'Macera', Animation: 'Animasyon', Biography: 'Biyografi', Comedy: 'Komedi',
  Crime: 'Suç', Documentary: 'Belgesel', Drama: 'Dram', Family: 'Aile', Fantasy: 'Fantastik', History: 'Tarih',
  Horror: 'Korku', Music: 'Müzik', Musical: 'Müzikal', Mystery: 'Gizem', 'Reality-TV': 'Gerçeklik', Romance: 'Romantik',
  'Sci-Fi': 'Bilim Kurgu', Sport: 'Spor', Thriller: 'Gerilim', War: 'Savaş', Western: 'Western', 'Talk-Show': 'Talk Show',
  'Game-Show': 'Yarışma', News: 'Haber', Short: 'Kısa'
};

function diziMeta(tt, ad, v) {
  const tarih = s => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s + 'T00:00:00.000Z' : undefined);
  return {
    id: tt,
    type: 'series',
    name: ad,
    poster: 'https://images.metahub.space/poster/medium/' + tt + '/img',
    posterShape: 'poster',
    background: v.arkaplan || 'https://images.metahub.space/background/medium/' + tt + '/img',
    logo: v.logo || undefined,
    description: v.aciklama || undefined,
    releaseInfo: v.yillar || undefined,
    genres: (v.turler || []).map(g => TUR[g] || g),
    imdbRating: v.imdb || undefined,
    moviedb_id: v.tmdb || undefined,
    videos: v.bolumler.map(([se, ep, gun]) => ({
      id: tt + ':' + se + ':' + ep,
      title: se === 0 ? 'Özel ' + ep : ep + '. Bölüm',
      season: se,
      episode: ep,
      released: tarih(gun)
    }))
  };
}

function dizilerUret() {
  for (const alt of ['catalog/series', 'meta/series']) {
    if (existsSync(join(KOK, alt))) rmSync(join(KOK, alt), { recursive: true, force: true });
  }
  const bolum = existsSync(join(KOK, 'bolumler.json')) ? JSON.parse(readFileSync(join(KOK, 'bolumler.json'), 'utf8')) : {};
  const yazilan = new Set();
  for (const k of kaynak.diziler) {
    const yol = join(KOK, 'diziler', k.id + '.txt');
    if (!existsSync(yol)) continue;
    const gorulen = new Set();
    const liste = [];
    readFileSync(yol, 'utf8').split(/\r?\n/).forEach((satir, sira) => {
      if (!satir.trim() || satir.startsWith('#')) return;
      const [tt, ad, yil] = satir.split('|').map(x => (x || '').trim());
      if (!/^tt\d+$/.test(tt) || !ad || gorulen.has(tt) || gorulen.has(norm(ad))) return;
      if (!bolum[tt] || !(bolum[tt].bolumler || []).length) return;
      gorulen.add(tt);
      gorulen.add(norm(ad));
      liste.push({ tt, ad, yil, bas: parseInt(yil, 10) || 0, sira });
    });
    liste.sort((a, b) => (b.bas - a.bas) || (a.sira - b.sira));
    const metas = liste.map(d => ({
      id: d.tt,
      type: 'series',
      name: d.ad,
      poster: 'https://images.metahub.space/poster/medium/' + d.tt + '/img',
      posterShape: 'poster',
      releaseInfo: d.yil || undefined
    }));
    if (metas.length) yaz('catalog/series/vadi-' + k.id + '.json', { metas });
    for (const d of liste) {
      if (yazilan.has(d.tt)) continue;
      yazilan.add(d.tt);
      yaz('meta/series/' + d.tt + '.json', { meta: diziMeta(d.tt, d.ad, bolum[d.tt]) }, true);
    }
    console.log(k.ad + ': ' + metas.length + ' dizi');
  }
}

// ---- manifest ----

function manifestUret() {
  const onceki = oku('manifest.json');
  const katalog = [{
    type: 'tv', id: 'vadi-canli', name: 'Canlı TV',
    extra: [{ name: 'genre', isRequired: false, options: kaynak.turler.filter(t => kaynak.canli.some(k => k.tur === t)) }],
    genres: kaynak.turler.filter(t => kaynak.canli.some(k => k.tur === t))
  }];
  for (const k of kaynak.diziler) {
    const dosya = oku('catalog/series/vadi-' + k.id + '.json');
    if (dosya && dosya.metas && dosya.metas.length >= 3) katalog.push({ type: 'series', id: 'vadi-' + k.id, name: k.ad + ' Dizileri' });
  }
  const yeni = {
    id: 'com.samulvanunu.vadi.katalog',
    version: '1.0.0',
    name: 'Vadi Katalog',
    description: 'Türk TV kanallarının dizileri ve canlı yayınları. Dizilerin bölümleri Vadi eklentisinden oynar.',
    logo: HAM + '/resimler/vadi.png',
    resources: ['catalog', 'meta', 'stream'],
    types: ['tv', 'series'],
    idPrefixes: ['vaditv-', 'tt'],
    catalogs: katalog,
    behaviorHints: { configurable: false, configurationRequired: false }
  };
  if (onceki) {
    const a = JSON.stringify(Object.assign({}, onceki, { version: '' }));
    const b = JSON.stringify(Object.assign({}, yeni, { version: '' }));
    const p = String(onceki.version || '1.0.0').split('.').map(Number);
    yeni.version = a === b ? onceki.version : p[0] + '.' + p[1] + '.' + (p[2] + 1);
  }
  yaz('manifest.json', yeni);
  console.log('manifest: ' + katalog.length + ' katalog, sürüm ' + yeni.version);
}

canliUret();
if (!yalnizCanli) dizilerUret();
manifestUret();
