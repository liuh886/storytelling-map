'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const C=require('../atlas-narrative-compiler.js');
const input=require('../program-example.json');
const env={window:{}};
for (const file of ['../evidence/generated-scenes.js','../story-data.js'])
  vm.runInNewContext(readFileSync(require.resolve(file),'utf8'),env);
const story=structuredClone(env.window.CHONGZHEN_STORY);
const evidence=structuredClone(env.window.STORYMAP_EVIDENCE);
const compile=score=>C.compile(story,{evidence,score});
const city='beijing-shun';
function fixture() {
  const beat=(id,durationMs,source,changes=[])=>({id,durationMs,caption:{source},
    camera:{mode:'overview'},emphasis:{places:['北京','西安','南京']},changes});
  return {version:2,scenes:[{id:'s19',beats:[
    beat('establish',2400,'before'),beat('transfer',900,'after',[city]),
    beat('hold',1100,'after')
  ]}]};
}
function reject(change,code) {
  const score=fixture();
  change(score.scenes[0].beats,score);
  assert.throws(()=>compile(score),err=>err.code===code && !!err.path);
}

test('inventory is chronological and honest: scene references are not shot or claim approval',()=>{
  const copy=structuredClone(story);
  const {version,scenes,diagnostics}=compile();
  assert.equal(version,2);
  assert.deepEqual(scenes.map(s=>s.id),
    's01 s02 s03 s04 s05 s06 s07 s08 s09 s10 s11 s12 s12b s13 s14 s15 s16 s17 s18 s19'.split(' '));
  assert.equal(scenes.flatMap(s=>s.beats).length,21);
  assert.equal(scenes.filter(s=>s.authorship==='migrated').length,20);
  assert.equal(diagnostics.filter(d=>d.code==='needs-direction').length,20);
  assert.equal(diagnostics.filter(d=>d.code==='needs-claim-review').length,16);
  assert.deepEqual(scenes.filter(s=>s.support==='claim').map(s=>[s.id,s.claimCount]),
    [['s07',4],['s10',3],['s14',2],['s19',3]]);
  assert.equal(scenes.flatMap(s=>s.beats).flatMap(b=>b.changes).length,1);
  assert.deepEqual(copy,story);
  assert.ok(!Object.isFrozen(story.scenes[0].center));
  assert.ok(!Object.isFrozen(evidence.s19.hubs[0]));
  const final=scenes.at(-1);
  assert.throws(()=>{ final.beats[0].camera.center[0]=0; },TypeError);
  assert.throws(()=>{ final.beats[1].changes[0].label='new'; },TypeError);
  assert.equal(final.beats[1].atMs,1600);
  assert.equal(final.beats[0].caption,evidence.s19.moment.before.summary);
  assert.doesNotMatch(JSON.stringify(final.beats[0]),/大顺·北京|北京失守|北京易手|自缢/);
  assert.deepEqual(final.beats[0].claimIds,[]);
});

test('editorial timing moves one edge; subsequent beats hold the absolute state for seeking',()=>{
  const score=fixture();
  const out=compile(score);
  assert.equal(out.scenes.filter(s=>s.authorship==='authored').length,1);
  const {beats,durationMs}=out.scenes.at(-1);
  assert.deepEqual(beats.map(b=>b.atMs),[0,2400,3300]);
  assert.equal(durationMs,4400);
  assert.deepEqual(beats.map(b=>b.changes.map(c=>c.claimId)),[[],[city],[]]);
  assert.deepEqual(beats.map(b=>b.cities.map(c=>c.label)),[
    ['明·北京','大顺·西安','明·南京留都'],
    ['大顺·北京','大顺·西安','明·南京留都'],
    ['大顺·北京','大顺·西安','明·南京留都']
  ]);
  assert.equal(beats[1].captionClaimId,city);
  assert.equal(beats[1].caption,evidence.s19.moment.after.caption);
  assert.deepEqual(beats[1].cities,beats[2].cities);
  score.scenes[0].beats[0].emphasis.places[0]='mutated';
  assert.equal(beats[0].emphasis.places[0],'北京');
  assert.equal(evidence.s19.moment.changeAtMs,1600);
});

test('a caption can point to an exact excerpt but cannot create geography, copy or entitlement',()=>{
  const score=fixture(), last=score.scenes[0].beats.at(-1);
  last.camera={mode:'focus',place:'南京',zoom:5};
  last.claimIds=['nanjing-ming'];
  last.caption={source:'claim',claimId:'nanjing-ming',excerpt:'南京仍是明朝留都'};
  const beat=compile(score).scenes.at(-1).beats.at(-1);
  assert.equal(beat.caption,last.caption.excerpt);
  assert.deepEqual(beat.camera.center,[118.791,32.058]);
  reject(b=>b[1].caption.excerpt='虚构的台词','unsupported-caption');
  reject(b=>b[0].camera.place='未核定地点','unknown-or-ambiguous-place');
  reject(b=>b[1].camera.center=[116,40],'unknown-field');
  reject(b=>b[1].emphasis.routeIndices=[0],'unknown-route');
  reject(b=>b[1].emphasis.borders=[],'unknown-field');
  reject(b=>b[1].claimIds=['injo-siege'],'unavailable-claim');
  reject(b=>b[1].claimIds=[city,city],'duplicate-reference');
  reject(b=>b[0].caption.source='summary','premature-disclosure');
  reject(b=>b[0].claimIds=[city],'unavailable-claim');
  reject(b=>b[0].changes=[city],'unapproved-change');
  reject(b=>b[1].changes=['nanjing-ming'],'unapproved-change');
  reject(b=>b[2].changes=[city],'unapproved-change');
  reject(b=>b.splice(1),'missing-required-change');
  reject(b=>b[1].durationMs=2.5,'invalid-duration');
  reject(b=>b[1].id=b[0].id,'invalid-or-duplicate-id');
  reject((b,s)=>s.scenes[0].id='elsewhere','unknown-scene');
  reject((b,s)=>s.scenes.push(s.scenes[0]),'invalid-or-duplicate-id');
});

test('trusted program and scene must agree: location, scene, year, proof, unique hubs and transition',()=>{
  function fail(change,code) {
    const e=structuredClone(evidence), t=structuredClone(story);
    change(e.s19,t.scenes.at(-1));
    assert.throws(()=>C.compile(t,{evidence:e}),err=>err.code===code);
  }
  assert.throws(()=>C.compile(story),/missing-reviewed-program/);
  fail(p=>p.cards.push({...p.cards[0]}),'duplicate-claim');
  fail(p=>p.year--,'wrong-evidence-scene');
  fail(p=>p.cards[0].sources[0].supports='','missing-support');
  fail(p=>p.cards[0].lon+=.01,'unbound-claim-place');
  fail(p=>p.hubs[0].lon+=.01,'unbound-city');
  fail(p=>p.hubs.push({...p.hubs[0]}),'duplicate-city');
  fail(p=>p.moment.after.side='qing','unbound-moment');
  fail((p,s)=>s.moment.before.summary='leak','moment-mismatch');
});

test('v1 draft: no hidden promotion, no invented city, compatible browser namespace',()=>{
  const result=C.compileProgram(input);
  assert.equal(result.scenes.length,3);
  for(const s of result.scenes) {
    assert.equal(s.support,'draft');
    assert.deepEqual(s.beats[0].cities,[]);
    assert.deepEqual(s.beats[0].changes,[]);
  }
  const forged=structuredClone(input);
  forged.scenes[0].moment=evidence.s19.moment;
  assert.throws(()=>C.compileProgram(forged),/moment/);
  const shadow=structuredClone(input);
  shadow.scenes[0].id='s19';
  const v1=require('../program-contract.js').compile(shadow);
  assert.equal(C.compile(v1,{evidence}).scenes[0].support,'draft');
  assert.throws(()=>C.compileProgram(shadow,fixture()),/unknown-or-ambiguous-place|unsupported-caption/);
  const browser={};
  for (const f of ['../program-contract.js','../atlas-narrative-compiler.js'])
    vm.runInNewContext(readFileSync(require.resolve(f),'utf8'),browser);
  assert.deepEqual(structuredClone(browser.AtlasNarrativeCompiler.compileProgram(input)),result);
});

test('editorial captions remain detached from evidence and cannot bypass timing',()=>{
  function scene(id='s01') {
    const place=story.scenes.find(s=>s.id===id).places[0].name;
    return {version:2,scenes:[{id,beats:[{
      id:'candidate',durationMs:3500,camera:{mode:'overview',place},
      caption:{source:'editorial',text:'这里是候选编排。'},emphasis:{places:[place]}
    }]}]};
  }
  const score=scene();
  const out=compile(score).scenes[0];
  assert.equal(out.authorship,'authored');
  assert.equal(out.support,'scene');
  assert.equal(out.beats[0].caption,'这里是候选编排。');
  assert.equal(out.beats[0].captionClaimId,null);
  assert.deepEqual(out.beats[0].claimIds,[]);
  assert.throws(()=>compile(scene('s07')), {code:'editorial-cannot-claim-evidence'});
  assert.throws(()=>compile(scene('s19')), {code:'premature-disclosure'});
  assert.throws(()=>C.compile({...story,scenes:[story.scenes[0]],authoringDraft:true},{score}),
    {code:'editorial-cannot-claim-evidence'});
  score.scenes[0].beats[0].emphasis.places=[];
  assert.throws(()=>compile(score),{code:'editorial-requires-anchors-and-no-routes'});
  score.scenes[0].beats[0].caption.text='x'.repeat(101);
  assert.throws(()=>compile(score),{code:'invalid-editorial-caption'});
});

test('a claim scene may cut to an editorial beat only without claim, route or city authority',async()=>{
  const {score}=await import('../atlas-director-score.js');
  const two=structuredClone(score);
  const row=two.scenes.find(s=>s.id==='s10');
  const fresh=compile(two).scenes.find(s=>s.id==='s10').beats.at(-1);
  assert.equal(fresh.id,'beijing-ledger');
  assert.equal(fresh.captionSource,'editorial-interlude');
  assert.deepEqual(fresh.emphasis.places,['北京']);
  assert.deepEqual(fresh.claimIds,[]);
  assert.deepEqual(fresh.cities,[]);
  const ledger=row.beats.pop();
  row.beats.unshift(ledger);
  assert.throws(()=>compile(two),{code:'editorial-cannot-claim-evidence'});
  row.beats.push(row.beats.shift());
  ledger.claimIds=['sohyeon-hostage'];
  assert.throws(()=>compile(two),{code:'editorial-cannot-claim-evidence'});
  ledger.claimIds=[];
  ledger.emphasis.routeIndices=[0];
  assert.throws(()=>compile(two),{code:'editorial-requires-anchors-and-no-routes'});
});
