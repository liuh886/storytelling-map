"""Run from repo root with PYTHONPATH=voice/lib python scripts/build-guided-s10.py voice."""
import sys, hashlib, json, subprocess, runpy, re
from pathlib import Path
import numpy as np
voice=Path(sys.argv[1])
engine=runpy.run_path('scripts/film-kokoro.py')['Synth'](voice)
src=Path('docs/campaign/s10-spoken.draft.md')
pars=src.read_text().strip().split('\n\n')[1:]
assert len(pars)==18
base=Path('chongzhen/assets/guided')
base.mkdir(exist_ok=True,parents=True)
rate=24000
speed=.86
raw=engine.g2p
def read(t):
    ph=raw(t)[0].replace('ㄕ十4ㄗㄭ5','ㄕ十4ㄗㄭ3')
    if '得' in t and '停不下来' not in t:
        ph=ph.replace('ㄉㄜ5/ㄘ中2','ㄉㄟ3/ㄘ中2')
        ph=re.sub(r'ㄉㄜ5(?=/?(?:ㄒ阳4|ㄌ又2|ㄉ言1|ㄗㄞ4))','ㄉㄟ3',ph)
    ph=ph.replace('ㄉ我1ㄋㄢ4','ㄉ我1ㄋㄢ2').replace('ㄊ中2ㄏㄤ2','ㄊ中2ㄒ应2')
    ph=ph.replace('ㄌㄧ4为4','ㄌㄧ4为2').replace('ㄓㄤ3ㄗㄭ5','ㄓㄤ2ㄗㄭ3')
    return ph,None
engine.g2p=read
rows=[]
for i,p in enumerate(pars,1):
    p=p.replace('都城盛京','都城，盛京')
    for t in re.findall('[^。？]+[。？]',p):
        for part in ([*t.split('，盛京')[:1], '盛京'+t.split('，盛京')[1]] if '，盛京' in t else [t]):
            if part.endswith('都城'): part+='，'
            w,ph,d=engine.speak(part,speed)
            ix=np.flatnonzero(abs(w)>.004)
            a=max(0,int(ix[0])-1200)
            b=min(len(w),int(ix[-1])+2400)
            print(i,part,ph,round(len(w)/rate,2),round((b-a)/rate,2),np.sum(d),flush=True)
            rows.append((i,part,w[a:b],ph,d.flatten(),a))
print('total',sum(len(x[2]) for x in rows)/rate,flush=True)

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
    if t.endswith('都城，'): return 175
    if t.startswith(('头一句','后一句','亲王答应','接着，他')): return 1130
    if t.endswith('？'): return 1060 if rows[n+1][0]!=p else 750
    return 840 if rows[n+1][0]!=p else 385

# Short single-pass, pitch-preserving pacing adjustment, individually measured.
def adjust(w,f):
    return np.frombuffer(subprocess.check_output(['ffmpeg','-loglevel','error','-f','f32le','-ar','24000','-ac','1',
        '-i','pipe:0','-af',f'atempo={f}','-f','f32le','pipe:1'],input=w.astype('<f4').tobytes()),dtype='<f4')
target=316
tempo=round(min(1,max(.88,sum(len(x[2]) for x in rows)/rate/
                (target-.35-sum(rest(j,i,t) for j,(i,t,*_) in enumerate(rows))/1000))),5)
signal=[np.zeros(350*24)]
ms=lambda:round(sum(map(len,signal))/24)
lines=[]
cues=[]
for j,(p,t,w,ph,d,a) in enumerate(rows):
    at=ms()
    gap=rest(j,p,t)
    paced=adjust(w,tempo)
    signal.append(paced)
    end=ms()
    lines.append(dict(paragraph=p,atMs=at,endMs=end,text=t,phones=ph,gapMs=gap))
    for txt,x,y in caption_parts(t,ph,d,a,len(w)):
        cueStart=at+round((end-at)*x/len(w))
        cueEnd=at+round((end-at)*y/len(w))+(min(220,gap-55) if y==len(w) else 0)
        cues.append(dict(id='voice-%02d'%(len(cues)+1),atMs=cueStart,endMs=cueEnd,text=txt))
    signal.append(np.zeros(gap*24))
duration=ms()
assert 300000<=duration<=360000,duration
assert ''.join(c['text'] for c in cues).replace('都城，盛京','都城盛京')==''.join(pars)
assert max(len(c['text']) for c in cues)<=24
assert min(c['endMs']-c['atMs'] for c in cues)>900
# Absolute shot cuts synchronized to utterance starts; never grant the second
# place during the departure. Its private vector only controls the heading.
shots=[]
def shot(idx,key,title,zoom,image=None):
    line=lines[idx-1]
    p=line['paragraph']
    at=line['atMs'] if idx>1 else 0
    sh=dict(id=key,kind='map',sceneId='s10',title=title,atMs=at,
            beatId='meeting' if p<=7 else 'hostage')
    if image:
        sh.update(kind='closeup',image='assets/film/'+image+'.webp')
        sh.pop('beatId')
    else:
        last=shots[-1].get('camera',{}).get('to',1) if shots else 1
        sh.update(camera={'from':last,'to':zoom})
        if 8<=p<=13 or (p==14 and not line['text'].startswith('盛京') and '都城' in line['text']):
            sh['stage']='departure'
            if key=='departure':
                sh['march']={'from':'三田渡一带','to':'盛京（沈阳）','label':'北行',
                             'startMs':at+1900,'endMs':lines[idx+1]['atMs']-400}
    shots.append(sh)
shot(1,'together','父亲回去了',1.055)
shot(3,'heir','谁来继位？',1.075)
shot(6,'riddle','为什么留下继承人？',1.02)
shot(7,'refuge','汉城东南',1)
shot(11,'blue-coat','正月三十',1.05)
shot(14,'horse','蓝衣白马',1.09)
shot(17,'submission','三田渡',1.035)
shot(19,'promise','清军走后呢？',1)
shot(22,'pledge','留下两个儿子',1.07)
shot(24,'guarantee','人质',1.015)
shot(25,'departure','二月初八',1.055)
shot(27,'father','路边停马',1.075)
shot(29,'heated-room','父亲的请求',1,'warm-quilt')
shot(32,'two-requests','临别',1.035)
shot(34,'respect','两句叮嘱',1.075)
shot(36,'goodbye','珍重',1.04)
shot(39,'leave','上马',1)
shot(41,'residence','盛京',1.075)
shot(43,'waiting','等父亲来接？',1.015)
shot(45,'envoy','谁来传话？',1.07)
shot(47,'papers','等回音',1,'papers-window')
shot(49,'heir-again','被留下的继承人',1.045)
shot(52,'return-words','父亲的两句话',1.075)
shot(54,'measure','分寸',1.025)
reveal=next(c['atMs'] for c in cues if '盛京' in c['text'])
assert reveal==next(s['atMs'] for s in shots if s['id']=='residence')
assert all(x['kind']=='closeup' or x['beatId']=='meeting' or x.get('stage')=='departure'
           for x in shots if x['atMs']<reveal)
score=dict(label='父亲回去了',durationMs=duration,audioSrc='assets/guided/s10.mp3',shots=shots,cues=cues)
pcm=np.concatenate(signal)
pcm=pcm*(.82/np.max(abs(pcm)))
mp3=base/'s10.mp3'
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar','24000','-ac','1','-i','pipe:0',
                '-c:a','libmp3lame','-q:a','3',str(mp3)],input=pcm.astype('<f4').tobytes(),check=True)
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def emit(path,obj): path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
emit(base/'s10.json',score)
emit(Path('docs/campaign/s10-guided.provenance.json'),dict(
    title=score['label'],source=str(src),sourceSha256=sha(src),references='docs/campaign/s10-cues.draft.md',
    licenseNotes='docs/film/VOICE_PROVENANCE.md',model='Kokoro v1.1 zh quantized CPU',voice='zm_010',
    weights={k:sha(voice/k) for k in ('model.onnx','tokenizer.json','zm_010.bin')},
    command='PYTHONPATH=voice/lib python scripts/build-guided-s10.py voice',
    speed=speed,tempo=tempo,sampleRate=rate,audioSha256=sha(mp3),durationMs=duration,
    cueMethod='Trimmed PCM utterances, predicted token durations at punctuation, timed pauses. 盛京 begins a separate utterance.',
    residenceMs=reveal,utterances=lines))
print('duration,tempo,residence,shots,cues',duration,tempo,reveal,len(shots),len(cues))
