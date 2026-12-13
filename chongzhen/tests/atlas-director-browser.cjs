/* Serve the repository root (not dist). Source-only gated director smoke.
   BASE_URL=http://127.0.0.1:8000 CHROMIUM_PATH=... node chongzhen/tests/atlas-director-browser.cjs */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=(process.env.BASE_URL||'http://127.0.0.1:8000').replace(/\/$/,'')+'/chongzhen/';
const curated=['s07','s10','s14','s19'];
const order=['s01','s02','s03','s04','s05','s06','s07','s08','s09','s10','s11','s12','s12b','s13','s14','s15','s16','s17','s18','s19'];
const after=['大顺·北京','大顺·西安','明·南京留都'];
const before=['明·北京',...after.slice(1)];
async function check(browser,width,height,flat,delay){
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<500,isMobile:width<500,reducedMotion:'no-preference'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  if(flat)await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type.startsWith('webgl')?null:get.call(this,type,...args);
    };
  });
  // Exercise a different cue by changing score data only, not the application.
  if(delay!==1600)await page.route('**/atlas-director-score.js',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace('durationMs:1600','durationMs:'+delay)});
  });
  await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.goto(root+'?director=1&scene=s19');
  const map=page.locator('#mapViewport');
  const click=selector=>page.evaluate(s=>document.querySelector(s).click(),selector);
  const show=i=>click('#timeline [data-index="'+i+'"]');
  const panels=()=>page.locator('.evidence-card').evaluateAll(nodes=>nodes.map(n=>n.dataset.claim));
  const cities=()=>page.locator('.hub').allTextContents();
  const waitMap=mode=>page.waitForFunction(m=>document.querySelector('#mapViewport').dataset.mapMode===m,mode,{polling:100,timeout:15000});
  const tick=ms=>page.clock.runFor(ms);
  await waitMap(flat?'flat':'three');await tick(35);
  assert.equal(await map.getAttribute('data-playing'),'false');
  assert.deepEqual(await cities(),before);
  assert.deepEqual(await panels(),[]);
  assert.equal(await page.locator('#roleplayFrame').count(),0);
  await click('#directorPlay');await tick(500);
  await click('#zoomIn');await tick(delay+20);
  assert.deepEqual(await cities(),before);
  assert.equal(await map.getAttribute('data-playing'),'false');
  await click('#directorPlay');await tick(delay-501);assert.deepEqual(await cities(),before);
  await tick(1);assert.deepEqual(await cities(),after);
  assert.deepEqual(await panels(),['beijing-shun','xian-founded','nanjing-ming']);
  await click('#directorPrev');assert.deepEqual(await cities(),before);assert.deepEqual(await panels(),[]);
  await show(14);
  assert.deepEqual(await panels(),['hong-songshan']);
  assert.doesNotMatch(await page.locator('body').textContent(),/祖大寿最终降清|祖大寿此前守锦州/);
  await click('#directorPlay');await tick(500);
  await click('#evidencePanel > summary');await tick(50);
  await page.waitForFunction(()=>document.querySelector('#mapViewport').dataset.interrupted.includes('overlay'),null,{polling:50});
  await page.keyboard.press('ArrowRight');
  assert.equal(await map.getAttribute('data-scene-id'),'s14');
  await click('#evidencePanel > summary');await tick(50);
  await page.waitForFunction(()=>document.querySelector('#mapViewport').dataset.interrupted==='',null,{polling:50});
  await tick(5500);assert.equal(await map.getAttribute('data-beat-id'),'songshan');
  await click('#directorPlay');await tick(4700);assert.deepEqual(await panels(),['zu-jinzhou']);
  await click('#directorPrev');assert.deepEqual(await panels(),['hong-songshan']);
  const seen=new Set();
  for(const [i,id] of order.entries()){
    await show(i);await tick(35);
    assert.equal(await map.getAttribute('data-scene-id'),id);
    if(!curated.includes(id)){
      assert.equal(await map.getAttribute('data-beat-id'),'legacy');
      assert.equal(await page.locator('#directorControls').isHidden(),true);
      assert.equal(await page.locator('.marker:not(.region)').count(),0);
      continue;
    }
    while(true){
      for(const claim of await panels())seen.add(claim);
      const issue=await page.evaluate(()=>{
        const marks=[...document.querySelectorAll('.marker:not(.region)')];
        if(!marks.length||marks.some(n=>n.hidden))return 'missing essential anchor';
        if(document.documentElement.scrollWidth>innerWidth)return 'horizontal overflow';
        const boxes=['.north','.map-tools','.map-footer','.map-legend'].map(s=>document.querySelector(s).getBoundingClientRect());
        for(const mark of marks){
          const r=mark.getBoundingClientRect();
          if(boxes.some(b=>b.width>0&&r.left<b.right&&r.right>b.left&&r.top<b.bottom&&r.bottom>b.top))return 'label occlusion: '+mark.textContent;
          boxes.push(r);
        }
        return '';
      });
      assert.equal(issue,'',width+'px '+id+' '+await map.getAttribute('data-beat-id')+': '+issue);
      if(await page.locator('#directorNext').isDisabled())break;
      await click('#directorNext');await tick(35);
    }
  }
  assert.equal(seen.size,12);
  const overflow=await page.locator('#timeline button').evaluateAll(items=>items.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent));
  assert.deepEqual(overflow,[],'chapter dates must fit their timeline slot');
  await click('#directorPrev');
  await page.emulateMedia({reducedMotion:'reduce'});await tick(50);
  await page.waitForFunction(()=>document.querySelector('#directorPlay').disabled,null,{polling:50});
  assert.deepEqual(await cities(),before);await click('#directorNext');assert.deepEqual(await cities(),after);
  if(!flat){
    await page.evaluate(()=>document.querySelector('#terrainCanvas canvas').dispatchEvent(new Event('webglcontextlost',{cancelable:true})));
    await waitMap('flat');await tick(35);
    assert.deepEqual(await cities(),after);
    assert.deepEqual(await panels(),['beijing-shun','xian-founded','nanjing-ming']);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',width,flat?'flat':'WebGL + context loss',delay+'ms','20 scenes, 4 preview scores / 12 cards; interruption and rewind');
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    for(const args of [[320,568,true,1600],[390,844,true,2400],[1280,720,false,1600],[390,844,false,2400]])await check(browser,...args);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
