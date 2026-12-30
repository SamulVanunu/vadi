const fs = require('fs'), path = require('path'), assert = require('assert');
const entries = JSON.parse(fs.readFileSync(path.join(__dirname, 'scrapers.json'), 'utf8'));
(async () => {
  assert.equal(entries.length, 25);
  assert.equal(new Set(entries.map(x => x.id)).size, 25);
  let passed = 0;
  for (const p of entries) {
    const site = require(path.join(__dirname, 'src/sites', p.id.slice(9)+'.js'));
    const type = site.types.includes('movie') ? 'movie' : 'series';
    const detail = site.base + '/ornek-film-2020', episode = site.base + '/ornek-film-1-sezon-1-bolum';
    const calls = [];
    global.fetch = async url => {
      calls.push(url);
      let body = '';
      if (url.startsWith('https://www.themoviedb.org/')) body = '<meta property="og:title" content="Ornek Film (2020)">';
      else if (url.startsWith(site.search)) body = '<a href="'+detail+'">Film</a>';
      else if (url===detail && type==='series') body = '<a href="'+episode+'">Bölüm</a>';
      else if (url===detail || url===episode) body = '<video src="https://example.test/mock.mp4"></video>';
      return {status:200,url,text:async()=>body};
    };
    const m = require(path.join(__dirname,'..',p.filename));
    const streams = await m.getStreams(123, type, 1, 1);
    assert.equal(streams.length, 1, p.id);
    assert.equal(streams[0].url, 'https://example.test/mock.mp4');
    assert.equal(streams[0].type, 'mp4');
    assert(calls.includes(site.search+'Ornek%20Film'));
    passed++;
  }
  console.log(passed+'/25 mock retrieval tests passed (no network)');
})().catch(e=>{console.error(e);process.exitCode=1});
