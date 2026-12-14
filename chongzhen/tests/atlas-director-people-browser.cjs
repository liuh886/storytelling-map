/* Serve the repo root. BASE_URL=http://127.0.0.1:8000 CHROMIUM_PATH=... node chongzhen/tests/atlas-director-people-browser.cjs */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=(process.env.BASE_URL||'http://127.0.0.1:8000').replace(/\/$/,'')+'/chongzhen/';
async function check(browser,width,height,flat){
  const page=await browser.newPage({viewport:{width,height},isMobile:width<500,hasTouch:width<500});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  if(flat)await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type.startsWith('webgl')?null:get.call(this,type,...args);
    };
  });
  const map=page.locator('#mapViewport');
  const ready=()=>page.waitForFunction(mode=>document.querySelector('#mapViewport').dataset.mapMode===mode,flat?'flat':'three');
  const who=id=>page.locator('#directorPeople [data-follow="'+id+'"]');
  const pin=page.locator('[data-director-person]');
  const click=id=>page.locator('#'+id).click();
  async function verify(id,label) {
    assert.equal(await map.getAttribute('data-playing'),'false');
    assert.equal(await who(id).getAttribute('aria-pressed'),'true');
    if(label){
      await pin.waitFor({state:'visible'});
      assert.equal(await pin.getAttribute('data-director-person'),id);
      assert.equal(await pin.textContent(),label);
      assert.equal(await page.locator('.marker.place[hidden]').count(),0);
    }else{
      assert.equal(await pin.count(),0);
      assert.match(await page.locator('#directorPeople [role=status]').textContent(),/本拍无可靠位置/);
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await page.goto(root+'?director=1&scene=s10');await ready();
  await click('directorPlay');
  assert.equal(await map.getAttribute('data-playing'),'true');
  await who('sohyeon').press('Enter');
  await verify('sohyeon','昭显世子 · 三田渡一带');
  assert.doesNotMatch(await page.locator('#directorPeople').textContent(),/盛京|为质/);
  await click('directorNext');await verify('sohyeon','昭显世子 · 盛京（沈阳）');
  await click('overview');await click('resetView');await verify('sohyeon','昭显世子 · 盛京（沈阳）');
  await click('directorPrev');await verify('sohyeon','昭显世子 · 三田渡一带');
  await who('hongtaiji').click();await verify('hongtaiji','皇太极 · 三田渡一带');
  await click('directorNext');await verify('hongtaiji');
  await click('nextScene');await verify('hongtaiji');
  assert.doesNotMatch(await page.locator('#directorPeople').textContent(),/三田渡|盛京/);
  await click('prevScene');await verify('hongtaiji','皇太极 · 三田渡一带');
  await page.locator('#timeline [data-index="14"]').click();
  await verify('hongtaiji');
  assert.equal(await who('zu').count(),0);
  await who('hong').click();await verify('hong','洪承畴 · 松山一带');
  await click('directorNext');await verify('hong');
  await who('zu').click();await verify('zu','祖大寿 · 锦州');
  await click('directorPrev');await verify('zu');
  await who('zu').click();assert.equal(await pin.count(),0);
  assert.equal(await who('zu').count(),0);
  await page.goto(root+'?scene=s10');await ready();
  assert.equal(await page.locator('#directorPeople').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS',width,flat?'flat':'three','current-only follow, explicit pause, rewind, unresolved, legacy isolation');
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    for(const args of [[320,568,true],[1280,720,false],[390,844,false]])await check(browser,...args);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
