/* From local or packaged web root: BASE_URL=... node chongzhen/tests/palace-browser.cjs */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const entry=(process.env.BASE_URL || 'http://127.0.0.1:8000').replace(/\/$/,'')+'/chongzhen/index.html';
require('../palace-runtime.js');
require('../palace-story.js');
const engine=globalThis.PalaceRuntime ?? require('../palace-runtime.js'), story=globalThis.PalaceStory;
const replay=p=>{const game=engine.create(story); for(const [type,id] of p)game[type==='choose'?'choose':'talk'](id);return game.view()};
function paths(){
 const frontier=[[]], ends=new Map(), seen=new Set();
 while(frontier.length){
   const path=frontier.shift(), current=replay(path);
   const key=JSON.stringify([current.node.id,current.flags,current.talked,current.history]);
   if(seen.has(key))continue;
   seen.add(key);
   if(current.ending){if(!ends.has(current.node.id))ends.set(current.node.id,path);continue}
   for(const [type,item] of [['talk',current.talks],['choose',current.choices]])
    for(const a of item.filter(a=>a.enabled&&!a.heard))frontier.push([...path,[type,a.id]]);
 }
 return ends;
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const routes=paths();assert.ok(routes.size>=4);
  for(const [width,height] of [[1280,720],[390,844],[320,568]]){
   const mobile=width<720;
   const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,reducedMotion:mobile?'reduce':'no-preference'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(entry);
   await page.locator('#timeline [data-index="18"]').click();
   const heading=await page.locator('#sceneTitle').innerText();
   await page.locator('#peopleList [data-person-id="wu"]').click();
   const map=page.locator('#mapViewport');
   assert.equal(await map.getAttribute('data-following'),'wu');
   const link=page.getByRole('link',{name:'入戏 · 两京一纸书'});
   assert.ok(await link.isVisible());
   if(mobile)await link.tap();else {await link.focus();await page.keyboard.press('Enter')}
   const game=page.frameLocator('#roleplayFrame');
   await page.locator('#roleplayDialog[open]').waitFor();
   await game.getByRole('heading',{name:'两京一纸书'}).last().waitFor();
   // The outer dialog's button receives these keys in the parent window.
   const outer=page.locator('#closeRoleplay');
   await outer.focus();
   for (const key of ['ArrowRight','PageDown','f']) await page.keyboard.press(key);
   assert.equal(await page.locator('#sceneTitle').innerText(),heading);
   assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('immersive')),false);
   await page.keyboard.press('Escape');
   await page.locator('#roleplayDialog').waitFor({state:'hidden'});
   assert.equal(await page.evaluate(()=>document.activeElement.id),'openSceneRoleplay');
   assert.equal(await map.getAttribute('data-following'),'wu');
   await link.click();
   await game.locator('[data-action=start]').click();
   await game.locator('[data-action=talk]').first().waitFor();
   assert.ok(await game.locator('body').evaluate(b=>b.ownerDocument.documentElement.scrollWidth<=b.ownerDocument.defaultView.innerWidth),'horizontal overflow at '+width);
   await game.locator('footer [data-action=source]').click();
   assert.match(await game.locator('#folioBody').innerText(),/史书没有替另一种选择写下结局/);
   await page.keyboard.press('Escape');
   for(const [ending,path] of routes){
    const history=[];
    for(const [action,id] of path){
     const button=game.locator('[data-action="'+action+'"][data-id="'+id+'"]');
     assert.ok(await button.isEnabled(),[ending,action,id].join('/'));
     if(mobile)await button.tap();else {await button.focus();await page.keyboard.press('Enter')}
     history.push([action,id]);
     const expected=replay(history);
     if(action==='choose'){
      assert.ok((await game.locator('#sceneTitle').innerText()).includes(expected.node.title));
      assert.equal(await game.locator('body').evaluate(b=>b.ownerDocument.activeElement.id),'sceneTitle');
     }else assert.ok((await game.locator('#speech').innerText()).includes(expected.talks.find(t=>t.id===id).line));
     assert.ok(await game.locator('body').evaluate(b=>b.ownerDocument.documentElement.scrollWidth<=b.ownerDocument.defaultView.innerWidth),'horizontal overflow at '+width);
    }
    const finish=replay(path);
    assert.equal(finish.node.id,ending);
    const map = story.map.states[finish.node.mapState];
    if(width===1280){
     await game.locator('[data-action=city][data-id=south]').click();
     assert.match(await game.locator('#folioTitle').innerText(),/南京.*推演/);
     assert.ok((await game.locator('#folioBody').innerText()).includes(map.south));
     await page.keyboard.press('Escape');
     await game.locator('#choices [data-action=review]').click();
     for(const h of finish.history)assert.ok((await game.locator('#folioBody').innerText()).includes(h.effect));
     await page.keyboard.press('Escape');
    }
    if(width===1280 && process.env.PALACE_SCREENSHOT && ending==='regent')await page.screenshot({path:process.env.PALACE_SCREENSHOT,fullPage:true});
    await game.locator('[data-action=restart]').click();
    assert.ok((await game.locator('#sceneTitle').innerText()).includes(replay([]).node.title));
   }
   await game.getByRole('link',{name:'回沙盘'}).click();
   await page.locator('#roleplayDialog').waitFor({state:'hidden'});
   assert.equal(await page.locator('#sceneTitle').innerText(),heading);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'openSceneRoleplay');
   assert.equal(await map.getAttribute('data-following'),'wu');
   assert.deepEqual(errors,[]);
   console.log(width+'px: '+routes.size+' endings; atlas entry, focus, replay and no overflow');
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
