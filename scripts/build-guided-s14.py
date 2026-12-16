from pathlib import Path
import re,json,hashlib,runpy,sys
import numpy as np
import os
repo=Path('.') if Path('scripts/film-kokoro.py').exists() else Path('../campaign-release2')
source=Path("docs/campaign/s14-spoken.tsv")
model=Path(os.environ.get('KOKORO_DIR','../.film-tools/voice'))
cache=Path('cache')
cache.mkdir(exist_ok=True)
engine=None
rows=[]
for line in source.read_text().splitlines():
 key,say=line.split('\t')
 for s in re.findall('[^。？！]+[。？！]',say):
  fixes={}
  if '还得' in s: fixes['ㄏㄞ2/ㄉㄜ5']='ㄏㄞ2/ㄉㄟ3'
  if '出降' in s: fixes['ㄔㄨ1ㄐ阳4']='ㄔㄨ1ㄒ阳2'
  if '降清' in s: fixes['ㄐ阳4ㄑ应1']='ㄒ阳2ㄑ应1'
  if '降了清' in s: fixes['ㄐ阳4/ㄌㄜ5/ㄑ应1']='ㄒ阳2/ㄌㄜ5/ㄑ应1'
  if '投降' in s: fixes['ㄊㄡ2ㄐ阳4']='ㄊㄡ2ㄒ阳2'
  file=cache/(hashlib.sha256((s+(repr(fixes) if fixes else '')).encode()).hexdigest()+'.npy')
  if not file.exists():
   if not engine: engine=runpy.run_path(str(repo/'scripts/film-kokoro.py'))['Synth'](model)
   g2p=engine.g2p
   if fixes:
    ipa=g2p(s)[0]
    for wrong,right in fixes.items():
     ipa=ipa.replace(wrong,right)
     assert right in ipa, (s,ipa,right)
    engine.g2p=lambda _: (ipa,)
   wav,ipa,d=engine.speak(s,.96)
   engine.g2p=g2p
   np.save(file,wav.flatten())
   print(s,len(wav.flatten())/24000,ipa,flush=True)
  rows.append((key,s,np.load(file)))
print(len(rows),sum(len(w) for _,_,w in rows)/24000)
import subprocess
out=Path('chongzhen/assets/guided')
out.mkdir(parents=True,exist_ok=True)
cuts={
'open':{0:'两座城的先后',2:'两座城，两个人'}, 'zu':{0:'祖大寿守锦州',3:'援军能到吗？'},
'hong':{0:'洪承畴来援',2:'要救锦州，人到松山',5:'祖大寿还在城里',6:'从宁远到松山'},
'wait':{0:'援兵也被围',3:'两座城都在等'},
'change':{}, 'still':{0:'锦州仍守',3:'两次失守之间'},
'food':{0:'城里的粮',2:'还能等多久？',4:'援军来不了了'},
'later':{0:'洪承畴后来降清',3:'从被俘到降清'},
'question':{0:'宁远与山海关',3:'先后不能倒过来',5:'先松山，后锦州'}
}
shots=[]; cues=[]; chunks=[]; cursor=0; ordinal={}
def add(x):
 global cursor
 chunks.append(x)
 cursor+=len(x)
def gap(ms):add(np.zeros(ms*24,dtype=np.float32))
def clock():return round(cursor/24)
for i,(key,s,w) in enumerate(rows):
 stage,tag=key.split('.')
 n=ordinal.get(key,0); ordinal[key]=n+1
 active=np.flatnonzero(np.abs(w)>.004)
 a,b=active[0],active[-1]
 w=w[max(a-2400,0):b+3600]
 if not i: gap(1050)
 title=cuts.get(tag,{}).get(n)
 if tag=='change': title=({0:'崇祯十五年二月',1:'松山城破',2:'洪承畴被俘'} if stage=='songshan' else {0:'崇祯十五年三月',1:'锦州出降',4:'两个不同结局'}).get(n)
 if title:
  if tag=='change' and n==0: stage='relief' if stage=='songshan' else 'holdout'
  beat={'overview':'songshan','relief':'songshan','songshan':'songshan','holdout':'songshan','jinzhou':'jinzhou','recap':'jinzhou'}[stage]
  shots.append(dict(id=key+('.'+str(n+1) if n else ''),sceneId='s14',beatId=beat,atMs=clock() if i else 0,stage=stage,kind='map',title=title))
 start=clock()
 add(w)
 cues.append(dict(id=f'{key}:{n+1}',text=s,atMs=start,endMs=clock()))
 next_key=rows[i+1][0] if i+1<len(rows) else None
 gap(1080 if key!=next_key else (870 if s.endswith('？') else 530))
gap(1800)
master=np.concatenate(chunks)
print('duration',clock())
score=dict(id='s14',title='两座城的先后',audio='assets/guided/s14.mp3',durationMs=clock(),shots=shots,cues=cues)
(out/'s14.json').write_text(json.dumps(score,ensure_ascii=False,indent=2)+'\n')
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ac','1','-ar','24000','-i','pipe:0','-codec:a','libmp3lame','-b:a','64k',str(out/'s14.mp3')],input=np.asarray(master*0.87/np.max(abs(master)),dtype='<f4').tobytes(),check=True)
