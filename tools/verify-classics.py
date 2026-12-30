"""Reproduce the verified, public-domain, video-only smoke test. Requires Node and FFmpeg."""
import hashlib, json, pathlib, subprocess, tempfile, urllib.parse, urllib.request
root=pathlib.Path(__file__).resolve().parents[1]
ua={'User-Agent':'VadiOpenArchive/1.0 (silent public-domain validation)'}
title="File:L'Arrivée d'un train en gare de La Ciotat, Complete.webm"
params={'action':'query','format':'json','formatversion':2,'titles':title,'prop':'imageinfo','iiprop':'url|mime|extmetadata|size|metadata'}
with urllib.request.urlopen(urllib.request.Request('https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(params),headers=ua),timeout=20) as r:
    info=json.load(r)['query']['pages'][0]['imageinfo'][0]
assert info['extmetadata']['LicenseShortName']['value']=='Public domain'
assert info['mime']=='video/webm' and 0<info['size']<10_000_000
metadata={x['name']:x['value'] for x in info['metadata']}
assert 'video' in metadata and 'audio' not in metadata
url=json.loads(subprocess.check_output(['node','-e',"require('./providers/open-archives/verified-classics').getStreams(160,'movie').then(x=>console.log(JSON.stringify(x[0].url)))"],cwd=root,text=True))
assert url==info['url'] and urllib.parse.urlparse(url).hostname=='upload.wikimedia.org'
with tempfile.TemporaryDirectory() as tmp:
    p=pathlib.Path(tmp)/'film.webm'
    with urllib.request.urlopen(urllib.request.Request(url,headers=ua),timeout=30) as r:
        status=r.status; data=r.read(10_000_001)
    assert status==200 and len(data)==info['size']
    p.write_bytes(data)
    probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_frames','-show_entries','stream=codec_type,codec_name,width,height,nb_read_frames:format=duration,size','-of','json',str(p)],text=True))
    assert len(probe['streams'])==1 and probe['streams'][0]['codec_type']=='video'
    subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(p),'-map','0:v:0','-f','null','-'],check=True)
    print(json.dumps({'tmdbId':160,'sourcePage':info.get('descriptionurl'),'rights':'Public domain','http':status,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'probe':probe,'fullDecode':'passed','devicePlayback':'not-tested'},indent=2))
