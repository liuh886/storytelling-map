/* Serve the repository root, not dist: python -m http.server 8000
   BASE_URL=http://127.0.0.1:8000 CHROMIUM_PATH=... node chongzhen/tests/atlas-campaign-e2e.cjs
   Two optional fiction decisions in the director preview; not a full game/release gate. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const url=(process.env.BASE_URL||'http://127.0.0.1:8000').replace(/\/$/,'')+'/chongzhen/?director=1';
const key='storymap:campaign:chongzhen-letters:v1';
const paths=[['register','heir'],['household','court'],[null,null]];
const signals={register:'册中没有姓名',household:'推不到全城',heir:'摊开那封家书',court:'批语下方仍有一片空白'};

function inspect(){
  const $=id=>document.getElementById(id), text=id=>$(id)?.textContent.trim()||'';
  const map=$('mapViewport'), surface=document.querySelector('#terrainCanvas canvas')||$('flatSurface');
  window.testMap??=map;window.testSurface??=surface;
  const {sceneId,beatId,playing,interrupted}=map.dataset;
  return {
    same:!!surface&&map===testMap&&surface===testSurface,
    sceneId,beatId,playing,interrupted,wide:document.documentElement.scrollWidth>innerWidth+1,
    facts:{
      title:text('sceneTitle'),summary:text('sceneSummary'),date:text('sceneDate'),badge:text('previewBadge'),
      labels:[...document.querySelectorAll('.marker.place')].map(n=>n.textContent),
      claims:[...document.querySelectorAll('.evidence-card')].map(n=>n.dataset.claim)
    },
    panel:text('campaignPanel'),feedback:text('campaignFeedback'),callback:text('campaignCallback'),
    writes:window.testWrites.splice(0).join('\n'),
    choices:[...document.querySelectorAll('[data-campaign-choice]')].map(n=>n.dataset.campaignChoice),
    keys:Object.keys(localStorage),legacy:window.testLegacy,
    embedded:document.querySelectorAll('iframe,#roleplayDialog,#openRoleplay').length
  };
}
async function run(browser,flat,[first,last]){
  const width=flat?390:1280, tag=[width,first||'skip',last||'skip'].join('/');
  const p=await browser.newPage({viewport:{width,height:flat?844:720},
    isMobile:flat,hasTouch:flat,reducedMotion:flat?'reduce':'no-preference'});
  p.setDefaultTimeout(15000);
  p.setDefaultNavigationTimeout(45000);
  const docs=[],errors=[],trail=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.context().on('request',r=>{if(r.resourceType()==='document')docs.push(r.url());});
  await p.addInitScript(forceFlat=>{
    if(forceFlat){
      const get=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
        return type.startsWith('webgl')?null:get.call(this,type,...args);
      };
    }
    window.testLegacy=[];window.testWrites=[];
    for(const op of ['getItem','setItem','removeItem']){
      const original=Storage.prototype[op];
      Storage.prototype[op]=function(k,...rest){
        if(/twoCapitals|storymap:palace/i.test(k))window.testLegacy.push([op,k]);
        return original.call(this,k,...rest);
      };
    }
    // Catch transient future callback text as well as hidden DOM.
    new MutationObserver(records=>{
      for(const r of records){
        const el=r.target.nodeType===1?r.target:r.target.parentElement;
        if(!el?.closest('body')||el.closest('script,style'))continue;
        if(r.type==='characterData')window.testWrites.push(r.target.data);
        for(const n of r.addedNodes)window.testWrites.push(n.textContent);
      }
    }).observe(document,{subtree:true,childList:true,characterData:true});
  },flat);
  const click=selector=>flat?p.locator(selector).tap():p.locator(selector).click();
  const jump=i=>click('#timeline button[data-index="'+i+'"]');
  const next=()=>click('#directorNext');
  const saved=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const ready=()=>p.waitForFunction(mode=>{
    const m=document.getElementById('mapViewport')?.dataset;
    return m?.mapMode===mode&&!m.interrupted;
  },flat?'flat':'three',{polling:50,timeout:45000});
  async function check(scene,beat,expected=null){
    const s=await p.evaluate(inspect),where=tag+' '+scene+'/'+beat;
    assert.deepEqual([s.sceneId,s.beatId,s.playing],[scene,beat,'false'],where);
    assert.ok(s.same&&!s.wide&&!s.embedded,where+' atlas replaced, embedded or overflowing');
    assert.deepEqual(s.legacy,[],where+' touched standalone save');
    assert.equal(s.keys.some(k=>/twoCapitals|storymap:palace/i.test(k)),false);
    assert.equal(s.facts.badge,['s14','s19'].includes(scene)?'分镜预演':'编排稿 · 待核',where);
    assert.doesNotMatch(s.panel,/完整游戏|全幕可玩|全篇互动|史实还原|通关全篇/);
    if(expected){
      assert.ok(s.callback.includes(signals[expected]),where+' wrong callback: '+s.callback);
      assert.ok(await p.locator('#campaignCallback').isVisible());
      assert.match(s.panel,/创作推演.*非史(?:料原话|实)/);
    }else assert.equal(s.callback,'',where+' premature callback');
    for(const [id,fragment] of Object.entries(signals)){
      if(id!==expected)assert.ok(!(s.panel+s.writes).includes(fragment),where+' leaked '+id);
      assert.ok(!JSON.stringify(s.facts).includes(fragment),where+' fiction in history');
    }
    return s;
  }
  async function decide(scene,beat,alternatives,selected){
    const s=await check(scene,beat);
    assert.deepEqual(s.choices,alternatives,tag+' expected two options on the map');
    assert.match(s.panel,/创作推演.*非史(?:料原话|实)/);
    if(selected){
      const button='[data-campaign-choice="'+selected+'"]';
      if(!flat&&selected==='register'){
        await p.locator(button).focus();
        await p.keyboard.press('Enter');
      }else await click(button);
    }else if(scene==='s12b')await click('#campaignSkip');
    const updated=await check(scene,beat);
    assert.deepEqual(updated.facts,s.facts,tag+' decision changed history');
    assert.equal(!!updated.feedback,!!selected,tag+' response');
    if(selected)assert.ok(await p.locator('#campaignFeedback').isVisible());
    trail.push(s.facts);
  }
  async function resume(scene,beat,expected){
    const record=await saved();
    assert.deepEqual([record.sceneId,record.beatId],[scene,beat]);
    await p.reload();await ready();
    const start=await check('s01','accession');
    assert.ok(!start.feedback&&!start.choices.length);
    assert.ok(await p.locator('#campaignResume').isVisible());
    await jump(12);await next();
    const browsing=await check('s12b','henan');
    assert.ok(!browsing.feedback&&!browsing.choices.length,'browsing must not edit an existing save');
    assert.deepEqual(await saved(),record,'preview clobbered save');
    await click('#campaignResume');
    const restored=await check(scene,beat,expected);
    assert.deepEqual(await saved(),record,'resume rewrote save');
    return restored;
  }
  try{
    await p.goto(url);await ready();
    await check('s01','accession');
    await jump(12);await check('s12b','drought');await next();
    await decide('s12b','henan',['register','household'],first);
    await click('#nextScene');await check('s13','luoyang');
    await click('#nextScene');await check('s14','songshan');
    if(!flat)await click('#directorPlay');
    await click('#evidencePanel > summary');
    await p.waitForFunction(()=>document.getElementById('mapViewport').dataset.interrupted.includes('overlay'));
    await p.keyboard.press('ArrowRight');
    await check('s14','songshan');
    assert.ok(await p.locator('#nextScene').isDisabled());
    await click('#evidencePanel > summary');
    await p.waitForFunction(()=>!document.getElementById('mapViewport').dataset.interrupted);
    await check('s14','songshan');
    await click('#nextScene');await check('s15','huanghe');await next();
    const kaifeng=await check('s15','kaifeng',first);
    trail.push(kaifeng.facts);
    if(first==='register')assert.deepEqual((await resume('s15','kaifeng',first)).facts,kaifeng.facts);
    await jump(18);await check('s18','xian');await next();await check('s18','taiyuan');await next();
    await decide('s18','beijing',['heir','court'],last);
    if(last==='court')assert.ok((await resume('s18','beijing',null)).feedback);
    assert.deepEqual((await saved()).choices,first?[['relief-ledger',first],['unposted-letter',last]]:[]);
    await click('#nextScene');
    const before=await check('s19','before');
    assert.deepEqual(before.facts.labels,['明·北京','大顺·西安','明·南京留都']);
    assert.deepEqual(before.facts.claims,[]);
    await next();
    const after=await check('s19','after',last);
    assert.deepEqual(after.facts.labels,['大顺·北京','大顺·西安','明·南京留都']);
    assert.deepEqual(after.facts.claims,['beijing-shun','xian-founded','nanjing-ming']);
    trail.push(before.facts,after.facts);
    await click('#directorPrev');
    assert.deepEqual((await check('s19','before')).facts,before.facts);
    await next();await check('s19','after',last);
    await click('#campaignFinish');
    const end=await check('s19','after',last);
    assert.ok(await p.locator('#campaignEnding').isVisible());
    assert.equal((end.panel.match(/未留折页/g)||[]).length,last?0:2);
    assert.equal((await saved()).finished,true);
    await click('#campaignRestart');
    await p.keyboard.press('ArrowLeft');
    await check('s19','after');
    assert.equal((await saved()).finished,true,'restart must require confirmation');
    await click('#campaignConfirm');
    await check('s01','accession');
    assert.deepEqual(await saved(),{version:1,story:'chongzhen-letters',sceneId:'s01',
      beatId:'accession',choices:[],finished:false});
    await jump(15);await next();await check('s15','kaifeng');
    assert.deepEqual(docs,first?[url,url]:[url],'unexpected navigation or standalone frame');
    assert.deepEqual(errors,[]);
    console.log('PASS',tag,flat?'2D':'WebGL','same map; choices, callbacks, evidence, rewind, restart');
    return trail;
  }catch(error){
    console.error(tag,errors,await p.evaluate(()=>[document.querySelector('#mapViewport')?.dataset.sceneId,
      document.querySelector('#mapViewport')?.dataset.beatId,document.querySelector('#campaignPanel')?.innerText]));
    throw error;
  }finally{await p.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    let baseline;
    for(const flat of [false,true])for(const choices of paths){
      const facts=await run(browser,flat,choices);
      baseline??=facts;
      assert.deepEqual(facts,baseline,'choices or renderer changed the factual atlas');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
