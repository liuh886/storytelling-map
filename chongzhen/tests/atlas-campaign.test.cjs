const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const Campaign=require('../atlas-campaign.js');

function sample() {
  return {version:1,id:'court',scenes:[{id:'s01',beats:['letter','night']},{id:'s02',beats:['dawn']}],
    decisions:[
      {id:'letter',sceneId:'s01',beatId:'letter',prompt:'召谁来谈？',options:[
        {id:'ask',label:'召见',feedback:'案前多一盏灯。',callback:{sceneId:'s02',beatId:'dawn',text:'启封回信。'}},
        {id:'wait',label:'缓一缓',feedback:'把信压在砚旁。'}]},
      {id:'night',sceneId:'s01',beatId:'night',prompt:'要写下什么？',options:[
        {id:'reply',label:'亲笔',feedback:'放下朱笔。'},
        {id:'scribe',label:'请人代笔',feedback:'把纸递出去。'}]}
    ]};
}
function memory() {
  const map=new Map();
  return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
}
test('manual moves, optional choices, revisiting and exploration do not expose future replies',()=>{
  const storage=memory(), plan=sample(), game=Campaign.create(plan,{storage});
  plan.decisions[0].options[0].label='mutated';
  assert.equal(game.view().decision.options[0].label,'召见');
  assert.equal(game.view().canPrev,false);
  assert.equal(game.finish().finished,false);
  assert.throws(()=>game.choose('scribe'));
  assert.throws(()=>game.select('s02','night'));
  assert.equal(game.next().beatId,'night'); // no choice required
  assert.deepEqual(game.next().callbacks,[]);
  assert.equal(game.select('s01').beatId,'letter');
  const first=game.choose('ask');
  assert.ok(Object.isFrozen(first.decision.options[0]));
  assert.ok(Object.isFrozen(first.journal[0]));
  assert.equal(first.choice.feedback,'案前多一盏灯。');
  assert.doesNotMatch(JSON.stringify(first),/启封回信|放下朱笔/);
  const before=game.explore(true);
  assert.equal(before.canNext,false);
  assert.deepEqual(game.next(),before);
  assert.deepEqual(game.select('s02'),before);
  assert.deepEqual(game.choose('wait'),before);
  assert.deepEqual(game.explore(false),first);
  game.next();
  game.choose('reply');
  assert.deepEqual(game.next().callbacks,[{decisionId:'letter',text:'启封回信。'}]);
  assert.equal(game.previous().beatId,'night');
  assert.equal(game.previous().journal.length,1);
  game.choose('wait');
  assert.equal(game.next().choice,null);
  assert.deepEqual(game.next().callbacks,[]);
});
test('last beat holds until explicit finish, saves only references and resumes one journey',()=>{
  const storage=memory(), open=()=>Campaign.create(sample(),{storage});
  const a=open();
  a.choose('ask');
  const middle=a.next();
  assert.deepEqual(open().view(),middle);
  const last=a.next();
  assert.equal(last.canNext,false);
  assert.equal(last.canFinish,true);
  assert.equal(last.finished,false);
  assert.deepEqual(a.next(),last);
  a.explore();
  assert.equal(a.finish().finished,false);
  a.explore(false);
  const end=a.finish();
  assert.ok(end.finished && !end.canFinish);
  assert.equal(storage.map.size,1);
  assert.doesNotMatch([...storage.map.values()][0],/启封回信|召见|feedback|callback|exploring|verified/);
  assert.deepEqual(open().view(),end);
  const review=a.previous();
  assert.equal(review.finished,true);
  assert.equal(review.atEnding,false);
  assert.deepEqual(open().view(),review);
  assert.deepEqual(a.next(),end);
  assert.deepEqual(open().view(),end);
  a.restart();
  assert.equal(open().view().journal.length,0);
  assert.equal(open().view().beatId,'letter');
});
test('invalid saves cannot grant claims, future status or synthetic outcomes',()=>{
  const storage=memory(), open=()=>Campaign.create(sample(),{storage});
  open().choose('ask');
  const [[key,raw]]=[...storage.map];
  for(const patch of [{version:2},{story:'other'},{sceneId:'s02'},{beatId:'bogus'},{finished:true},{review:{sceneId:'s01',beatId:'night'}},
    {verified:true},{choices:[['letter','ask'],['letter','wait']]},{choices:[['letter','unknown']]}]) {
    storage.setItem(key,JSON.stringify({...JSON.parse(raw),...patch}));
    assert.equal(open().view().choice,null);
    assert.deepEqual(open().view().journal,[]);
  }
  storage.setItem(key,'{');
  assert.equal(open().view().beatId,'letter');
});
test('quota, blocked storage and stale tabs fail to memory, without overwriting newer progress',()=>{
  const storage=memory(), a=Campaign.create(sample(),{storage}), b=Campaign.create(sample(),{storage});
  a.choose('ask');
  assert.equal(b.next().conflict,true);
  assert.equal(b.view().persistent,false);
  assert.equal(Campaign.create(sample(),{storage}).view().choice.id,'ask');
  for(const s of [null,{getItem(){throw Error('blocked');}},{getItem:()=>null,setItem(){throw Error('quota');}}]) {
    const local=Campaign.create(sample(),{storage:s});
    assert.equal(local.choose('ask').persistent,false);
    local.next();
    assert.equal(local.next().callbacks.length,1);
  }
});
test('invalid plans cannot inject evidence, mutate cities or refer to earlier callbacks',()=>{
  for(const mutate of [
    p=>p.version=2, p=>p.scenes.push(p.scenes[0]), p=>p.scenes[0].beats.push('letter'),
    p=>p.decisions[0].options[0].callback={sceneId:'s01',beatId:'letter',text:'too early'},
    p=>p.decisions[0].options[0].claimIds=['authority'], p=>p.decisions[0].options[0].cities=[],
    p=>p.decisions[0].options[0].id='wait', p=>p.decisions[1].sceneId='s02',
    p=>p.authoringDraft=true, p=>p.decisions[1].id='letter'
  ]) {
    const plan=sample();mutate(plan);
    assert.throws(()=>Campaign.create(plan,{storage:null}),TypeError);
  }
});
test('browser namespace and all 20 real compiled scenes, including s12b and the S19 hold',()=>{
  const context=vm.createContext({window:{}});
  for(const file of ['evidence/generated-scenes.js','story-data.js','atlas-campaign.js']) {
    vm.runInContext(fs.readFileSync(require.resolve('../'+file),'utf8'),context);
  }
  const {CHONGZHEN_STORY:story,STORYMAP_EVIDENCE:evidence}=context.window;
  const compiled=require('../atlas-narrative-compiler.js').compile(story,{evidence});
  const scenes=compiled.scenes.map(s=>({id:s.id,beats:s.beats.map(b=>b.id)}));
  assert.equal(scenes.length,20);
  assert.equal(scenes[12].id,'s12b');
  const game=context.AtlasCampaign.create({version:1,id:'chongzhen',scenes},{storage:memory()});
  for(const s of scenes) for(const beatId of s.beats) {
    assert.equal(game.view().sceneId,s.id);
    assert.equal(game.view().beatId,beatId);
    assert.equal(game.view().finished,false);
    game.next();
  }
  assert.equal(game.view().beatId,'after');
  assert.equal(game.finish().finished,true);
});
test('restored beat zero can hide later choices; even filling a gap needs a warning',()=>{
  const storage=memory(), open=()=>Campaign.create(sample(),{storage});
  const a=open();
  assert.equal(a.restored,false);
  a.next();
  a.choose('scribe');
  a.previous();
  const b=open(), start=b.view();
  assert.equal(b.restored,true);
  assert.deepEqual(start.journal,[]);
  assert.equal(start.choice,null);
  assert.equal(b.wouldDiscard('wait'),1);
  assert.throws(()=>b.wouldDiscard('scribe'));
  assert.deepEqual(b.view(),start);
  b.choose('ask');
  assert.equal(b.next().choice,null);
  b.choose('reply');
  b.previous();
  assert.equal(b.wouldDiscard('ask'),0);
  assert.equal(b.wouldDiscard('wait'),1);
  storage.setItem([...storage.map.keys()][0],'{');
  assert.equal(open().restored,false);
});
