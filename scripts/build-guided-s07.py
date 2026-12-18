from pathlib import Path
import re,json,hashlib,runpy,sys
import numpy as np
import os
repo=Path('.') if Path('scripts/film-kokoro.py').exists() else Path('../campaign-integrated')
source=repo/'docs/campaign/s07-spoken.draft.tsv'
model=Path(os.environ.get('KOKORO_DIR','../.film-tools/voice'))
cache=Path('cache')
cache.mkdir(exist_ok=True)
engine=None
rows=[]
for line in source.read_text().splitlines():
 key,say,_=line.split('\t')
 for s in re.findall('[^。？！]+[。？！]',say):
  file=cache/(hashlib.sha256((s+('dei3' if '还得' in s else '')).encode()).hexdigest()+'.npy')
  if not file.exists():
   if not engine: engine=runpy.run_path(str(repo/'scripts/film-kokoro.py'))['Synth'](model)
   # 还得进货 / 还得坐下来谈: modal děi, not particle de.
   g2p=engine.g2p
   if '还得' in s:
    ipa=g2p(s)[0].replace('ㄏㄞ2/ㄉㄜ5','ㄏㄞ2/ㄉㄟ3')
    assert 'ㄉㄟ3' in ipa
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
# Row, zero-based sentence index, semantic stage, title, optional prop.
cuts={
 'address':{0:('north','一封问安信','window'),2:('north','孔有德与耿仲明')},
 'answer':{0:('north','收信人是谁？','window'),2:('north','两年前')},
 'origin':{0:('north','辽东旧部'),2:('north','隔海相望')},
 'mutiny':{0:('north','崇祯四年'),3:('north','城里与城外')},
 'hunger':{0:('north','谁围了谁？'),2:('north','半年以后')},
 'departure':{0:('departure','离开登州'),2:('departure','投书归降')},
 'grain':{0:('departure','后金接纳'),1:('departure','问安谢恩','crease')},
 'wait':{0:('departure','为何不亲自来？','crease'),3:('departure','谁在发粮？')},
 'coast':{0:('break','同一年，福建沿海')},
 'zheng':{0:('trade','郑芝龙'),3:('trade','生意上的老相识')},
 'trade':{0:('trade','转手生意','negative'),3:('trade','到哪儿进货？')},
 'dispute':{0:('trade','通商之争'),2:('xiamen','厦门的冲突')},
 'bay':{0:('bay','料罗湾')},
 'market':{0:('trade','仗打完了'),1:('base','海峡另一边'),3:('base','据点与货源')},
 'terms':{0:('base','三名商人'),3:('base','胜负之外')},
 'emperor':{0:('recap','南北两处消息'),1:('recap','登州旧将'),2:('recap','福建海商'),3:('recap','朝廷靠谁？')}
}
shots=[]; cues=[]; chunks=[]; cursor=0; ordinal={}
def add(x):
 global cursor
 chunks.append(x)
 cursor+=len(x)
def gap(ms):add(np.zeros(ms*24,dtype=np.float32))
def clock():return round(cursor/24)
for i,(key,s,w) in enumerate(rows):
 beat,tag=key.split('.')
 n=ordinal.get(key,0)
 ordinal[key]=n+1
 # Retain quiet consonants and trim only long model pads.
 active=np.flatnonzero(np.abs(w)>.004)
 a,b=active[0],active[-1]
 w=w[max(a-2400,0):b+3600]
 if n in cuts[tag]:
  stage,title,*prop=cuts[tag][n]
  kind='chapter' if stage in ('break','recap') else ('closeup' if prop else 'map')
  shot=dict(id=key+('.'+str(n+1) if n else ''),sceneId='s07',beatId=('liaoluo' if key=='dayuan.market' and n==0 else beat),atMs=clock(),stage=stage,kind=kind,title=title)
  if prop:shot['image']='assets/film/papers-'+prop[0]+'.webp'
  if kind=='map':
   focus=dict(north='dengzhou',departure='dengzhou',xiamen='xiamen',bay='liaoluo',base='dayuan').get(stage)
   if focus:shot['focusPlace']=focus
  if kind!='chapter':
   shot['camera']={'from':1,'to':1.07} if len(shots)%2==0 else {'from':1.07,'to':1}
  shots.append(shot)
  if n==0:gap(1100 if stage in ('break','recap') or not i else 420)
 start=clock()
 add(w)
 cues.append(dict(id=f'{key}:{n+1}',text=s,atMs=start,endMs=clock()))
 next_key=rows[i+1][0] if i+1<len(rows) else None
 gap(930 if key!=next_key else (870 if s.endswith('？') else 520))
gap(1500)
master=np.concatenate(chunks)
print('duration',clock())
score=dict(id='s07',title='谁替崇祯管这片海？',audio='assets/guided/s07.mp3',durationMs=clock(),shots=shots,cues=cues)
(out/'s07.json').write_text(json.dumps(score,ensure_ascii=False,indent=2)+'\n')
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ac','1','-ar','24000','-i','pipe:0','-codec:a','libmp3lame','-b:a','64k',str(out/'s07.mp3')],input=np.asarray(master*0.87/np.max(abs(master)),dtype='<f4').tobytes(),check=True)
