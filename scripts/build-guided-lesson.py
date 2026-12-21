"""Synthesize dated classroom scripts; timings inferred from actual speech tokens."""
import hashlib,json,re,runpy,subprocess,sys
from pathlib import Path
import numpy as np

id=sys.argv[1]
voice=Path(sys.argv[2])
p=Path(f'docs/campaign/{id}-spoken.tsv')
layout=json.loads(Path(f'docs/campaign/{id}-guided-layout.json').read_text())
s=runpy.run_path('scripts/film-kokoro.py')['Synth'](voice)
g=s.g2p
def read(t):
    ph=g(t)[0]
    ph=ph.replace('ㄊㄞ4ㄗㄭ5','ㄊㄞ4ㄗㄭ3').replace('ㄋㄢ2ㄒ压5','ㄋㄢ2ㄒ压4')
    if '赵率教' in t: ph=ph.replace('ㄓㄠ4ㄌㄩ4','ㄓㄠ4ㄕㄨㄞ4').replace('ㄓㄠ4/ㄌㄩ4','ㄓㄠ4/ㄕㄨㄞ4')
    if id=='s06' and '降' in t:
        ph=ph.replace('ㄐ阳4','ㄒ阳2')
    if id in ('s08','s09') and '汗' in t:
        ph=ph.replace('ㄏㄢ4','ㄏㄢ2')
    if id=='s11' and '名分' in t:
        ph=ph.replace('ㄇ应2ㄈㄣ1','ㄇ应2ㄈㄣ4').replace('ㄇ应2/ㄈㄣ1','ㄇ应2/ㄈㄣ4')
    return ph,None
s.g2p=read
rows=[]
for line in p.read_text().strip().splitlines():
    phase,paragraph,*_=line.split('\t')
    for part in re.findall(r'[^。？！]+[。？！][」”]?',paragraph):
        w,ph,d=s.speak(part,.82)
        j=np.flatnonzero(abs(w)>.004)
        a=max(0,j[0]-1000); b=min(len(w),j[-1]+2000)
        rows.append((phase,part,w[a:b],ph,d.flatten(),a))
        print(phase,part,round((b-a)/24000,2),ph,flush=True)
def caption_parts(t,ph,d,a,size):
    boundaries=[j+1 for j,c in enumerate(t) if c in '，、；：']
    stops=[min(size-1,max(1,int(sum(d[:j+2]))*600-a)) for j,c in enumerate(ph) if c in ',;:']
    if len(boundaries)!=len(stops):
        assert len(t)<=33,(t,ph)
        yield t,0,size
        return
    marks=dict(zip(boundaries,stops))
    pos=0
    while len(t)-pos>21:
        ends=[n for n in boundaries if n-pos>=5 and n-pos<=23 and len(t)-n>=5]
        if not ends: break
        end=min(ends,key=lambda n:abs(n-pos-min(17,(len(t)-pos)/2)))
        yield t[pos:end],marks.get(pos,0),marks[end]
        pos=end
    yield t[pos:],marks.get(pos,0),size
def rest(j,phase,t):
    if j==len(rows)-1: return 2000
    return (1150 if rows[j+1][0]!=phase else 830) if '？' in t else (1075 if rows[j+1][0]!=phase else 440)
def adjust(w,f):
    return np.frombuffer(subprocess.check_output(['ffmpeg','-loglevel','error','-f','f32le','-ar','24000','-ac','1','-i','pipe:0','-af',f'atempo={f}','-f','f32le','pipe:1'],input=w.astype('<f4').tobytes()),dtype='<f4')
tempo=round(min(1.05,max(.82,sum(len(w) for _,_,w,*_ in rows)/24000/
    (310-.35-sum(rest(j,phase,t) for j,(phase,t,*_) in enumerate(rows))/1000))),5)
signal=[np.zeros(350*24)]; ms=lambda:round(sum(map(len,signal))/24)
shots=[];cues=[];lines=[]
for j,(phase,t,w,ph,d,a) in enumerate(rows):
    at=ms()
    gap=rest(j,phase,t)
    if not j or rows[j-1][0]!=phase:
        stage,title,zoom,*sub=layout[phase]
        shots.append(dict(id=phase,title=title,sceneId=id,stage=stage,beatId=stage,kind='map',
              atMs=at if j else 0,camera={'from':shots[-1]['camera']['to'] if shots else 1,'to':zoom}))
    for prefix,title,zoom in (layout[phase][3] if len(layout[phase])>3 else []):
        if t.startswith(prefix):
            shots.append({**shots[-1], 'id':f'{phase}-{j}', 'atMs':at, 'title':title,
                 'camera':{'from':shots[-1]['camera']['to'],'to':zoom}})
    signal.append(adjust(w,tempo)); end=ms()
    lines.append(dict(stage=phase,atMs=at,endMs=end,text=t,phones=ph,gapMs=gap))
    for txt,x,y in caption_parts(t,ph,d,a,len(w)):
        start=at+round((end-at)*x/len(w)); stop=at+round((end-at)*y/len(w))+(170 if y==len(w) else 0)
        assert stop>start and len(txt)<=35,(txt,stop-start)
        cues.append(dict(id=f'voice-{len(cues)+1:02}',atMs=start,endMs=stop,text=txt))
    signal.append(np.zeros(gap*24))
duration=ms()
assert 285000<=duration<=360000,duration
assert ''.join(c['text'] for c in cues)==''.join(l.split('\t')[1] for l in p.read_text().strip().splitlines())
dest=Path('chongzhen/assets/guided')
out=dest/f'{id}.mp3'
pcm=np.concatenate(signal);pcm*=.82/np.max(abs(pcm))
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar','24000','-ac','1','-i','pipe:0',
  '-c:a','libmp3lame','-b:a','56k',str(out)],input=pcm.astype('<f4').tobytes(),check=True)
def emit(f,v): f.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
def sha(f): return hashlib.sha256(f.read_bytes()).hexdigest()
emit(dest/f'{id}.json',dict(label=shots[0]['title'],durationMs=duration,audioSrc=f'assets/guided/{id}.mp3',shots=shots,cues=cues))
emit(Path(f'docs/campaign/{id}-guided.provenance.json'),dict(source=str(p),sourceSha256=sha(p),model='Kokoro v1.1 zh quantized CPU',voice='zm_010',reference='docs/film/VOICE_PROVENANCE.md',speed=.82,tempo=tempo,sampleRate=24000,
          weights={k:sha(voice/k) for k in ('model.onnx','tokenizer.json','zm_010.bin')},audioSha256=sha(out),durationMs=duration,utterances=lines))
print(id,duration,tempo,len(cues))
