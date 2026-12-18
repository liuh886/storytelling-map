const {test}=require('node:test');
const assert=require('node:assert/strict');
const {existsSync}=require('node:fs');
const timeline=require('../atlas-film-timeline.js');

const tracks={
 s14:{order:['overview','relief','songshan','holdout','jinzhou','recap'],gates:{
  'songshan.change.2':/^松山城破/,
  'songshan.change.3':/^洪承畴被俘/,
  'jinzhou.change.2':/^祖大寿/
 },insert:'empty-grain',phase:'holdout'},
 s19:{order:['overview','beijing','change','news','recap'],
  gates:{change:/北京落到|李自成|大顺/},insert:'gray-eaves',phase:'change'}
};
for(const [id,o] of Object.entries(tracks)){
 const score=require('../assets/guided/'+id+'.json');
 const t=timeline.create(score);
 test(id+' stays in its own ordered source-bound phase on replay',()=>{
  assert.ok(score.durationMs>=300000&&score.durationMs<=360000);
  assert.deepEqual([...new Set(score.shots.map(s=>s.stage))],o.order);
  let index=-1;
  for(const s of score.shots){
    const n=o.order.indexOf(s.stage);
    assert.ok(n===index||n===index+1);
    assert.ok(!s.march);
    assert.equal(s.sceneId,id);
    assert.equal(t.sample(s.atMs).shot.id,s.id);
    if(s.atMs)assert.notEqual(t.sample(s.atMs-1).shot.id,s.id);
    index=n;
  }
  for(const [key,nom] of Object.entries(o.gates)){
    const gate=score.shots.find(s=>s.id===key);
    assert.match(t.sample(gate.atMs).cue.text,nom);
  }
  assert.ok(t.sample(score.durationMs).ended);
  assert.equal(t.sample(score.durationMs).cue,null);
 });
 test(id+' inserts an illustration without advancing either historic clock or source phase',()=>{
  const inserts=score.shots.filter(s=>s.kind==='closeup');
  assert.equal(inserts.length,1);
  const [s]=inserts,sampled=t.sample(s.atMs).shot;
  assert.equal(s.id,o.insert);
  assert.ok(existsSync(__dirname+'/../'+s.image));
  assert.equal(s.stage,o.phase);
  assert.equal(t.sample(s.atMs-1).shot.stage,o.phase);
  assert.equal(t.sample(sampled.endMs).shot.stage,o.phase);
  assert.equal(t.sample(sampled.endMs).shot.kind,'map');
  assert.ok(sampled.endMs-s.atMs<15000&&sampled.endMs-s.atMs>2800);
  assert.ok(!s.beatId&&!s.focusPlace&&!s.claimIds&&!s.location);
 });
}
