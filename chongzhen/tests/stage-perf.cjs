/* Serve repo root, install Playwright, optionally set BASE_URL and CHROMIUM_PATH. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try{
  const c=await b.newContext({viewport:{width:1440,height:960},deviceScaleFactor:1,reducedMotion:'reduce'});
  const p=await c.newPage();
  await p.addInitScript(()=>{
   const m=window.__stagePerf={raf:0,renders:0,planes:0,tubes:0,firstRender:null};
   const raf=window.requestAnimationFrame.bind(window);
   window.requestAnimationFrame=fn=>raf(t=>{m.raf++;return fn(t);});
  });
  await p.route('**/chongzhen/assets/three.min.js',async route=>{
   const response=await route.fetch();
   await route.fulfill({response,body:(await response.text())+`
;(()=>{
 const m=window.__stagePerf,T=window.THREE;
 for(const [key,count] of [['PlaneGeometry','planes'],['TubeGeometry','tubes']]){
  const Base=T[key];T[key]=class extends Base{constructor(...args){super(...args);m[count]++;}};
 }
 const Base=T.WebGLRenderer;
 T.WebGLRenderer=class extends Base{constructor(...args){
  super(...args);const render=this.render.bind(this);
  this.render=(...xs)=>{const value=render(...xs);m.renders++;m.firstRender??=performance.now();return value;};
 }};
})();`});
  });
  const url=new URL('/chongzhen/',process.env.BASE_URL||'http://127.0.0.1:8000').href;
  await p.goto(url,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>__stagePerf.firstRender!==null,{},{timeout:25000});
  const cold=await p.evaluate(()=>({firstWebGLRenderMs:Math.round(__stagePerf.firstRender),terrainBytes:performance.getEntriesByType('resource').filter(r=>/\/assets\/(?:elevation\.(?:png|webp)|relief\.jpg)$/.test(r.name)).reduce((n,r)=>n+r.encodedBodySize,0)}));
  await p.locator('#timeline [data-index="3"]').click();
  await p.locator('#hongtaijiLens').click();
  await p.waitForTimeout(500);
  const counters=()=>p.evaluate(()=>({...__stagePerf}));
  const before=await counters(), idleStart=Date.now();
  await p.waitForTimeout(1000);
  const after=await counters();
  const idle={ms:Date.now()-idleStart,raf:after.raf-before.raf,renders:after.renders-before.renders};
  const scope=await p.evaluate(async()=>{
   const v=document.getElementById('mapViewport'),btn=document.getElementById('theaterView'),m=__stagePerf;
   const orig={...m},handlers=[];
   let added=0,detail=0;
   const stage=document.getElementById('markers');
   const markers=[...stage.querySelectorAll('.marker')];
   new MutationObserver(rs=>rs.forEach(r=>added+=[...r.addedNodes].filter(n=>n.matches?.('.marker')).length)).observe(stage,{childList:true});
   new MutationObserver(rs=>rs.forEach(r=>detail+=[...r.addedNodes].length)).observe(document.getElementById('personDetail'),{childList:true});
   for(let i=0;i<12;i++){
    const t=performance.now();btn.click();handlers.push(performance.now()-t);
    await new Promise(r=>setTimeout(r,150));
   }
   handlers.sort((a,b)=>a-b);
   return {markerAdds:added,detailAdds:detail,original:markers.length,retained:markers.filter(n=>n.isConnected).length,switches:handlers.length,handlerMedianMs:handlers[Math.floor(handlers.length/2)],handlerMaxMs:handlers.at(-1),planes:m.planes-orig.planes,tubes:m.tubes-orig.tubes,renders:m.renders-orig.renders,sceneId:v.dataset.sceneId,following:v.dataset.following};
  });
  assert.equal(scope.sceneId,'s04');assert.equal(scope.following,'hongtaiji');
  console.log(JSON.stringify({cold,idle,scope},null,2));
  assert.ok(scope.original>0);
  assert.equal(scope.retained,scope.original,'camera changes preserve marker identity');
  assert.equal(scope.markerAdds,0,'no new markers when changing scale');
  assert.equal(scope.detailAdds,0,'camera changes must not recreate the detail card');
  assert.equal(scope.planes+scope.tubes,0,'camera changes reuse overlay geometry');
  assert.equal(idle.raf+idle.renders,0,'idle should schedule neither frames nor draws');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
