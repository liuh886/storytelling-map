from pathlib import Path
import argparse,json,math,subprocess
import numpy as np
p=argparse.ArgumentParser()
p.add_argument('root',type=Path)
p.add_argument('chapters',nargs='*',default=['s07','s10','s14','s19'])
a=p.parse_args()
for name in a.chapters:
 d=json.loads((a.root/f'{name}.json').read_text())
 mp3=a.root/f'{name}.mp3'
 info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration,size:stream=codec_name,channels,sample_rate','-of','json',str(mp3)]))
 ms=float(info['format']['duration'])*1000
 assert abs(ms-d['durationMs'])<400,(name,ms,d['durationMs'])
 assert info['streams'][0]['channels']==1
 pcm=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(mp3),'-f','f32le','-ar','16000','-ac','1','-']),dtype=np.float32)
 m=np.max(np.abs(pcm));r=np.sqrt(np.mean(pcm**2))
 assert .1<m<.999 and .018<r<.24,(name,m,r)
 shots=d['shots'];cues=d['cues'];assert shots[0]['atMs']==0
 assert len(set(s['id'] for s in shots))==len(shots)
 assert len(set(s['id'] for s in cues))==len(cues)
 assert all(0<=c['atMs']<c['endMs']<=d['durationMs'] for c in cues)
 assert all(cues[i]['endMs']<=cues[i+1]['atMs'] for i in range(len(cues)-1))
 print(name, f'{ms/1000:.3f}s, {len(cues)} subtitle cues, {len(shots)} shots, {20*math.log10(r):.1f} dBFS RMS, {20*math.log10(m):.1f} dBFS sample peak')
 for i,s in enumerate(shots):
  phase=(shots[i-1].get('stage') or shots[i-1].get('beatId')) if i else None
  if (s.get('stage') or s.get('beatId'))!=phase:print(s['atMs'],s.get('beatId'),s.get('stage'))
