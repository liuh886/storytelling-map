"""Build --film-preview, then run against dist served at BASE_URL (default http://127.0.0.1:8000).
Requires Playwright Python + CHROMIUM_PATH. Optional QA_OUT saves still frames.
Set QA_REQUIRE_AUDIO=1 to cross the S10 gates and terminal state via actual audio.
Device emulation and software rendering are not human or physical-device acceptance.
"""
from playwright.sync_api import sync_playwright
import json,os,sys
url=os.getenv('BASE_URL','http://127.0.0.1:8000')+'/chongzhen/?'
def get(browser,w,film=False):
 p=browser.new_page(viewport={'width':w,'height':720 if w>=1000 else (844 if w==390 else 640)},is_mobile=w<1000,has_touch=w<1000,reduced_motion='reduce' if w==320 else 'no-preference')
 p.set_default_timeout(12000)
 p.faults=[]; p.on('pageerror',lambda err:p.faults.append(str(err)))
 p.add_init_script("""window.qaWrites=[]; for(const k of ['setItem','removeItem','clear']) {const f=Storage.prototype[k];Storage.prototype[k]=function(...a){window.qaWrites.push([k,...a]);return f.apply(this,a)}}""")
 if w<1000:p.add_init_script("""const old=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...args){return t.includes('webgl')? null : old.call(this,t,...args)}""")
 p.goto(url+((film if isinstance(film,str) else 'film=1') if film else 'director=1'))
 p.wait_for_function("mapViewport.dataset.mapMode=== '"+('flat' if w<1000 else 'three')+"' && !mapViewport.dataset.interrupted")
 return p
def state(p):
 return p.evaluate("""()=>({v:{...mapViewport.dataset},labels:[...document.querySelectorAll('.marker.place')].map(e=>[e.textContent,e.className,e.style.transform]),claims:[...document.querySelectorAll('.evidence-card')].map(e=>e.dataset.claim),width:document.documentElement.scrollWidth,caption:sceneSummary.textContent,writes:qaWrites.length})""")
def browser(pw):
 return pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'])

from pathlib import Path

out=Path(os.getenv('QA_OUT','.')); out.mkdir(exist_ok=True)
def test(b,w):
 p=get(b,w,True)
 p.wait_for_function('!!window.AtlasFilmPreview')
 s=p.evaluate("()=>({shots:(window.AtlasFilmScores?.s19??window.AtlasFilmScore).shots,duration:(window.AtlasFilmScores?.s19??window.AtlasFilmScore).durationMs,cues:(window.AtlasFilmScores?.s19??window.AtlasFilmScore).cues})")
 shots=s['shots']; D=s['duration']; starts=[x['atMs'] for x in shots]
 assert {'map','closeup'} <= set(x['kind'] for x in shots),shots
 assert shots[-1]['kind']=='map'
 print(w,'shots',len(shots),'duration',D,flush=True)
 assert p.locator('#filmPlay').is_visible() and p.locator('#filmSeek').is_visible()
 for sel in ['#filmPlay','#filmSeek']:
  r=p.locator(sel).bounding_box()
  assert r['x']>=-1 and r['x']+r['width']<=w+1 and r['y']+r['height']<=p.viewport_size['height']+1,(sel,r)
 p.locator('#filmPlay').click()
 p.wait_for_function('Number(filmSeek.value)>100')
 p.locator('#filmPlay').click()
 x=p.locator('#filmSeek').input_value();p.wait_for_timeout(250);assert x==p.locator('#filmSeek').input_value()
 def seek(t):
  p.evaluate('t=>{AtlasFilmPreview.seek(t)}',t)
  p.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))')
  v=state(p)
  v.update(p.evaluate("""()=>({kind:filmCut.dataset.kind,cue:filmCaption.textContent,markers:Array.from(document.querySelectorAll('.marker.hub'),n=>[n.textContent,n.style.left,n.style.top,n.style.getPropertyValue('--side')]),ms:Number(filmSeek.value)})"""))
  assert v['width']<=w+1 and v['writes']==0,(t,v)
  expected=next(x for x in reversed(shots) if x['atMs']<=t)
  assert v['kind']==expected['kind'],(t,v,expected)
  if expected['kind']!='map':
   assert not v['claims'] and not v['markers'],(t,v)
   if expected['kind']=='closeup':assert '演绎' in p.locator('#filmCut').inner_text()
  assert v['cue']==next((c['text'] for c in s['cues'] if c['atMs']<=t<c['endMs']),''),(t,v)
  assert abs(v['ms']-t)<=1
  if expected['kind']=='map' and expected['sceneId']=='s19':
   after=expected['beatId']=='after'
   assert [m[0] for m in v['markers']]==[('大顺' if after else '明')+'·北京','大顺·西安','明·南京留都'],(t,v)
   assert set(v['claims'])==({'beijing-shun','xian-founded','nanjing-ming'} if after else set()),(t,v)
  if expected['kind']=='closeup' and t==expected['atMs']:
   assert p.locator('#filmCut img').evaluate("async im=>{try{await im.decode();return im.naturalWidth>0}catch{return false}}"),(w,t,expected.get('image'))
  assert v['v'].get('playing')!='true'
  return v
 frames={}
 for t in sorted({max(0,t+d) for t in starts for d in [-1,0]}|{D}):
  frames[t]=seek(t)
  if os.getenv('QA_OUT') and t in starts and len(starts)<=20:p.screenshot(path=str(out/f'film-{w}-{t}.png'))
 p.wait_for_timeout(200);assert frames[D]==seek(D)
 for t in reversed(starts):
  sample=seek(t);assert frames[t]==sample,(t,frames[t],sample)
 assert p.evaluate("qaWrites.length")==0 and not p.faults,p.faults
 print('PASS',w,flush=True);p.close()

def campaign(b,w):
 p=get(b,w)
 assert not p.locator('#filmPlay').count()
 assert not p.locator('#directorFilm').is_visible()
 p.locator('#timeline button').last.click()
 before=state(p);p.locator('#directorNext').click();after=state(p)
 assert p.locator('#directorFilm').get_attribute('href')=='./?film=s19'
 assert before['v']['beatId']=='before' and after['v']['beatId']=='after'
 assert not before['claims'] and len(after['claims'])==3
 assert before['labels'][1:]==after['labels'][1:] and not p.faults,p.faults
 p.close()
def march(b,w):
 p=get(b,w,'film=s10')
 p.wait_for_function('!!window.AtlasFilmPreview')
 score=p.evaluate("AtlasFilmScores.s10"); shots=score['shots']
 assert score['durationMs']==332000
 motion=next(s for s in shots if s.get('march')); m=motion['march']
 a,z=m['startMs'],m['endMs']
 assert motion['atMs']==132000 and a>=132000 and z<206000
 def read(t):
  p.evaluate("t=>AtlasFilmPreview.seek(t)",t)
  return p.evaluate("""()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const path=filmMarch.querySelector('path');
    resolve({kind:filmCut.dataset.kind, shot:filmCut.dataset.shot,
      display:getComputedStyle(filmMarch).display, path:path.getAttribute('d'),
      head:filmMarch.querySelector('g').getAttribute('transform'),
      slug:filmSlug.textContent,note:filmNote.textContent,cut:filmCut.textContent,
      markers:[...document.querySelectorAll('.marker.place')].map(n=>n.textContent),
      claims:[...document.querySelectorAll('.evidence-card')].map(n=>n.dataset.claim),
      cue:filmCaption.textContent,writes:qaWrites.length,width:document.documentElement.scrollWidth});
  })))""")
 def check(t):
  v=read(t)
  expected=next(s for s in reversed(shots) if s['atMs']<=t)
  assert v['kind']==expected['kind'] and v['shot']==expected['id'],(w,t,v)
  assert v['width']<=w+1 and v['writes']==0,(w,t,v)
  if t<206000 or expected['kind']!='map':
   assert not any('盛京' in n for n in v['markers']),(w,t,v)
   assert 'sohyeon-hostage' not in v['claims'],(w,t,v)
  if expected['kind']!='map':
   assert not v['claims'] and not v['markers'],(w,t,v)
   if expected['kind']=='closeup':
    assert '演绎' in v['cut'],(w,t,v)
    if t==expected['atMs']:
     assert p.locator('#filmCut img').evaluate("async im=>{try{await im.decode();return im.naturalWidth>0}catch{return false}}"),(w,t,expected.get('image'))
  assert v['cue']==next((c['text'] for c in score['cues'] if c['atMs']<=t<c['endMs']),''),(w,t,v)
  return v
 starts=[s['atMs'] for s in shots]
 frames={t:check(t) for t in sorted({max(0,t+d) for t in starts for d in [-1,0]}|{332000})}
 for t in reversed(starts):
  v=check(t);assert v==frames[t],(w,t,v,frames[t])
 assert 'sohyeon-hostage' in frames[206000]['claims'] and any('盛京' in n for n in frames[206000]['markers']),frames[206000]
 assert all(frames[t][k] is None for t in [131999,206000] for k in ['path','head'])
 ticks=[a+(z-a)*i/4 for i in range(5)]; samples=[check(t) for t in ticks]
 if w==320:
  heads={s['head'] for s in samples}
  assert len(heads)<=2,(w,samples)
  assert any('概示' in (s['slug']+s['note']) for s in samples),(w,samples)
 else:
  assert len({s['head'] for s in samples})==5,(w,samples)
 for s in samples:
  if not s['head']:
   assert not s['path'] and s['display']=='none',(w,s)
   continue
  assert s['display']!='none' and s['head']=='translate('+s['path'].split('L')[-1].strip('M ')+')',(w,s)
 assert check(ticks[2])==samples[2]
 assert check(131999)==frames[131999] and not p.faults,p.faults
 if os.getenv('QA_OUT'):
  for t in [131999,136000,158000,205999,206000,331999]:
   check(t)
   p.screenshot(path=str(out/f's10-{w}-{t}.png'))
 if os.getenv('QA_REQUIRE_AUDIO'):
  for anchor,landmark,want in [(131250,132000,False),(205250,206000,True)]:
   check(anchor)
   p.locator('#filmPlay').click()
   p.wait_for_function("t=>{const s=AtlasFilmPreview.getState();return s.playing&&!s.silent&&s.ms>=t}",arg=landmark)
   p.locator('#filmPlay').click()
   actual=state(p)
   assert any('盛京' in node[0] for node in actual['labels'])==want,(w,actual)
   assert ('sohyeon-hostage' in actual['claims'])==want,(w,actual)
  check(331500)
  p.locator('#filmPlay').click()
  p.wait_for_function("AtlasFilmPreview.getState().status==='ended' && filmSeek.value==='332000'")
 print('S10 full PASS',w,flush=True)
 p.close()

def two_cities(b,w):
 p=get(b,w,'film=s14')
 p.wait_for_function('!!window.AtlasFilmPreview')
 s=p.evaluate("AtlasFilmScores.s14")
 assert s['durationMs']==332000 and s['audioSrc'].endswith('s14.mp3')
 def verify(t,fixed=True):
  if fixed:p.evaluate("t=>AtlasFilmPreview.seek(t)",t)
  v=p.evaluate("""()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const nodes=[...document.querySelectorAll('.marker.hub')];
    resolve({kind:filmCut.dataset.kind,shot:filmCut.dataset.shot,beat:mapViewport.dataset.beatId,
      city:nodes.map(n=>[n.textContent,n.style.left,n.style.top,n.style.getPropertyValue('--side'),
        n.classList.contains('moment-pin'),!n.hidden,n.getBoundingClientRect().left,n.getBoundingClientRect().right]),
      cards:[...document.querySelectorAll('.evidence-card')].map(n=>n.dataset.claim),
      cue:filmCaption.textContent,note:filmNote.textContent,cut:filmCut.textContent,
      width:document.documentElement.scrollWidth,scale:mapViewport.dataset.mapScale,
      camera:mapViewport.dataset.cameraScope,writes:qaWrites.length});
  })))""")
  shot=next(shot for shot in reversed(s['shots']) if shot['atMs']<=t)
  assert v['kind']==shot['kind'] and v['shot']==shot['id'],(w,t,v)
  assert v['width']<=w+1 and v['writes']==0,(w,t,v)
  if fixed:assert v['cue']==next((c['text'] for c in s['cues'] if c['atMs']<=t<c['endMs']),''),(w,t,v)
  if shot['kind']=='map':
   phase=0 if t<98000 else 1 if t<214000 else 2
   labels=[('松山一带' if phase==0 else '松山一带 · 已失守'),('锦州' if phase<2 else '锦州 · 已出降')]
   assert [n[0] for n in v['city']]==labels,(w,t,v)
   assert [n[4] for n in v['city']]==[phase>=1,phase==2],(w,t,v)
   assert all(n[5] and n[6]>=0 and n[7]<=w for n in v['city']),(w,t,v)
   assert v['cards']==[[],['hong-songshan'],['zu-jinzhou']][phase],(w,t,v)
   assert v['note']==['','松山一带：洪承畴被俘','锦州：祖大寿出降'][phase],(w,t,v)
  else:
   assert not v['city'] and not v['cards'] and not v['note'],(w,t,v)
   if shot['kind']=='closeup':
    assert '演绎' in v['cut'] and p.locator('#filmCut img').evaluate("async im=>{try{await im.decode();return im.naturalWidth>0}catch{return false}}"),(w,t,v)
  return v
 stamps=[shot['atMs'] for shot in s['shots']]
 frames={t:verify(t) for t in sorted({max(0,t+d) for t in stamps for d in [-1,0]}|{332000})}
 for t in reversed(stamps):
  after=verify(t);assert after==frames[t],(w,t,after,frames[t])
 for t in (98000,214000):
  lhs,rhs=frames[t-1],frames[t]
  assert [a[1:3] for a in lhs['city']]==[a[1:3] for a in rhs['city']],(w,t,lhs,rhs)
  assert [lhs['scale'],lhs['camera']]==[rhs['scale'],rhs['camera']],(w,t,lhs,rhs)
  unchanged=1 if t==98000 else 0
  assert lhs['city'][unchanged]==rhs['city'][unchanged],(w,t,lhs,rhs)
  if os.getenv('QA_REQUIRE_AUDIO'):
   verify(t-500);p.locator('#filmPlay').click()
   p.wait_for_function("t=>{const s=AtlasFilmPreview.getState();return s.playing&&!s.silent&&s.ms>=t}",arg=t)
   p.locator('#filmPlay').click()
   verify(int(p.evaluate("AtlasFilmPreview.getState().ms")),fixed=False)
 assert not p.faults,p.faults
 if os.getenv('QA_OUT'):
  for t in [97999,98000,135000,213999,214000]:
   verify(t);p.screenshot(path=str(out/f's14-{w}-{t}.png'))
 p.close()
 print('S14 full PASS',w,flush=True)

with sync_playwright() as pw:
 b=browser(pw)
 for w in (390,320,1280):
  campaign(b,w);test(b,w);march(b,w);two_cities(b,w)
