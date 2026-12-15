/* Serve the repository root (not dist), e.g. python -m http.server 8000.
   BASE_URL=http://127.0.0.1:8000 CHROMIUM_PATH=... node chongzhen/tests/atlas-full-score-browser.cjs
   This gate checks the editorial preview; it is not historical or human sign-off. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=(process.env.BASE_URL||'http://127.0.0.1:8000').replace(/\/$/,'')+'/chongzhen/';
const order=['s01','s02','s03','s04','s05','s06','s07','s08','s09','s10',
  's11','s12','s12b','s13','s14','s15','s16','s17','s18','s19'];
const claimScenes=new Set(['s07','s10','s14','s19']);
const before=['明·北京','大顺·西安','明·南京留都'];
const after=['大顺·北京',...before.slice(1)];
const readFrame=()=>{
  const $=id=>document.getElementById(id);
  const viewport=$('mapViewport'), boundary=viewport.getBoundingClientRect();
  const issues=[], labels=[], cards=[...document.querySelectorAll('.evidence-card')].map(n=>n.dataset.claim);
  const reserved=[...viewport.querySelectorAll('.north,.map-tools,.map-footer,.map-legend')].map(n=>[n.className,n.getBoundingClientRect()]);
  const visible=n=>n.checkVisibility({opacityProperty:true,visibilityProperty:true});
  for(const n of document.querySelectorAll('.marker.place')) {
    const name=n.textContent, rect=n.getBoundingClientRect();
    if(!visible(n)||!rect.width||!rect.height){issues.push('hidden anchor: '+name);continue;}
    labels.push(name);
    if(rect.left<boundary.left-1||rect.right>boundary.right+1||rect.top<boundary.top-1||rect.bottom>boundary.bottom+1)
      issues.push('clipped anchor: '+name);
    for(const [other,b] of reserved)if(b.width&&b.height&&rect.left<b.right&&rect.right>b.left&&rect.top<b.bottom&&rect.bottom>b.top)
      issues.push('overlap: '+name+' / '+other);
    reserved.push([name,rect]);
  }
  for(const id of ['sceneTitle','sceneSummary','previewBadge','directorControls']){
    if(!visible($(id)))issues.push('missing '+id);
  }
  if(document.documentElement.scrollWidth>innerWidth+1)issues.push('horizontal page overflow');
  const current=document.querySelector('#timeline button[aria-current="step"]');
  return {
    scene:viewport.dataset.sceneId,beat:viewport.dataset.beatId,
    index:Number(viewport.dataset.beatIndex),selected:current?.dataset.index,
    title:$('sceneTitle').textContent.trim(),caption:$('sceneSummary').textContent.trim(),
    badge:$('previewBadge').textContent.trim(),playing:viewport.dataset.playing,
    labels,cards,issues,prev:$('directorPrev').disabled,next:$('directorNext').disabled
  };
};
async function run(browser,width,height,flat) {
  const p=await browser.newPage({viewport:{width,height},hasTouch:width<500,isMobile:width<500,reducedMotion:'reduce'});
  const errors=[],docs=[];
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',req=>{if(req.resourceType()==='document')docs.push(new URL(req.url()).pathname);});
  if(flat)await p.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type.startsWith('webgl')?null:get.call(this,type,...args);
    };
  });
  try {
    await p.goto(root+'?director=1');
    await p.waitForFunction(mode=>{
      const {mapMode,interrupted}=document.getElementById('mapViewport').dataset;
      return mapMode===mode&&!interrupted;
    },flat?'flat':'three',{polling:50,timeout:45000});
    // Use raw editorial inputs to detect omissions in the compiler, renderer or layout.
    // The known order and independent checks below prevent missing scenes scoring a pass.
    const raw=await p.evaluate(async()=>{
      const {score}=await import('./atlas-director-score.js');
      return score.scenes;
    });
    const byId=new Map(raw.map(s=>[s.id,s]));
    assert.deepEqual(raw.map(s=>s.id).sort(),order.slice().sort(),'exact 20-scene score required');
    assert.equal(await p.locator('#timeline button').count(),20);
    assert.equal(await p.locator('iframe').count(),0);
    await p.evaluate(()=>document.fonts.ready);
    const actions=async selector=>{
      await p.locator(selector).evaluate(n=>{
        if(n.disabled||n.closest('[inert]'))throw Error('blocked '+n.id);
        n.click();
      });
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    };
    const seen=new Set(),trace=[],issues=[];
    for(const [i,id] of order.entries()){
      const {beats}=byId.get(id);
      assert.ok(beats.length>=2,id+' needs at least two beats');
      assert.equal(new Set(beats.map(b=>b.id)).size,beats.length,id+' duplicate beat ID');
      await actions('#timeline button[data-index="'+i+'"]');
      const captions=new Set(), frames=[];
      for(const [j,beat] of beats.entries()){
        if(j)await actions('#directorNext');
        const frame=await p.evaluate(readFrame);
        const where=[width,flat?'flat':'WebGL',id,beat.id].join(' / ');
        assert.deepEqual([frame.scene,frame.beat,frame.index,frame.selected],[id,beat.id,j,String(i)],where);
        assert.deepEqual([frame.prev,frame.next,frame.playing],[j===0,j===beats.length-1,'false'],where);
        assert.ok(frame.title && frame.caption,where+' empty title/caption');
        assert.doesNotMatch(frame.title+frame.caption,/地理底图|本幕尚未编排|仅供查看地形/,where);
        assert.ok(!captions.has(frame.caption),where+' repeated caption');
        captions.add(frame.caption);
        const reviewed=claimScenes.has(id)&&beat.caption.source!=='editorial-interlude';
        assert.equal(frame.badge,reviewed?'分镜预演':'编排稿 · 待核',where);
        if(!reviewed){
          assert.deepEqual(frame.cards,[],where+' unapproved evidence cards');
          assert.equal(frame.caption,beat.caption.text.trim(),where+' editorial copy');
        }
        for(const claim of frame.cards)seen.add(claim);
        if(id==='s19'){
          assert.deepEqual(frame.labels,j===0?before:after,where);
          assert.deepEqual(frame.cards,j===0?[]:['beijing-shun','xian-founded','nanjing-ming'],where);
        }else{
          const expected=beat.emphasis.places;
          assert.ok(expected.length>=1,where+' has no designated anchor');
          if(JSON.stringify(frame.labels.slice().sort())!==JSON.stringify(expected.slice().sort()))
            issues.push(where+': expected '+expected.join(', ')+'; saw '+frame.labels.join(', '));
        }
        for(const issue of frame.issues)issues.push(where+': '+issue);
        frames.push(frame);
        trace.push([frame.scene,frame.beat,frame.title,frame.caption,frame.badge,frame.labels,frame.cards]);
      }
      // Return to the immediately previous beat: neither future labels, later
      // disclosures nor stale card permissions should survive the rewind.
      await actions('#directorPrev');
      assert.deepEqual(await p.evaluate(readFrame),frames.at(-2),id+' rewind');
    }
    const overflowing=await p.locator('#timeline button').evaluateAll(nodes=>nodes.filter(n=>{
      const range=document.createRange();range.selectNodeContents(n);
      const a=range.getBoundingClientRect(),b=n.getBoundingClientRect();
      return a.left<b.left-1||a.right>b.right+1;
    }).map(n=>n.textContent));
    assert.deepEqual(overflowing,[],width+' timeline overprint');
    assert.deepEqual(issues,[],width+' layout problems: '+issues.join('; '));
    assert.equal(seen.size,12);
    assert.equal(docs.length,1,'secondary document requested: '+docs.join(', '));
    assert.deepEqual(errors,[]);
    console.log('PASS',width,flat?'2D':'WebGL',order.length,'scenes',trace.length,'beats; all anchors, editorial separation, 12 cards, rewind');
    return trace;
  }finally{await p.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const mobile=await run(browser,390,844,true);
    const desktop=await run(browser,1280,720,false);
    assert.deepEqual(mobile,desktop,'flat and 3D must agree on every publication');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
