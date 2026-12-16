import hashlib,json,re,runpy,subprocess,sys
from pathlib import Path
import numpy as np
voice=Path(sys.argv[1]); rate=24000; speed=.82
s=runpy.run_path('scripts/film-kokoro.py')['Synth'](voice)
src=Path('docs/campaign/s19-spoken.md')
p=src.read_text().strip().split('\n\n')[1:]
g=s.g2p
def read(t):
    ph=g(t)[0]
    return ph.replace('ㄊㄞ4ㄗㄭ5','ㄊㄞ4ㄗㄭ3'),None
s.g2p=read
rows=[]
for i,txt in enumerate(p,1):
  for t in re.findall(r'[^。？！]+[。？！]',txt):
    for part in (['到了农历三月十九日清晨，','北京落到李自成的大顺手里。'] if t.startswith('到了农历三月十九日清晨，') else [t]):
      w,ph,d=s.speak(part,speed); j=np.flatnonzero(abs(w)>.004)
      a=max(0,j[0]-1000); b=min(len(w),j[-1]+2000)
      rows.append((i,part,w[a:b],ph,d.flatten(),a))
      print(i,part,round((b-a)/rate,2),ph,flush=True)
print('done',sum(len(x[2]) for x in rows)/rate)

# Segment boundaries are 25 ms per duration token incl. leading sentinel.
# Split at natural punctuation using model timing, never character counts.
def caption_parts(t,ph,d,a,size):
    assert len(d)==len(ph)+2
    boundaries=[j+1 for j,c in enumerate(t) if c in '，、']
    stops=[int(sum(d[:j+2]))*600-a for j,c in enumerate(ph) if c==',']
    assert len(boundaries)==len(stops),(t,ph)
    marks=dict(zip(boundaries,stops))
    pos=0
    while len(t)-pos>21:
        ends=[n for n in boundaries if n-pos>=5 and n-pos<=22 and len(t)-n>=5]
        if not ends: break
        end=min(ends,key=lambda n:abs(n-pos-min(16,(len(t)-pos)/2)))
        yield t[pos:end],marks.get(pos,0),marks[end]
        pos=end
    yield t[pos:],marks.get(pos,0),size

# Sentence pauses; longer after questions and at the father's parting words.
def rest(n,p,t):
    if n==len(rows)-1: return 1350
    if t.endswith('清晨，'): return 175
    if t.startswith(('北京落到','崇祯也在','只有北京')): return 1080
    if t.endswith('？'): return 1060 if rows[n+1][0]!=p else 750
    return 945 if rows[n+1][0]!=p else 430

# Short single-pass, pitch-preserving pacing adjustment, individually measured.
def adjust(w,f):
    return np.frombuffer(subprocess.check_output(['ffmpeg','-loglevel','error','-f','f32le','-ar','24000','-ac','1',
        '-i','pipe:0','-af',f'atempo={f}','-f','f32le','pipe:1'],input=w.astype('<f4').tobytes()),dtype='<f4')
target=318
tempo=round(min(1,max(.84,sum(len(x[2]) for x in rows)/rate/
                (target-.35-sum(rest(j,i,t) for j,(i,t,*_) in enumerate(rows))/1000))),5)
signal=[np.zeros(350*24)]
ms=lambda:round(sum(map(len,signal))/24)
lines=[]
cues=[]
change_at=None
for j,(p,t,w,ph,d,a) in enumerate(rows):
    at=ms()
    gap=rest(j,p,t)
    paced=adjust(w,tempo)
    signal.append(paced)
    end=ms()
    if t.startswith('北京落到李自成的大顺'):
        token=ph.index('ㄉㄚ4ㄕ文4')
        sample=int(sum(d[:token+1]))*600-a
        change_at=at+round((end-at)*sample/len(w))
        assert at<change_at<end
    lines.append(dict(paragraph=p,atMs=at,endMs=end,text=t,phones=ph,gapMs=gap))
    for txt,x,y in caption_parts(t,ph,d,a,len(w)):
        cueStart=at+round((end-at)*x/len(w))
        cueEnd=at+round((end-at)*y/len(w))+(min(220,gap-55) if y==len(w) else 0)
        cues.append(dict(id='voice-%02d'%(len(cues)+1),atMs=cueStart,endMs=cueEnd,text=txt))
    signal.append(np.zeros(gap*24))
duration=ms()
assert 300000<=duration<=360000,duration
assert ''.join(c['text'] for c in cues)==''.join(p for p in src.read_text().strip().split('\n\n')[1:])
assert max(len(c["text"]) for c in cues)<=32
assert min(c['endMs']-c['atMs'] for c in cues)>900
shots=[]
def shot(prefix,key,title,phase,zoom):
    at=next(l['atMs'] for l in lines if l['text'].startswith(prefix))
    if key=='change': at=change_at
    if not shots: at=0
    prior=shots[-1]['camera']['to'] if shots else 1
    shots.append(dict(id=key,title=title,stage=phase,sceneId='s19',kind='map',atMs=at,
          beatId='before' if phase in ('overview','beijing','shengjing') else 'after',camera={'from':prior,'to':zoom}))
shot('一六四四年','three-cities','北京、西安、南京','overview',1.015)
shot('留都是什么意思','retained-capital','南京 · 明朝留都','overview',1.04)
shot('你再看西安','new-regime','西安 · 大顺建号地','overview',1)
shot('还有一座城','fourth-city','盛京 · 清','overview',1.015)
shots[-1]['focusPlace']='shengjing'
shot('把目光收回北京','the-proposals','议南迁','beijing',1.07)
shot('这样一来','not-carried-out','崇祯仍在北京','beijing',1.04)
shot('到了农历三月','nineteenth','三月十九日','beijing',1)
shot('北京落到','change','北京 · 明 → 大顺','change',1.055)
shot('崇祯也在','chongzhen','崇祯的最后一天','change',1.07)
shot('现在，把','three-cities-after','三座城重新同框','change',1)
shot('这里很容易','not-yet-qing','先入北京的是大顺','change',1.015)
shot('可如果把书','li-zicheng','先到北京的是李自成','change',1.04)
shot('再把目光移到南京','news','南京 · 明朝留都','news',1.045)
shot('这两个问题','separate-questions','易手与得知消息','news',1)
shot('如果你只记得','recap','只有北京变了','recap',1)
shot('南迁的主意','close','把这一天单独看清楚','recap',1.015)
dest=Path('chongzhen/assets/guided')
dest.mkdir(parents=True,exist_ok=True)
score=dict(label='北京换了主人',durationMs=duration,audioSrc='assets/guided/s19.mp3',shots=shots,cues=cues)
out=dest/'s19.mp3'
pcm=np.concatenate(signal)
pcm*=.82/np.max(abs(pcm))
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar','24000','-ac','1','-i','pipe:0',
                '-c:a','libmp3lame','-q:a','3',str(out)],input=pcm.astype('<f4').tobytes(),check=True)
def emit(f,v): f.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
def sha(f): return hashlib.sha256(f.read_bytes()).hexdigest()
emit(dest/'s19.json',score)
emit(Path('docs/campaign/s19-guided.provenance.json'),dict(source=str(src),sourceSha256=sha(src),
  notes='docs/campaign/s19-sources.md',model='Kokoro v1.1 zh quantized CPU',voice='zm_010',
  reference='docs/film/VOICE_PROVENANCE.md',speed=speed,tempo=tempo,sampleRate=rate,
  weights={k:sha(voice/k) for k in ('model.onnx','tokenizer.json','zm_010.bin')},
  audioSha256=sha(out),durationMs=duration,changeMs=next(x['atMs'] for x in shots if x['id']=='change'),utterances=lines))
print(duration,tempo,shots)
