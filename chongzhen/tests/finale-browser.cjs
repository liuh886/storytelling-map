/* Serve repo root; optionally set BASE_URL, CHROMIUM_PATH, SHOTS. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,
   args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 const root=process.env.BASE_URL||'http://127.0.0.1:8000';
 try{
  for(const kind of ['desktop','mobile','flat','reduced']){
   const mobile=kind==='mobile';
   const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1100,height:760},isMobile:mobile,hasTouch:mobile,reducedMotion:kind==='reduced'?'reduce':'no-preference'});
   const errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.addInitScript(kind=>{
    const q=[];let t=0;
    window.requestAnimationFrame=fn=>q.push(fn);
    window.advance=(count)=>{for(let i=0;i<count;i++){t+=48;q.splice(0).forEach(fn=>fn(t));}return q.length;};
    if(kind==='flat'){
     const context=HTMLCanvasElement.prototype.getContext;
     HTMLCanvasElement.prototype.getContext=function(type,...args){return type.startsWith('webgl')?null:context.call(this,type,...args);};
    }
   },kind);
   await p.goto(root+'/chongzhen/');
   await p.waitForFunction(m=>document.getElementById('mapViewport').dataset.mapMode===m,kind==='flat'?'flat':'three',{polling:50});
   const advance=n=>p.evaluate(n=>window.advance(n),n);
   await advance(2);
   const choose=i=>p.evaluate(i=>document.querySelector('#timeline [data-index="'+i+'"]').click(),i);
   // Enter from the actual previous scene, not only from a theater-to-theater jump.
   await choose(18);await advance(23);await choose(19);
   const v=p.locator('#mapViewport'),pin=p.locator('[data-evidence-marker="beijing-shun"]');
   const cities=()=>p.locator('.hub').allTextContents();
   const phase=()=>v.getAttribute('data-moment-phase');
   const caption=p.locator('#momentCaption');
   if(kind!=='reduced'){
    await advance(18);
    assert.deepEqual(await cities(),['明·北京','大顺·西安','明·南京留都']);
    assert.equal(await phase(),'before');
    assert.equal(await pin.getAttribute('aria-disabled'),'true');
    assert.equal(await caption.textContent(),'京师尚在明廷');
    assert.match(await p.locator('#sceneSummary').textContent(),/易手前/);
    assert.ok(await p.locator('#personDetail').isHidden());
    assert.ok(await p.locator('#evidenceCards [data-claim="beijing-shun"]').evaluate(el=>el.hidden));
    if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+kind+'-before.png'});
    if(kind==='desktop'){
     const btn=p.locator('#replayMoment');
     assert.equal(await btn.textContent(),'暂停变化');
     await btn.evaluate(node=>node.focus());
     await p.keyboard.press('Space');
     assert.equal(await btn.textContent(),'继续变化');
     await p.evaluate(()=>document.getElementById('zoomIn').click());
     await advance(45);
     assert.equal(await phase(),'before','pause survives zoom and elapsed time');
     assert.equal(await advance(5),0,'paused event stops scheduling frames');
     await btn.evaluate(node=>node.click());
    }
    await advance(28);
   }else{
    await advance(4);
    assert.ok(await p.locator('#replayMoment').isHidden());
   }
   assert.deepEqual(await cities(),['大顺·北京','大顺·西安','明·南京留都']);
   assert.equal(await phase(),'after');
   assert.equal(await caption.textContent(),'北京易手 · 明 → 大顺');
   assert.match(await p.locator('#sceneSummary').textContent(),/北京失守/);
   assert.equal(await pin.getAttribute('aria-disabled'),'false');
   assert.equal(await v.getAttribute('data-scene-id'),'s19');
   if(kind==='desktop'){
    assert.equal(await v.getAttribute('data-camera-scope'),'free');
    await p.evaluate(()=>document.getElementById('theaterView').click());await advance(21);
   }
   const visible=await p.locator('.hub').evaluateAll(xs=>xs.map(x=>({hidden:x.hidden,box:x.getBoundingClientRect().toJSON()})));
   assert.ok(visible.every(x=>!x.hidden&&x.box.width>0),kind+' shows all three hub labels');
   for(const [i,{box:a}] of visible.entries())for(const {box:c} of visible.slice(i+1)){
    assert.ok(a.right<=c.left||c.right<=a.left||a.bottom<=c.top||c.bottom<=a.top,kind+' hub labels should not overlap');
   }
   assert.match(await p.locator('#mapLegend').textContent(),/仅标城市，不代表疆界/);
   if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+kind+'-after.png'});
   await pin.evaluate(node=>node.click());
   assert.ok(await p.locator('#evidencePanel[open] [data-claim="beijing-shun"][open]').count());
   assert.equal(await advance(34),0);
   if(kind!=='reduced'){
    await p.locator('#replayMoment').evaluate(el=>el.click());
    assert.equal(await phase(),'before');
    assert.equal(await v.getAttribute('data-scene-id'),'s19');
    await choose(18);await advance(46);
    assert.equal(await phase(),null);
    assert.ok(await caption.isHidden());
   }
   assert.deepEqual(errors,[]);
   console.log('PASS finale:',kind);
   await p.close();
  }
  const broken=await b.newPage({viewport:{width:800,height:710}});
  await broken.route(/\/assets\/(elevation\.(?:png|webp)|relief\.jpg)$/,request=>request.abort());
  const errors=[];broken.on('pageerror',e=>errors.push(e.message));
  await broken.goto(root+'/chongzhen/');
  await broken.waitForFunction(()=>document.getElementById('mapViewport').dataset.mapMode==='unavailable');
  await broken.locator('#timeline [data-index="19"]').evaluate(el=>el.click());
  await broken.waitForFunction(()=>document.getElementById('mapViewport').dataset.momentPhase==='after');
  assert.match(await broken.locator('#sceneSummary').textContent(),/北京失守/);
  assert.ok(await broken.locator('#replayMoment').isHidden());
  await broken.locator('#evidencePanel > summary').click();
  const source=broken.locator('[data-claim="beijing-shun"] > summary');
  assert.ok(await source.isVisible());
  await source.click();
  assert.ok(await broken.locator('[data-claim="beijing-shun"][open] a').count());
  await broken.locator('#prevScene').click();
  assert.notEqual(await broken.locator('#mapViewport').getAttribute('data-scene-id'),'s19');
  assert.deepEqual(errors,[]);
  await broken.close();
  console.log('PASS finale: terrain unavailable; story, evidence and navigation remain usable.');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
