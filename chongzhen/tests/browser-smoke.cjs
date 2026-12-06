/* Optional local integration test: serve repo root, then provide BASE_URL and install playwright. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
async function check(b,root,shots=''){
 const errors=[],failed=[];
 const desktop=await b.newContext({viewport:{width:1440,height:960},reducedMotion:'reduce'});
 const p=await desktop.newPage();
 p.on('pageerror',e=>errors.push(e.message));
 p.on('response',r=>{if(r.status()>=400 && !/favicon\.ico/.test(r.url()))failed.push(r.url());});
 await p.goto(root+'/chongzhen/',{waitUntil:'domcontentloaded'});
 await p.waitForSelector('#terrainCanvas canvas',{timeout:20000});
 assert.match(await p.locator('#mapState').innerText(),/真实.*地形|地形.*真实/);
 const v=p.locator('#mapViewport');
 const data=await p.evaluate(()=>window.CHONGZHEN_STORY);
 const getScene=()=>v.getAttribute('data-scene-id');
 const wide=p.locator('#theaterView');
 async function assertWide(page,sceneId){
   const map=page.locator('#mapViewport');
   assert.equal(await map.getAttribute('data-camera-scope'),'theater');
   assert.equal(await map.getAttribute('data-scene-id'),sceneId);
   for(const region of ['plateau','steppe','liaodong','korea','sichuan','huguang','jiangnan','coast','strait','japan']){
     const label=page.locator('[data-region="'+region+'"]');
     await label.waitFor({state:'visible'});
     const m=await map.boundingBox(), b=await label.boundingBox();
     assert.ok(b.x>=m.x-1&&b.x+b.width<=m.x+m.width+1&&b.y>=m.y-1&&b.y+b.height<=m.y+m.height+1,region+' must fit inside the map');
   }
 }
 await assertWide(p,data.scenes[0].id);
 if(shots) await p.screenshot({path:shots+'/theater.png'});
 assert.equal(await getScene(),data.scenes[0].id);
 assert.equal(data.people.length,45);
 assert.equal(await p.locator('#peopleList [data-person-id]').count(),45);
 await p.waitForTimeout(900);
 assert.equal(await getScene(),data.scenes[0].id,'do not advance automatically');
 const lens=data.lenses.hongtaiji;
 const inLens=p.locator('#hongtaijiLens');
 const outLens=p.locator('#allPeople');
 await inLens.click();
 assert.equal(await inLens.getAttribute('aria-pressed'),'true');
 assert.equal(await v.getAttribute('data-following'),'hongtaiji');
 assert.equal(await getScene(),data.scenes[0].id,'lens selection must not advance the story');
 await wide.click();
 await assertWide(p,data.scenes[0].id);
 assert.equal(await v.getAttribute('data-following'),'hongtaiji');
 await p.locator('#resetView').click();
 assert.equal(await v.getAttribute('data-camera-scope'),'scene');
 assert.equal(await v.getAttribute('data-following'),'hongtaiji');
 const visibleIds=await p.locator('#peopleList [data-person-id]').evaluateAll(nodes=>nodes.map(n=>n.dataset.personId));
 assert.equal(visibleIds.length,lens.memberIds.length);
 assert.equal(visibleIds[0],'hongtaiji');
 for(const id of lens.addedIds) assert.ok(visibleIds.includes(id));
 const korea=data.scenes.findIndex(s=>s.id==='s10');
 await p.locator('#timeline [data-index="'+korea+'"]').click();
 await p.evaluate(()=>{
   const proto=THREE.PerspectiveCamera.prototype;
   const lookAt=proto.lookAt;
   proto.lookAt=function(x,y,z){if(typeof x==='number') window.__smokeLookAt=[x,z];return lookAt.apply(this,arguments);};
 });
 for(const [personId, place, phase, lon,lat] of [
   ['hongtaiji','三田渡一带','会面时',127.10,37.51],
   ['injo','南汉山城','围城时',127.181,37.476],
   ['sohyeon','盛京（沈阳）','会面后',123.451,41.796]
 ]){
   await p.locator('#peopleList [data-person-id="'+personId+'"]').click();
   assert.equal(await getScene(),'s10','following may not move the timeline');
   assert.equal(await v.getAttribute('data-following'),personId);
   assert.ok((await p.locator('#followHud').innerText()).includes(place));
   const mark=p.locator('#markers [data-person-marker="'+personId+'"]');
   assert.ok((await mark.textContent()).includes(phase),'markers must disclose non-synchronous phases');
   assert.ok((await mark.getAttribute('title')).startsWith(place));
   if(personId==='hongtaiji'){
     await p.locator('#personDetail details.person-sources summary').click();
     const refs=p.locator('#personDetail .source-locator');
     assert.equal(await refs.count(),3);
     assert.ok((await refs.allTextContents()).some(t=>t.includes('另一方官修实录')));
   }
   await p.waitForFunction(([lon,lat])=>{
     const [x,z]=window.__smokeLookAt||[];
     return Math.abs(x-((lon-88)/55-.5)*(55*292/36))<.02 && Math.abs(z-((53-lat)/37-.5)*370)<.02;
   },[lon,lat]);
 }
 await p.locator('#peopleList [data-person-id="hongtaiji"]').click();
 const afterDeath=data.scenes.findIndex(s=>s.id==='s18');
 await p.locator('#timeline [data-index="'+afterDeath+'"]').click();
 assert.equal(await v.getAttribute('data-following'),'hongtaiji');
 assert.match(await p.locator('#followText').innerText(),/此幕无定位/);
 assert.equal(await p.locator('#markers [data-person-marker="hongtaiji"]').count(),0);
 await outLens.click();
 assert.equal(await getScene(),'s18','exit cannot reset the timeline');
 assert.equal(await v.getAttribute('data-following'),null);
 assert.equal(await p.locator('#peopleList [data-person-id]').count(),45);
 await p.locator('#timeline [data-index="0"]').click();

 const lead=data.protagonist || data.people.find(x=>/崇祯|朱由检/.test(x.name)) || data.people.find(x=>x.beats.some(b=>b.sceneId===data.scenes[0].id));
 const next=p.locator('#nextScene');
 const timeline=p.locator('#timeline');
 assert.ok(lead);
 await p.locator('#peopleSearch').fill(lead.name);
 const person=p.locator('[data-person-id="'+lead.id+'"]');
 await person.click();
 assert.equal(await v.getAttribute('data-following'),lead.id);
 await p.locator('#zoomIn').click();
 assert.equal(await getScene(),data.scenes[0].id);
 await p.locator('#resetView').click();
 await next.click();
 assert.equal(await getScene(),data.scenes[1].id);
 assert.equal(await v.getAttribute('data-following'),lead.id);
 await p.locator('#stopFollow').click();
 assert.equal(await v.getAttribute('data-following'),null);
 assert.equal(await p.locator('.postscript').count(),0);
 const p2=data.people.find(x=>!x.beats.some(b=>b.sceneId===data.scenes[0].id) && x.beats.some(b=>b.lon!=null));
 assert.ok(p2,'need case to test that future position is not copied backward');
 await p.locator('#prevScene').click();
 await p.locator('#peopleSearch').fill(p2.name);
 await p.locator('#peopleList [data-person-id]').first().click();
 assert.equal(await v.getAttribute('data-following'),p2.id);
 assert.match(await p.locator('#personDetail').innerText(),/截至本幕|本幕.*记录/);
 assert.equal(await p.locator('#markers').locator('[data-person-marker="'+p2.id+'"]').count(),0);
 await p.locator('#stopFollow').click();
 await p.locator('#peopleSearch').fill('');
 const currentMarker=p.locator('#markers .person:not([hidden])');
 if(await currentMarker.count()){
   const id=await currentMarker.first().getAttribute('data-person-marker');
   await currentMarker.first().click();
   assert.equal(await v.getAttribute('data-following'),id);
   await p.locator('#stopFollow').click();
 }
 const region=await v.boundingBox();
 await p.mouse.move(region.x+region.width*.71,region.y+region.height*.46);
 await p.mouse.down();
 await p.mouse.move(region.x+region.width*.66,region.y+region.height*.51,{steps:5});
 await p.mouse.up();
 assert.equal(await getScene(),data.scenes[0].id);
 await p.locator('#resetView').click();
 if(shots) await p.screenshot({path:shots+'/desktop.png'});
 let sawRoutes=false;
 for(let i=0;i<data.scenes.length;i++){
   if(i>0) await next.click();
   assert.equal(await getScene(),data.scenes[i].id);
   assert.equal(await p.locator('#sceneTitle').innerText(),data.scenes[i].title);
   if(data.scenes[i].id==='s07'){
     await p.locator('#overview').click();
     for(const label of ['登州（今蓬莱）','厦门一带','料罗湾一带','大员（今台南安平一带）']){
       await p.locator('#markers').getByText(label,{exact:true}).waitFor({state:'visible',timeout:5000});
     }
     assert.equal(await p.locator('#mapLegend').getByText(/路线|航迹/).count(),0);
     await p.locator('[data-evidence-marker="liaoluo-encounter"]').focus();
     await p.keyboard.press('Enter');
     assert.equal(await getScene(),'s07');
     assert.ok(await p.locator('#evidencePanel[open] [data-claim="liaoluo-encounter"][open]').isVisible());
     assert.match(await p.locator('[data-claim="liaoluo-encounter"]').innerText(),/10月22日|230–232/);
     assert.equal(await p.locator('[data-claim="dayuan-base"][open]').count(),0);
     if(shots) await p.screenshot({path:shots+'/evidence-coast.png'});
   }
   if(data.scenes[i].id==='s14'){
     for(const id of ['hong-songshan','zu-jinzhou']){
       const marker=p.locator('[data-evidence-marker="'+id+'"]');
       await marker.click();
       assert.ok(await p.locator('#evidencePanel[open] [data-claim="'+id+'"][open]').isVisible());
       assert.equal(await getScene(),'s14');
     }
   }
   if(!sawRoutes && data.scenes[i].routes?.length){
     assert.match(await p.locator('#mapLegend').innerText(),/路线|方向/);
     if(shots) await p.screenshot({path:shots+'/routes.png'});
     sawRoutes=true;
   }
 }
 assert.ok(sawRoutes,'at least one scene exposes source-aware historical paths');
 assert.ok(await next.isDisabled());
 await assertWide(p,data.scenes.at(-1).id);
 assert.match(await p.locator('#mapLegend').innerText(),/仅标城市，不代表疆界/);
 for(const id of ['beijing-shun','xian-founded','nanjing-ming'])
   await p.locator('[data-evidence-marker="'+id+'"]').waitFor({state:'visible'});
 await p.locator('[data-evidence-marker="nanjing-ming"]').click();
 assert.equal(await getScene(),'s19');
 assert.ok(await p.locator('#evidencePanel[open] [data-claim="nanjing-ming"][open]').isVisible());
 assert.match(await p.locator('[data-claim="nanjing-ming"]').innerText(),/仍是明朝留都/);
 const surviving=data.people.find(x=>x.postscript);
 if(surviving){
   await p.locator('#peopleSearch').fill(surviving.name);
   await p.locator('#peopleList [data-person-id]').first().click();
   assert.equal(await p.locator('.postscript').count(),1);
   await p.locator('#stopFollow').click();
   await p.locator('#peopleSearch').fill('');
 }
 assert.equal(await timeline.locator('[aria-current=step]').count(),1);
 if(shots) await p.screenshot({path:shots+'/finale.png'});
 await v.focus();
 await p.keyboard.press('ArrowLeft');
 assert.equal(await getScene(),data.scenes.at(-2).id);
 await p.goto(root+'/chongzhen/authoring.html',{waitUntil:'domcontentloaded'});
 await p.locator('#insert-example').click();
 await p.locator('#generate').click();
 assert.equal(await p.locator('#cards article').count(),2);
 await p.locator('#draft-1-title').fill('新的试讲第一幕');
 await p.locator('#preview').click();
 await p.waitForURL('**/index.html?preview=1');
 assert.equal(await p.locator('#sceneTitle').innerText(),'新的试讲第一幕');
 assert.ok(await p.locator('#previewBadge').isVisible());
 assert.ok(await inLens.isHidden());
 if(shots) await p.screenshot({path:shots+'/preview.png'});
 const mobile=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const m=await mobile.newPage();
 m.on('pageerror',e=>errors.push(e.message));
 await m.goto(root+'/chongzhen/',{waitUntil:'domcontentloaded'});
 assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth),390);
 await m.waitForSelector('#mapViewport[data-map-mode=three]');
 await assertWide(m,data.scenes[0].id);
 if(shots) await m.screenshot({path:shots+'/theater-mobile.png',fullPage:true});
 await m.locator('#overview').focus();
 await m.keyboard.press('Enter');
 assert.equal(await m.locator('#overview').getAttribute('aria-pressed'),'true');
 assert.equal(await m.locator('#mapViewport').getAttribute('data-scene-id'),data.scenes[0].id);
 await m.locator('#presentMode').tap();
 assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth),390);
 await m.locator('#nextScene').tap();
 assert.equal(await m.locator('#sceneTitle').innerText(),data.scenes[1].title);
 if(shots) await m.screenshot({path:shots+'/mobile.png',fullPage:true});
 const flat=await b.newContext();
 await flat.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return /^webgl/.test(kind)?null:get.call(this,kind,...args);};});
 const f=await flat.newPage();
 await f.goto(root+'/chongzhen/',{waitUntil:'domcontentloaded'});
 await f.locator('#flatSurface').waitFor({state:'visible'});
 assert.match(await f.locator('#mapState').innerText(),/平面|2D|二维/);
 await assertWide(f,data.scenes[0].id);
 await f.locator('#nextScene').click();
 assert.equal(await f.locator('#sceneTitle').innerText(),data.scenes[1].title);
 assert.ok(!(await f.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.match(/\/assets\/elevation\.(?:png|webp)$/)))),'2D cold startup must not download the 3D heightmap');
 const motion=await b.newContext({viewport:{width:1100,height:800},reducedMotion:'no-preference'});
 const a=await motion.newPage();
 a.on('pageerror',e=>errors.push(e.message));
 await a.goto(root+'/chongzhen/',{waitUntil:'domcontentloaded'});
 await a.waitForSelector('#mapViewport[data-map-mode="three"]');
 await a.locator('#timeline [data-index="3"]').click();
 const lost=await a.locator('#terrainCanvas canvas').evaluate(canvas=>{
   const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
   const ext=gl?.getExtension('WEBGL_lose_context');
   if(ext)ext.loseContext();
   return !!ext;
 });
 assert.ok(lost,'software context exposes WEBGL_lose_context');
 await a.waitForSelector('#mapViewport[data-map-mode="flat"]');
 assert.equal(await a.locator('#mapViewport').getAttribute('data-scene-id'),'s04');
 const flatRoute=a.locator('#flatPaths path').first();
 await a.waitForFunction(()=>Number(document.querySelector('#flatPaths path')?.style.strokeDashoffset)<.01);
 assert.ok(await flatRoute.count(),'context loss keeps scene routes in fallback');
 await a.locator('#nextScene').click();
 assert.equal(await a.locator('#mapViewport').getAttribute('data-scene-id'),'s05');
 await motion.close();
 assert.deepEqual(errors,[]);
 assert.deepEqual(failed,[]);
 console.log('PASS: WebGL, East Asia overview on desktop/mobile/2D, two seas in s07, manual advance, all '+data.scenes.length+' scenes, 45 people, Huang Taiji lens, click/follow/no future position, drag/zoom/reset, authoring→preview, mobile, explicit 2D fallback.');
 await desktop.close();await mobile.close();await flat.close();
}
module.exports={check};
if(require.main===module)(async()=>{
 const root=process.env.BASE_URL||'http://127.0.0.1:8000';
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try{await check(browser,root,process.env.SCREENSHOTS||'');} finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
