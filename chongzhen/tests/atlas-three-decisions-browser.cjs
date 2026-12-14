/* Serve the repository root, not dist. BASE_URL=http://127.0.0.1:8000 CHROMIUM_PATH=...
   node chongzhen/tests/atlas-three-decisions-browser.cjs
   Source preview: six full traversals, not public release or human sign-off.
   The expected track is independent of both the compiler and campaign plan. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const url=(process.env.BASE_URL||'http://127.0.0.1:8000').replace(/\/$/,'')+(process.env.PACKAGED==='1'?'/chongzhen/':'/chongzhen/?director=1');
const key='storymap:campaign:chongzhen-letters:v1';
const scenes=[
  's01 accession beyond-pass two-centres','s02 liaoxi hunger two-dossiers',
  's03 mainland island two-islands','s04 alarm summoned custody',
  's05 summons sentence still-here','s06 supplies pledge return',
  's07 dengzhou liaoluo dayuan','s08 steppe mausoleum two-horizons',
  's09 dynasty shaanxi parallel','s10 meeting hostage beijing-ledger',
  's11 summons julu','s12 submission return','s12b drought henan',
  's13 luoyang xiangyang','s14 songshan jinzhou','s15 huanghe kaifeng earlier-memo',
  's16 xiangyang wuchang two-cities','s17 shengjing tongguan two-records',
  's18 xian taiyuan beijing','s19 before after'
];
const decisions=[
  {id:'first-dossier',at:'s02/two-dossiers',due:'s10/beijing-ledger',options:['liaoxi','shanbei']},
  {id:'relief-ledger',at:'s12b/henan',due:'s15/kaifeng',options:['register','household']},
  {id:'unposted-letter',at:'s18/beijing',due:'s19/after',options:['heir','court']}
];
const signals={liaoxi:'书吏翻出辽西册',shanbei:'书吏翻出陕北册',register:'册中没有姓名',
  household:'推不到全城',heir:'摊开那封家书',court:'批语下方仍有一片空白'};

// Exercise the mounted navigation buttons, not session APIs or timeline jumps.
// Read the synchronous DOM publication after each step; the separate layout
// suite owns animated camera settling and overlap checks.
function read(action){
  const $=id=>document.getElementById(id), txt=id=>$(id)?.textContent.trim()||'';
  const all=q=>Array.from(document.querySelectorAll(q));
  if(action){
    const button=$(action);
    if(!button?.checkVisibility()||button.disabled||button.closest('[inert]'))throw Error('Blocked '+action);
    button.click();
  }
  const m=$('mapViewport'),surface=document.querySelector('#terrainCanvas canvas')||$('flatSurface');
  window.testAtlas??={map:m,surface};
  const {sceneId,beatId,mapMode,playing}=m.dataset;
  return {
    same:!!surface && m===window.testAtlas.map && surface===window.testAtlas.surface,
    extra:all('iframe,#roleplayDialog,#openRoleplay').length,
    mode:mapMode,playing,next:$('directorNext').disabled,last:$('nextScene').disabled,
    facts:{cue:sceneId+'/'+beatId,title:txt('sceneTitle'),summary:txt('sceneSummary'),
      date:txt('sceneDate'),badge:txt('previewBadge'),labels:all('.marker.place').map(n=>n.textContent),
      cards:all('.evidence-card').map(n=>n.dataset.claim),
      follow:all('#directorPeople [data-follow]').map(n=>n.dataset.follow)},
    options:all('[data-campaign-choice]').map(n=>[n.dataset.campaignChoice,n.textContent]),
    clipped:all('[data-campaign-choice],#campaignSkip').filter(n=>{
      const r=n.getBoundingClientRect();
      return !r.width||!r.height||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1;
    }).map(n=>n.textContent),
    dossier:all('.campaign-papers').map(x=>({ kept:x.dataset.kept, returned:x.dataset.returned,
      pages:[...x.children].map(n=>[n.className,n.querySelector('b').textContent,n.querySelector('span').textContent]) })),
    panel:txt('campaignPanel'),response:txt('campaignFeedback'),review:txt('campaignReview'),
    callbacks:all('#campaignCallback').map(n=>[n.textContent,n.checkVisibility()]),
    finish:!!$('campaignFinish'),end:!!$('campaignEnding')
  };
}
async function run(browser,flat,route){
  const mode=flat?'flat':'three',tag=mode+'/'+['A','B','skip'][route];
  const page=await browser.newPage({viewport:flat?{width:390,height:844}:{width:1280,height:720},
    hasTouch:flat,isMobile:flat,reducedMotion:flat?'reduce':'no-preference'});
  const docs=[],errors=[],trail=[],choices=[],labels=[],replies=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.context().on('request',r=>{if(r.resourceType()==='document')docs.push(r.url());});
  if(flat)await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type.startsWith('webgl')?null:get.call(this,type,...args);
    };
  });
  const ready=()=>page.waitForFunction(mode=>{
    const m=document.getElementById('mapViewport')?.dataset;
    return m?.mapMode===mode&&!m.interrupted;
  },mode,{polling:50,timeout:45000});
  const click=q=>flat?page.locator(q).tap():page.locator(q).click();
  const saved=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  function checkDossier(papers,option,returned){
    if(!option){assert.deepEqual(papers,[]);return;}
    assert.deepEqual(papers,[{kept:option,returned:String(returned),pages:[
      option==='liaoxi'?['kept','辽西册','宁远旧账 · 留有细目']:['tab','辽西册','仅题签'],
      option==='shanbei'?['kept','陕北册','收成一页 · 记有歉收']:['tab','陕北册','仅题签']
    ]}]);
  }
  async function check(cue,action=null){
    const s=await page.evaluate(read,action),where=tag+' '+cue;
    assert.deepEqual([s.facts.cue,s.same,s.extra,s.mode,s.playing],[cue,true,0,mode,'false'],where);
    assert.ok(s.facts.title&&s.facts.summary&&s.facts.labels.length,where+' missing story or map');
    const due=decisions.find(d=>d.due===cue)?.options[route];
    if(cue==='s10/beijing-ledger')checkDossier(s.dossier,due,true);
    else if(cue!=='s02/two-dossiers')checkDossier(s.dossier,null,false);
    assert.equal(s.callbacks.length,due?1:0,where+' callback timing');
    if(due){
      const [[text,visible]]=s.callbacks;
      assert.ok(visible&&text.includes(signals[due]),where+' wrong callback: '+text);
      assert.ok(s.review.includes(replies[decisions.findIndex(d=>d.due===cue)]),where+' wrong old page');
    }else assert.equal(s.review,'',where+' early review');
    for(const [id,phrase] of Object.entries(signals)){
      if(id!==due)assert.ok(!s.panel.includes(phrase),where+' leaked '+id);
      assert.ok(!JSON.stringify(s.facts).includes(phrase),where+' fiction in history');
    }
    if(s.panel)assert.match(s.panel,/创作推演.*非史(?:料原话|实)/,where);
    return s;
  }
  try{
    await page.goto(url);await ready();
    assert.equal(await page.locator('#timeline button').count(),20);
    for(const [i,row] of scenes.entries()){
      const [scene,...beats]=row.split(' ');
      for(const [j,beat] of beats.entries()){
        const cue=scene+'/'+beat,where=tag+' '+cue;
        const s=await check(cue,j?'directorNext':i?'nextScene':null);
        assert.deepEqual([s.next,s.last,s.finish,s.end],
          [j===beats.length-1,i===scenes.length-1,cue==='s19/after',false],where+' navigation');
        const d=decisions.find(d=>d.at===cue);
        assert.deepEqual(s.options.map(([id])=>id),d?.options||[],where+' unexpected prompt');
        if(d){
          assert.deepEqual(s.clipped,[],where+' choices outside viewport');
          const id=d.options[route];
          await click(id?'[data-campaign-choice="'+id+'"]':'#campaignSkip');
          const result=await check(cue);
          assert.deepEqual(result.facts,s.facts,where+' changed history');
          checkDossier(result.dossier,d.id==='first-dossier'?id:null,false);
          if(id){
            const label=s.options[route][1];
            assert.ok(result.response.startsWith(label+' · '),where+' missing response');
            choices.push([d.id,id]);labels.push(label);replies.push(result.response.slice(label.length+3));
            assert.ok(replies.at(-1),where+' empty reply');
          }else assert.equal(result.response,'',where+' invented choice');
          assert.deepEqual((await saved()).choices,choices,where+' checkpoint');
        }
        if(cue==='s08/mausoleum'&&route===0){
          const record=await saved();
          await page.reload();await ready();
          await check('s01/accession');
          assert.deepEqual(await saved(),record,where+' refresh overwrote checkpoint');
          await click('#campaignResume');
          assert.deepEqual((await check(cue)).facts,s.facts,where+' resume');
          assert.deepEqual(await saved(),record,where+' resume changed save');
        }
        if(cue==='s10/meeting')assert.deepEqual(s.facts.cards,['hongtaiji-meeting','injo-siege']);
        if(cue==='s10/hostage')assert.deepEqual(s.facts.cards,['sohyeon-hostage']);
        if(cue==='s10/beijing-ledger'){
          const {labels,cards,follow,badge}=s.facts;
          assert.deepEqual({labels,cards,follow,badge},{labels:['北京'],cards:[],follow:[],badge:'编排稿 · 待核'},where);
          assert.deepEqual((await check('s10/hostage','directorPrev')).facts,trail.at(-1),where+' rewind');
          assert.deepEqual((await check(cue,'directorNext')).facts,s.facts,where+' replay');
        }
        if(scene==='s19'){
          assert.deepEqual(s.facts.labels,[j?'大顺·北京':'明·北京','大顺·西安','明·南京留都']);
          assert.deepEqual(s.facts.cards,j?['beijing-shun','xian-founded','nanjing-ming']:[]);
        }
        trail.push(s.facts);
      }
    }
    assert.equal(trail.length,54);
    assert.equal((await saved()).finished,false,tag+' auto-finished');
    await click('#campaignFinish');
    const end=await check('s19/after');
    assert.deepEqual(end.facts,trail.at(-1));
    assert.ok(end.end&&!end.finish&&await page.locator('#campaignEnding').isVisible());
    assert.equal((end.panel.match(/未留折页/g)||[]).length,3-choices.length);
    labels.forEach((label,i)=>assert.ok(end.panel.includes(label+'：'+replies[i]),tag+' missing '+label));
    assert.deepEqual((await saved()).choices,choices);
    assert.equal((await saved()).finished,true);
    if(route!==0){
      await click('#campaignPanel button:text-is("回看第 2 幕")');
      assert.deepEqual((await check('s02/two-dossiers')).facts,trail.find(f=>f.cue==='s02/two-dossiers'));
      assert.equal((await saved()).finished,true,'read-only review lost completion');
      await check('s02/hunger','directorPrev');
      await page.reload();await ready();
      assert.deepEqual((await saved()).choices,choices);
      await click('#campaignResume');
      assert.ok(!(await check('s02/hunger')).end);
      assert.equal((await saved()).finished,true);
      await click('#campaignReturn');
      assert.equal((await check('s19/after')).panel,end.panel);
      if(route===2){
        await click('#campaignPanel button:text-is("回看第 2 幕")');
        await click('[data-campaign-choice="liaoxi"]');
        assert.equal((await saved()).finished,true,'filling skipped choice must confirm');
        await click('#campaignCancel');
        assert.deepEqual((await saved()).choices,[]);
        await click('#campaignReturn');
        assert.equal((await check('s19/after')).panel,end.panel);
      }
    }
    if(route===1){
      // Only after the explicit ending, use its own review control. Revising
      // the first page must not silently retain the last two decisions.
      await click('#campaignPanel button:text-is("回看第 2 幕")');
      const first=await check('s02/two-dossiers');
      assert.ok(first.response.includes(replies[0]));
      checkDossier(first.dossier,'shanbei',false);
      assert.deepEqual(first.facts,trail.find(f=>f.cue==='s02/two-dossiers'));
      await click('[data-campaign-choice="liaoxi"]');
      assert.match((await check('s02/two-dossiers')).panel,/清除后面 2 项选择/);
      assert.deepEqual((await saved()).choices,choices,'branch changed before confirmation');
      await click('#campaignConfirm');
      const revised=await check('s02/two-dossiers');
      assert.deepEqual(revised.facts,first.facts);
      checkDossier(revised.dossier,'liaoxi',false);
      assert.ok(revised.response&&!replies.some(r=>revised.panel.includes(r)));
      assert.deepEqual((await saved()).choices,[['first-dossier','liaoxi']]);
      assert.equal((await saved()).finished,false);
    }
    assert.deepEqual(docs,[url,url],tag+' unexpected document');
    assert.deepEqual(errors,[]);
    console.log('PASS',tag,'20 scenes / 54 cues,',choices.length,'choices + callbacks, explicit ending');
    return trail;
  }finally{await page.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    let baseline;
    for(const flat of [true,false])for(const route of [0,1,2]){
      const facts=await run(browser,flat,route);
      baseline??=facts;
      assert.deepEqual(facts,baseline,'a choice or renderer changed the factual publication');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
