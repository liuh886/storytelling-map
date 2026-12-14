const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const AtlasCampaign=require('../atlas-campaign.js');
const Compiler=require('../atlas-narrative-compiler.js');
const Director=require('../atlas-director-session.js');

const context=vm.createContext({window:{}});
for(const file of ['evidence/generated-scenes.js','story-data.js']){
  vm.runInContext(fs.readFileSync(require.resolve('../'+file),'utf8'),context);
}
const {CHONGZHEN_STORY:story,STORYMAP_EVIDENCE:evidence}=JSON.parse(JSON.stringify(context.window));
const compiled=Compiler.compile(story,{evidence});
// Test copy only. It does not become game dialogue, a source, or a completed storyboard.
const plan={
  version:1,id:'chongzhen-journey-test',
  scenes:compiled.scenes.map(scene=>({id:scene.id,beats:scene.beats.map(beat=>beat.id)})),
  decisions:[{
    id:'first-dossier',sceneId:'s02',beatId:'legacy',
    prompt:'创作推演｜今夜先细问哪一册？',
    options:[
      {id:'liaoxi',label:'细看辽西册',feedback:'折起辽西册的一页。',
        callback:{sceneId:'s10',beatId:'legacy',text:'先翻过的辽西册回到案头。'}},
      {id:'shanbei',label:'细看陕北册',feedback:'折起陕北册的一页。',
        callback:{sceneId:'s10',beatId:'legacy',text:'先翻过的陕北册回到案头。'}}
    ]
  }]
};
const address=projection=>[projection.render.sceneId,projection.render.beatId];
const storage=()=>{
  const data=new Map();
  return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
};

test('full route: three journeys share the exact historical atlas, but remember different choices',()=>{
  assert.equal(plan.scenes.length,20);
  function journey(option){
    const disk=storage();
    let campaign=AtlasCampaign.create(plan,{storage:disk});
    const trace=[],callbacks=[];
    const director=Director.create(compiled,{rawScenes:story.scenes,evidence,reducedMotion:true,
      onChange:projection=>{
        trace.push(projection);
        // The map director is the one source for current chapter/beat.
        const next=campaign.select(...address(projection));
        if(projection.render.sceneId==='s02'&&option) campaign.choose(option);
        if(next.callbacks.length)callbacks.push(...next.callbacks.map(c=>[projection.render.sceneId,c.text]));
      }});
    for(const scene of plan.scenes){
      director.select(scene.id);
      for(let i=1;i<scene.beats.length;i++)director.seek(i);
      if(scene.id==='s08'){
        campaign=AtlasCampaign.create(plan,{storage:disk});
        assert.equal(campaign.view().sceneId,'s08');
        assert.equal(campaign.view().beatId,'legacy');
      }
    }
    assert.deepEqual(address(trace.at(-1)),['s19','after']);
    assert.equal(trace.at(-1).render.changes.length,1);
    assert.equal(trace.at(-1).render.changes[0].side,'shun');
    assert.equal(campaign.view().canNext,false);
    assert.equal(campaign.view().canFinish,true);
    assert.equal(campaign.view().finished,false);
    campaign.finish();
    assert.equal(AtlasCampaign.create(plan,{storage:disk}).view().finished,true);
    director.destroy();
    return {trace,callbacks};
  }
  const a=journey('liaoxi'), b=journey('shanbei'), skipped=journey();
  assert.equal(a.trace.length,21);
  assert.deepEqual(a.trace,b.trace);
  assert.deepEqual(a.trace,skipped.trace);
  assert.deepEqual(a.callbacks,[['s10','先翻过的辽西册回到案头。']]);
  assert.deepEqual(b.callbacks,[['s10','先翻过的陕北册回到案头。']]);
  assert.deepEqual(skipped.callbacks,[]);
});

test('three candidate conversations bind to the 54 real cues and never change historical output',async()=>{
  const {score,windows}=await import('../atlas-director-score.js');
  const {campaignPlan}=await import('../atlas-campaign-content.js');
  const authored=Compiler.compile(story,{evidence,score});
  const actual=campaignPlan(authored);
  assert.equal(actual.scenes.length,20);
  assert.deepEqual(actual.decisions.map(d=>[d.sceneId,d.beatId]),[['s02','two-dossiers'],['s12b','henan'],['s18','beijing']]);
  assert.deepEqual(actual.decisions.map(d=>d.options.map(o=>o.callback.sceneId+'/'+o.callback.beatId)),
    [['s10/beijing-ledger','s10/beijing-ledger'],['s15/kaifeng','s15/kaifeng'],['s19/after','s19/after']]);
  function play(options){
    const disk=storage(), game=AtlasCampaign.create(actual,{storage:disk});
    const historical=[],callbacks=[];
    const director=Director.create(authored,{rawScenes:story.scenes,evidence,windows,reducedMotion:true,
      onChange(publication){
        const state=game.select(...address(publication));
        historical.push(publication);
        const decision=state.decision;
        if(decision && options[decision.id])game.choose(options[decision.id]);
        if(state.callbacks.length)callbacks.push([state.sceneId,state.beatId,state.callbacks.map(c=>c.text)]);
      }});
    for(const scene of actual.scenes){
      director.select(scene.id);
      for(let i=1;i<scene.beats.length;i++)director.seek(i);
    }
    assert.equal(historical.length,54);
    assert.equal(game.view().canFinish,true);
    game.finish();
    const restored=AtlasCampaign.create(actual,{storage:disk}).view();
    assert.equal(restored.finished,true);
    assert.deepEqual([restored.sceneId,restored.beatId],['s19','after']);
    // Inspect every foldout, including skipped decisions. A reload must keep
    // the reading cursor without leaking the remainder of the ending journal.
    for (const d of actual.decisions) {
      const review=AtlasCampaign.create(actual,{storage:disk});
      const page=review.select(d.sceneId,d.beatId);
      assert.equal(page.finished,true);
      assert.equal(page.canFinish,false);
      assert.ok(page.journal.every(entry=>actual.decisions.findIndex(row=>row.id===entry.decisionId)<=actual.decisions.indexOf(d)));
      const reopened=AtlasCampaign.create(actual,{storage:disk});
      assert.deepEqual(reopened.view(),page);
      if(page.choice) assert.deepEqual(reopened.choose(page.choice.id),page);
      reopened.previous();
      reopened.next();
      assert.deepEqual(reopened.select('s19','after'),restored);
    }
    director.destroy();
    return {historical,callbacks};
  }
  const left=play({'first-dossier':'liaoxi','relief-ledger':'register','unposted-letter':'heir'});
  const right=play({'first-dossier':'shanbei','relief-ledger':'household','unposted-letter':'court'});
  const skipped=play({});
  assert.deepEqual(left.historical,right.historical);
  assert.deepEqual(left.historical,skipped.historical);
  for(const trace of [left,right])assert.deepEqual(trace.callbacks.map(row=>row.slice(0,2)),
    [['s10','beijing-ledger'],['s15','kaifeng'],['s19','after']]);
  assert.notDeepEqual(left.callbacks,right.callbacks);
  assert.deepEqual(skipped.callbacks,[]);
  // Three independent decisions, each with two options or no choice.
  let paths=0;
  for(const first of [null,'liaoxi','shanbei'])
    for(const second of [null,'register','household'])
      for(const third of [null,'heir','court']){
        const branch=play({'first-dossier':first,'relief-ledger':second,'unposted-letter':third});
        assert.deepEqual(branch.historical,skipped.historical);
        assert.deepEqual(branch.callbacks.map(row=>row.slice(0,2)),[
          ...(first?[['s10','beijing-ledger']]:[]),
          ...(second?[['s15','kaifeng']]:[]),
          ...(third?[['s19','after']]:[])
        ]);
        paths++;
      }
  assert.equal(paths,27);

  // Previous source-preview saves are still usable after the extra cut.
  const oldPlan=structuredClone(actual);
  oldPlan.decisions.shift();
  oldPlan.scenes.find(s=>s.id==='s10').beats.pop();
  const disk=storage();
  const old=AtlasCampaign.create(oldPlan,{storage:disk});
  old.select('s12b','henan');
  old.choose('register');
  old.select('s15','kaifeng');
  const current=AtlasCampaign.create(actual,{storage:disk});
  assert.equal(current.restored,true);
  assert.deepEqual([current.view().sceneId,current.view().beatId],['s15','kaifeng']);
  assert.deepEqual(current.view().journal.map(j=>j.id),['register']);
  assert.equal(current.select('s10','beijing-ledger').callbacks.length,0);
});
