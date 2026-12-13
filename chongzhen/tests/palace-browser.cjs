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
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const routes=paths();assert.ok(routes.size>=4);
  for(const [width,height] of [[1280,720],[390,844],[320,568]]){
   const mobile=width<720;
   const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,reducedMotion:mobile?'reduce':'no-preference'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(entry);
   const link=page.getByRole('link',{name:'角色试玩'});
   assert.ok(await link.isVisible());
   if(mobile)await link.tap();else {await link.focus();await page.keyboard.press('Enter')}
   await page.waitForURL('**/roleplay.html');
   await page.locator('[data-action=talk]').first().waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width);
   await page.locator('header [data-action=source]').click();
   assert.match(await page.locator('#folioBody').innerText(),/史书没有替另一种选择写下结局/);
   await page.keyboard.press('Escape');
   for(const [ending,path] of routes){
    const history=[];
    for(const [action,id] of path){
     const button=page.locator('[data-action="'+action+'"][data-id="'+id+'"]');
     assert.ok(await button.isEnabled(),[ending,action,id].join('/'));
     if(mobile)await button.tap();else {await button.focus();await page.keyboard.press('Enter')}
     history.push([action,id]);
     const expected=replay(history);
     if(action==='choose'){
      assert.ok((await page.locator('#sceneTitle').innerText()).includes(expected.node.title));
      assert.equal(await page.evaluate(()=>document.activeElement.id),'sceneTitle');
     }else assert.ok((await page.locator('#speech').innerText()).includes(expected.talks.find(t=>t.id===id).line));
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width);
    }
    const finish=replay(path);
    assert.equal(finish.node.id,ending);
    const map = story.map.states[finish.node.mapState];
    if(width===1280){
     await page.locator('[data-action=city][data-id=south]').click();
     assert.match(await page.locator('#folioTitle').innerText(),/南京.*推演/);
     assert.ok((await page.locator('#folioBody').innerText()).includes(map.south));
     await page.keyboard.press('Escape');
     await page.locator('#choices [data-action=review]').click();
     for(const h of finish.history)assert.ok((await page.locator('#folioBody').innerText()).includes(h.effect));
     await page.keyboard.press('Escape');
    }
    if(width===1280 && process.env.PALACE_SCREENSHOT && ending==='regent')await page.screenshot({path:process.env.PALACE_SCREENSHOT,fullPage:true});
    await page.locator('[data-action=restart]').click();
    assert.ok((await page.locator('#sceneTitle').innerText()).includes(replay([]).node.title));
   }
   const back=page.getByRole('link').filter({hasText:/回(?:到)?沙盘|返回沙盘/}).first();
   await back.click();await page.waitForURL('**/index.html');
   assert.deepEqual(errors,[]);
   console.log(width+'px: '+routes.size+' endings; atlas entry, focus, replay and no overflow');
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
