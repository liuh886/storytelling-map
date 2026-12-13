/* Serve repo root; optionally set BASE_URL and CHROMIUM_PATH. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const sample=require('../program-example.json');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 const root=process.env.BASE_URL||'http://127.0.0.1:8000';
 try{
  const p=await b.newPage({viewport:{width:1180,height:900},reducedMotion:'reduce'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(root+'/chongzhen/index.html?program=1');
  assert.match(await p.locator('#sceneTitle').innerText(),/没有可播放的场景脚本/);
  await p.getByRole('link',{name:'场景脚本'}).click();
  await p.locator('#sample').click();
  await p.waitForFunction(()=>document.getElementById('program-text').value.includes('river-overview'));
  const altered=structuredClone(sample);
  altered.title='第二套脚本，不改前端';
  altered.scenes[1].title='同一播放器的新地图场景';
  altered.scenes[1].routes[0].label='自定义三点示意';
  altered.scenes[2].camera.at='yangzhou';
  await p.locator('#program-text').fill('{"schemaVersion":999}');
  await p.locator('#play-program').click();
  assert.match(await p.locator('#program-status').innerText(),/仅支持版本 1/);
  await p.locator('#program-file').setInputFiles({name:'second-story.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(altered))});
  await p.waitForFunction(()=>document.getElementById('program-text').value.includes('第二套脚本'));
  const [download]=await Promise.all([p.waitForEvent('download'),p.locator('#save-program').click()]);
  assert.equal(download.suggestedFilename(),'story-map-program.json');
  await p.locator('#play-program').click();
  await p.waitForURL('**/index.html?program=1');
  const v=p.locator('#mapViewport'), scope=()=>v.getAttribute('data-camera-scope'),scene=()=>v.getAttribute('data-scene-id');
  await p.waitForSelector('#mapViewport[data-map-mode=three]');
  assert.equal(await p.locator('#docTitle').innerText(),altered.title);
  assert.equal(await scope(),'theater');
  assert.equal(await scene(),'river-overview');
  assert.match(await p.locator('#previewBadge').innerText(),/未核史实/);
  assert.ok(await p.locator('#hongtaijiLens').isHidden());
  await p.waitForTimeout(350);
  assert.equal(await scene(),'river-overview','manual advance');
  await p.locator('#nextScene').click();
  assert.equal(await scope(),'scene-overview');
  assert.equal(await p.locator('#sceneTitle').innerText(),altered.scenes[1].title);
  assert.match(await p.locator('#mapLegend').innerText(),/自定义三点示意/);
  assert.equal(await p.locator('[data-person-marker="observer"]').count(),0);
  await p.locator('[data-person-id="guide"]').click();
  assert.equal(await scene(),'along-river');
  assert.equal(await v.getAttribute('data-following'),'guide');
  assert.match(await p.locator('#followHud').innerText(),/九江/);
  await p.locator('#nextScene').click();
  assert.equal(await scene(),'jiangnan');
  assert.equal(await v.getAttribute('data-following'),'guide');
  assert.match(await p.locator('#followHud').innerText(),/南京/);
  await p.evaluate(()=>{
    const proto=THREE.PerspectiveCamera.prototype,look=proto.lookAt;
    proto.lookAt=function(x,y,z){if(typeof x==='number')window.__programLook=[x,z];return look.apply(this,arguments);};
  });
  await p.locator('#stopFollow').click();
  await p.waitForFunction(()=>{
    const [x,z]=window.__programLook||[];
    return Math.abs(x-((119.42-88)/55-.5)*(55*292/36))<.02&&Math.abs(z-((53-32.39)/37-.5)*370)<.02;
  });
  assert.equal(await p.locator('[data-person-marker="observer"]').count(),1);
  await p.goto(root+'/chongzhen/');
  assert.equal(await p.locator('#sceneTitle').innerText(),'信王入宫');
  assert.deepEqual(errors,[]);
  console.log('PASS: JSON file import/export, version rejection, real WebGL, independent story, changed camera and route, manual scenes, follow and future-location guard.');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
