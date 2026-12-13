/* End-to-end contract: published source facts -> v2 compiler -> manual playhead.
   This is not a browser rendering test or an editorial sign-off. */
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const compiler = require('../chongzhen/atlas-narrative-compiler.js');
const runtime = require('../chongzhen/atlas-narrative-runtime.js');
const source = vm.createContext({window:{}});
function execute(relative) {
  vm.runInContext(readFileSync(path.join(__dirname,'../chongzhen',relative),'utf8'), source,
    {filename:relative, timeout:4000});
}
execute('evidence/generated-scenes.js');
execute('story-data.js');
const {CHONGZHEN_STORY: story, STORYMAP_EVIDENCE: evidence} = JSON.parse(JSON.stringify(source.window));
const state = compiler.compile(story, {evidence});
const ids = Array.from(story.scenes, s => s.id);
assert.deepEqual(Array.from(state.scenes, s => s.id), ids);
assert.equal(ids.length,20);
assert.equal(story.people.length,45);
const snapshots = [];
const playhead = runtime.create({reducedMotion:true,onChange:view=>snapshots.push(view)});
for (const scene of state.scenes) {
  const before = playhead.load(scene.id, scene.beats, {autoplay:true});
  assert.equal(before.index,0);
  assert.equal(before.playing,false);
  assert.equal(before.played.length,1);
  assert.equal(before.beat.atMs,0);
  for (let i=0;i<scene.beats.length;i++) {
    const view = playhead.seek(i);
    assert.equal(view.sceneId,scene.id);
    assert.equal(view.index,i);
    assert.deepEqual(view.played.map(b=>b.id),Array.from(scene.beats).slice(0,i+1).map(b=>b.id));
    assert.equal(playhead.elapsedMs(),view.beat.atMs);
  }
  assert.equal(playhead.step().sceneId,scene.id);
  const revisit = playhead.replay();
  assert.deepEqual(revisit.beat, before.beat);
  assert.equal(revisit.played.length,1);
}
assert.ok(snapshots.every(s=>!s.playing));
const finale = state.scenes.find(s=>s.id==='s19');
assert.equal(finale.beats.length,2);
const begin = playhead.load(finale.id,finale.beats).beat;
const end = playhead.step().beat;
assert.equal(begin.changes.length,0);
assert.equal(end.changes.length,1);
const byPoint = b => new Map(b.cities.map(c=>[c.lon+':'+c.lat,c.side]));
const initial = byPoint(begin);
const after = byPoint(end);
const {beijing,xian,nanjing} = evidence.s19.places;
const coordinate = p => p.lon+':'+p.lat;
assert.equal(initial.get(coordinate(beijing)),'ming');
assert.equal(after.get(coordinate(beijing)),'shun');
assert.equal(initial.get(coordinate(xian)),after.get(coordinate(xian)));
assert.equal(initial.get(coordinate(nanjing)),after.get(coordinate(nanjing)));
assert.equal(initial.size,after.size);
assert.deepEqual([...after.keys()].filter(k=>after.get(k)!==initial.get(k)),[coordinate(beijing)]);
assert.ok(!JSON.stringify(begin).includes('北京·大顺'));
assert.equal(playhead.step(-1).beat.cities.find(c=>c.lon===beijing.lon).side,'ming');
const report = {
  version:state.version,
  scenes:state.scenes.length,
  beats:state.scenes.reduce((n,s)=>n+s.beats.length,0),
  migrated:state.scenes.filter(s=>s.authorship==='migrated').length,
  authored:state.scenes.filter(s=>s.authorship==='authored').length,
  claimScope:state.scenes.filter(s=>s.support==='claim').length,
  supportingPeople:story.people.length,
  mapTransitions:state.scenes.reduce((n,s)=>n+s.beats.reduce((v,b)=>v+b.changes.length,0),0)
};
assert.equal(report.authored,0,'legacy migration is not editorial authorship');
assert.equal(report.claimScope,4);
assert.equal(report.mapTransitions,1);
assert.equal(typeof compiler.compileProgram,'function','generic program path must share the v2 contract');
{
  const external = compiler.compileProgram(require('../chongzhen/program-example.json'));
  assert.ok(external.scenes.length>1);
  for (const scene of external.scenes) {
    assert.equal(scene.support,'draft');
    assert.equal(playhead.load(scene.id,scene.beats).beat.changes.length,0);
  }
  report.draftProgramScenes=external.scenes.length;
}
playhead.destroy();
console.log(JSON.stringify(report,null,2));
