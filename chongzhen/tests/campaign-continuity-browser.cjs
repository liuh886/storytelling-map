/* Independent source-preview gate. Run against repo root, not dist; release
   continuity and actual campaign choice/save tests are separate gates.
   BASE_URL=http://127.0.0.1:8000 CHROMIUM_PATH=... node this-file.cjs */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=(process.env.BASE_URL||'http://127.0.0.1:8000').replace(/\/$/,'');
async function check(browser,width,height,flat) {
  const p=await browser.newPage({viewport:{width,height},hasTouch:width<500,isMobile:width<500});
  const documents=[], errors=[];
  p.on('request',r=>{if(r.resourceType()==='document')documents.push(new URL(r.url()).pathname);});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(forceFlat=>{
    if(window!==top)return;
    if(forceFlat){
      const get=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
        return type.startsWith('webgl')?null:get.call(this,type,...args);
      };
    }
    // Sampling textContent after load misses raw summary -> replacement writes.
    const history=window.auditWrites=[];
    new MutationObserver(records=>{
      for(const r of records){
        const element=r.target.nodeType===1?r.target:r.target.parentElement;
        if(!element?.closest('body')||element.closest('script,style'))continue;
        if(r.oldValue)history.push(r.oldValue);
        for(const n of r.addedNodes)history.push(n.textContent);
        if(r.type==='attributes')history.push(element.getAttribute(r.attributeName));
      }
    }).observe(document,{subtree:true,childList:true,characterData:true,characterDataOldValue:true,
      attributes:true,attributeOldValue:true,attributeFilter:['aria-label','title','alt']});
  },flat);
  await p.clock.install({time:new Date('2026-01-01T00:00:00Z')});
  await p.clock.pauseAt(new Date('2026-01-01T00:00:02Z'));
  await p.goto(root+'/chongzhen/?director=1&scene=s14');
  await p.waitForFunction(mode=>{
    const m=document.getElementById('mapViewport');
    return m.dataset.mapMode===mode&&!m.dataset.interrupted;
  },flat?'flat':'three',{polling:50,timeout:45000});
  const click=selector=>p.locator(selector).evaluate(el=>el.click());
  const tick=ms=>p.clock.fastForward(ms);
  const audit=async(beat,expected,forbidden)=>{
    const s=await p.evaluate(()=>{
      const m=document.getElementById('mapViewport');
      const surface=document.querySelector('#terrainCanvas canvas')||document.getElementById('flatSurface');
      window.auditSurface??=surface;window.auditMap??=m;
      return {beat:m.dataset.beatId,playing:m.dataset.playing,same:surface===auditSurface&&m===auditMap,
        leaked:window.auditWrites.join('\n'),iframe:document.querySelectorAll('iframe').length,
        labels:[...document.querySelectorAll('.marker.place:not([hidden])')].map(n=>n.textContent),
        overprint:[...document.querySelectorAll('#timeline button')].filter(b=>{
          const range=document.createRange();range.selectNodeContents(b);
          const a=range.getBoundingClientRect(),r=b.getBoundingClientRect();
          return a.left<r.left-1||a.right>r.right+1;
        }).map(b=>b.textContent)};
    });
    assert.equal(s.beat,beat);assert.equal(s.playing,'false');assert.equal(s.same,true);
    assert.equal(s.iframe,0);assert.deepEqual(s.overprint,[],width+'px timeline text escapes buttons');
    assert.deepEqual(s.labels,expected);
    if(forbidden)assert.doesNotMatch(s.leaked,forbidden);
  };
  const songshan=()=>audit('songshan',['松山一带'],/祖大寿最终降清|祖大寿此前守锦州|锦州随后出降/);
  const before=()=>audit('before',['明·北京','大顺·西安','明·南京留都'],/北京失守|大顺·北京|自缢身亡/);
  await tick(50);await songshan();
  await click('#directorPlay');await tick(1000);await click('#evidencePanel>summary');
  await p.waitForFunction(()=>document.getElementById('mapViewport').dataset.interrupted.includes('overlay'),null,{polling:50});
  await p.keyboard.press('ArrowRight');await click('#directorNext');await tick(7000);await songshan();
  await click('#evidencePanel>summary');
  await p.waitForFunction(()=>!document.getElementById('mapViewport').dataset.interrupted,null,{polling:50});
  await tick(7000);await songshan();
  await click('#directorPlay');await tick(4199);
  assert.equal(await p.locator('#mapViewport').getAttribute('data-beat-id'),'songshan');
  await tick(1);await tick(50);await audit('jinzhou',['锦州','松山一带']);
  await p.evaluate(()=>window.auditWrites.length=0);
  await click('#directorPrev');await tick(50);await songshan();
  for(let i=0;i<5;i++)await p.keyboard.press('ArrowRight');
  await tick(50);await before();
  await click('#directorPlay');await tick(600);await click('#zoomIn');await tick(3000);await before();
  await click('#directorPlay');await tick(999);
  assert.equal(await p.locator('#mapViewport').getAttribute('data-beat-id'),'before');
  await tick(1);await tick(50);await audit('after',['大顺·北京','大顺·西安','明·南京留都']);
  assert.deepEqual(documents,['/chongzhen/']);assert.deepEqual(errors,[]);
  console.log('PASS continuity:',width,flat?'2D':'WebGL','no secondary document, timeline fit, disclosure & interrupted cues');
  await p.close();
}
(async()=>{
  const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{for(const args of [[320,568,true],[390,844,true],[1280,720,false]])await check(b,...args);}
  finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
