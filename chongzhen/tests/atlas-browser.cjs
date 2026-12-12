/* Serve the repo or packaged site root; optionally set BASE_URL and CHROMIUM_PATH. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const sample=require('../program-example.json');
const root=(process.env.BASE_URL||'http://127.0.0.1:8000').replace(/\/$/,'');

async function check(browser,mobile){
  const mode=mobile?'flat':'three';
  const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:720},
    isMobile:mobile,hasTouch:mobile,reducedMotion:'no-preference'});
  const errors=[];
  p.on('pageerror',error=>errors.push(error.message));
  await p.addInitScript(flat=>{
    if(flat){
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
        return type.startsWith('webgl')?null:original.call(this,type,...args);
      };
    }
    let queue=[],time=0;
    window.requestAnimationFrame=fn=>queue.push(fn);
    window.advance=(count,ms)=>{
      for(let i=0;i<count;i++){time+=ms;queue.splice(0).forEach(fn=>fn(time));}
      return queue.length;
    };
  },mobile);
  const advance=(n,ms=48)=>p.evaluate(([n,ms])=>window.advance(n,ms),[n,ms]);
  const click=selector=>mobile?p.locator(selector).tap():p.locator(selector).click();
  const map=p.locator('#mapViewport');
  const ready=async()=>{
    await p.waitForFunction(mode=>document.querySelector('#mapViewport')?.dataset.mapMode===mode,mode,{polling:50});
    await advance(3);
  };
  const checkCities=async phase=>{
    assert.equal(await map.getAttribute('data-scene-id'),'s19');
    assert.equal(await map.getAttribute('data-following'),'wu');
    assert.equal(await map.getAttribute('data-moment-phase'),phase);
    const cities=await map.evaluate(el=>{
      const area=el.getBoundingClientRect();
      return [...el.querySelectorAll('.hub:not([hidden])')].map(node=>{
        const b=node.getBoundingClientRect();
        return {text:node.textContent,inside:b.width>0&&b.left>=area.left&&b.top>=area.top&&
          b.right<=area.right&&b.bottom<=area.bottom};
      });
    });
    assert.deepEqual(cities.map(c=>c.text),[phase==='before'?'明·北京':'大顺·北京','大顺·西安','明·南京留都']);
    assert.ok(cities.every(c=>c.inside),'all three labels stay in the map');
    assert.match(await p.locator('#sceneSummary').innerText(),phase==='before'?/易手前/:/北京失守/);
  };

  await p.goto(root+'/');await ready();
  assert.ok(await p.locator('#nextScene').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
  await click('#timeline [data-index="18"]');await advance(2);
  await p.locator('#peopleSearch').fill('吴三桂');
  await click('#peopleList [data-person-id="wu"]');await advance(3);
  assert.ok(await p.locator('#compareMoment').isHidden());
  await click('#nextScene');await advance(6);
  assert.equal(await map.getAttribute('data-moment-phase'),'before');
  await click('#compareMoment');
  // One 16 ms frame followed by 32 × 48 ms: restart the cue even with a camera frame pending.
  await advance(1,16);await checkCities('before');
  await advance(32);await checkCities('before');
  await advance(1);await checkCities('after');
  await click('#resetView');await advance(2);
  assert.equal(await map.getAttribute('data-following'),'wu');
  assert.equal(await map.getAttribute('data-camera-scope'),'scene');
  if(mobile){
    await click('#replayMoment');await advance(3);await click('#replayMoment');
    await click('#compareMoment');
    assert.equal(await advance(40),0,'paused comparison should settle');
    await checkCities('before');
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.waitForFunction(()=>document.getElementById('replayMoment').hidden,null,{polling:50});
    await advance(2);await checkCities('after');
    await click('#compareMoment');await advance(2);await checkCities('after');
  }

  // Only the JSON changes: the new atlas replaces built-in labels, not the player.
  await click('a[href="program.html"]');
  const script={...sample,regions:[{id:'upper',label:'长江上游',ll:[102.6,30.2]}]};
  const text=p.locator('#program-text');
  await text.fill(JSON.stringify({...script,regions:[{...script.regions[0],ll:[0,0]}]}));
  await click('#play-program');
  assert.match(await p.locator('#program-status').innerText(),/regions/);
  await text.fill(JSON.stringify(script));await click('#play-program');
  await p.waitForURL('**/index.html?program=1');await ready();
  assert.equal(await map.getAttribute('data-scene-id'),'river-overview');
  const label=p.locator('#markers [data-region="upper"]');
  assert.deepEqual(await p.locator('#markers [data-region]').allTextContents(),['长江上游']);
  const original=await label.elementHandle();
  await map.dispatchEvent('wheel',{deltaY:-1,bubbles:true,cancelable:true});
  await advance(36);
  assert.equal(await map.getAttribute('data-camera-scope'),'free');
  assert.equal(await map.getAttribute('data-map-scale'),'atlas');
  assert.ok(await original.evaluate(el=>el.isConnected&&!el.hidden&&el.offsetWidth>0),'zoom retains the same visible marker');
  assert.deepEqual(errors,[]);
  console.log('PASS atlas:',mode,'manual follow, three-city cue and custom geography');
  await p.close();
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
  try{for(const mobile of [true,false])await check(browser,mobile);}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
