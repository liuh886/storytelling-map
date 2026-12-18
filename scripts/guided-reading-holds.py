"""Postprocess one freshly synthesized track with exact map-reading holds."""
import hashlib,json,subprocess,sys
from pathlib import Path
import numpy as np
id,*holds=sys.argv[1:]
extra={phase:int(ms) for phase,ms in (item.split(':') for item in holds)}
assert extra and all(0<ms<=3000 for ms in extra.values())
base=Path('chongzhen/assets/guided')
score=base/f'{id}.json'
audio=base/f'{id}.mp3'
proof=Path(f'docs/campaign/{id}-guided.provenance.json')
provenance=json.loads(proof.read_text());track=json.loads(score.read_text())
assert 'readingHolds' not in provenance
assert hashlib.sha256(audio.read_bytes()).hexdigest()==provenance['audioSha256']
phases=list(dict.fromkeys(s['stage'] for s in track['shots']))
assert set(extra)<=set(phases[:-1])
start={s:next(x['atMs'] for x in track['shots'] if x['stage']==s) for s in phases}
cuts={start[phases[phases.index(s)+1]]:ms for s,ms in extra.items()}
session=np.frombuffer(subprocess.check_output(['ffmpeg','-nostdin','-v','error','-i',str(audio),
          '-f','f32le','-ar','24000','-ac','1','-']),dtype='<f4')[:track['durationMs']*24]
assert abs(len(session)/24-track['durationMs'])<1.5
parts=[];prev=0
for cut,delay in sorted(cuts.items()):
    parts.extend([session[prev:cut*24],np.zeros(delay*24,dtype='<f4')]);prev=cut*24
parts.append(session[prev:]);pcm=np.concatenate(parts)
def span(x,end=False):
    return x+sum(ms for cut,ms in cuts.items() if cut<x or cut==x and not end)
for s in track['shots']:s['atMs']=span(s['atMs'])
for lines in (track['cues'],provenance['utterances']):
    for l in lines:l['atMs']=span(l['atMs']);l['endMs']=span(l['endMs'],end=True)
for phase,ms in extra.items():
    tail=[l for l in provenance['utterances'] if l['stage']==phase][-1]
    tail['gapMs']+=ms
duration=track['durationMs']+sum(extra.values())
assert 300000<=duration<=360000
dest=audio.with_suffix('.hold.mp3')
subprocess.run(['ffmpeg','-nostdin','-v','error','-y','-f','f32le','-ar','24000','-ac','1',
                '-i','-','-c:a','libmp3lame','-b:a','56k',str(dest)],input=pcm.tobytes(),check=True)
dest.replace(audio)
provenance.update(audioSha256=hashlib.sha256(audio.read_bytes()).hexdigest(),durationMs=duration,readingHolds=extra)
track['durationMs']=duration
for f,data in ((proof,provenance),(score,track)):
    f.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
print(id,duration,extra)
