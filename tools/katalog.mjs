// Vadi Katalog üreticisi (Stremio katalog protokolü, durağan JSON dosyaları).
//
//   node tools/katalog.mjs            → canlı TV dosyaları + dizi katalogları (Wikidata)
//   node tools/katalog.mjs --canli    → yalnız canlı TV dosyaları ve manifest (ağ gerekmez)
//
// Kaynak liste: katalog/kanallar.json. Çıktı: katalog/ altındaki manifest.json, catalog/, meta/, stream/.

import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'katalog');
const HAM = 'https://raw.githubusercontent.com/SamulVanunu/vadi/master/katalog';
const UA = 'vadi-katalog/1.0 (https://github.com/SamulVanunu/vadi)';
const kaynak = JSON.parse(readFileSync(join(KOK, 'kanallar.json'), 'utf8'));
const yalnizCanli = process.argv.includes('--canli');

function yaz(yol, veri) {
  const tam = join(KOK, yol);
  mkdirSync(dirname(tam), { recursive: true });
  writeFileSync(tam, JSON.stringify(veri, null, 1) + '\n');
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

// ---- dizi katalogları (Wikidata: Türk dizileri, ilk yayıncısı kanal) ----

async function sparql(sorgu) {
  for (let deneme = 0; deneme < 3; deneme += 1) {
    const r = await fetch('https://query.wikidata.org/sparql', {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Accept': 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'query=' + encodeURIComponent(sorgu)
    });
    if (r.ok) return (await r.json()).results.bindings;
    console.log('  sparql HTTP ' + r.status + ', yeniden deneniyor');
    await new Promise(res => setTimeout(res, 5000 * (deneme + 1)));
  }
  throw new Error('Wikidata yanıt vermedi');
}

const lit = s => JSON.stringify(s);

async function kanalKimlikleri(adlar) {
  const values = adlar.flatMap(a => [lit(a) + '@tr', lit(a) + '@en']).join(' ');
  const satirlar = await sparql(
    'SELECT ?c (COUNT(DISTINCT ?s) AS ?n) WHERE { VALUES ?lab { ' + values + ' } ' +
    '?c rdfs:label|skos:altLabel ?lab. ?s wdt:P449 ?c; wdt:P495 wd:Q43. } GROUP BY ?c ORDER BY DESC(?n)'
  );
  return satirlar.filter(x => Number(x.n.value) >= 2).map(x => x.c.value.split('/').pop());
}

async function kanalDizileri(qids) {
  const satirlar = await sparql(
    'SELECT ?s ?imdb ?trl ?enl ?start ?pub ?end WHERE { VALUES ?c { ' + qids.map(q => 'wd:' + q).join(' ') + ' } ' +
    '?s wdt:P449 ?c; wdt:P345 ?imdb; wdt:P495 wd:Q43. FILTER(STRSTARTS(?imdb, "tt")) ' +
    'FILTER NOT EXISTS { ?s wdt:P31 wd:Q11424 } ' +
    'OPTIONAL { ?s wdt:P580 ?start } OPTIONAL { ?s wdt:P577 ?pub } OPTIONAL { ?s wdt:P582 ?end } ' +
    'OPTIONAL { ?s rdfs:label ?trl FILTER(LANG(?trl) = "tr") } OPTIONAL { ?s rdfs:label ?enl FILTER(LANG(?enl) = "en") } }'
  );
  const harita = new Map();
  for (const x of satirlar) {
    const tt = x.imdb.value;
    const yil = v => (v && /^\d{4}/.test(v.value) ? parseInt(v.value, 10) : null);
    const eski = harita.get(tt) || { tt, ad: null, bas: null, son: null };
    eski.ad = eski.ad || (x.trl && x.trl.value) || (x.enl && x.enl.value) || null;
    const b = yil(x.start) || yil(x.pub);
    if (b && (!eski.bas || b < eski.bas)) eski.bas = b;
    const s = yil(x.end);
    if (s && (!eski.son || s > eski.son)) eski.son = s;
    harita.set(tt, eski);
  }
  return [...harita.values()]
    .filter(d => d.ad)
    .sort((a, b) => ((b.bas || 0) - (a.bas || 0)) || a.ad.localeCompare(b.ad, 'tr'))
    .slice(0, 300)
    .map(d => ({
      id: d.tt,
      type: 'series',
      name: d.ad,
      poster: 'https://images.metahub.space/poster/medium/' + d.tt + '/img',
      posterShape: 'poster',
      releaseInfo: d.bas ? (d.son && d.son !== d.bas ? d.bas + '–' + d.son : (d.son ? String(d.bas) : d.bas + '–')) : undefined
    }));
}

async function dizilerUret() {
  for (const k of kaynak.diziler) {
    try {
      const qids = await kanalKimlikleri(k.adlar);
      if (!qids.length) { console.log(k.ad + ': Wikidata\'da kanal bulunamadı'); continue; }
      const metas = await kanalDizileri(qids);
      console.log(k.ad + ' (' + qids.join(', ') + '): ' + metas.length + ' dizi');
      if (metas.length) yaz('catalog/series/vadi-' + k.id + '.json', { metas });
    } catch (e) {
      console.log(k.ad + ': ' + e.message + ' (eski liste korunur)');
    }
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
    idPrefixes: ['vaditv-'],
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
if (!yalnizCanli) await dizilerUret();
manifestUret();
