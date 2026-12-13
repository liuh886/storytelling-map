'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const compiler = require('../atlas-narrative-compiler.js');
const runtime = require('../atlas-narrative-runtime.js');
const gate = require('../atlas-director-evidence.js');
const env = {window:{}};
for (const file of ['../evidence/generated-scenes.js','../story-data.js'])
  vm.runInNewContext(readFileSync(require.resolve(file),'utf8'),env);
const {CHONGZHEN_STORY:story,STORYMAP_EVIDENCE:evidence} = structuredClone(env.window);
// These are test cue positions, not new historical chronology or a production score.
function synthetic(id) {
  const record = evidence[id];
  const all = record.cards.map(c => c.claimId);
  const beat = (id,claimIds,changes=[]) => ({
    id, durationMs:500, claimIds, changes, camera:{mode:'overview'},
    caption:{source:record.moment ? (id === 'start' ? 'before':'after') : 'title'},
    emphasis:{places:[]}
  });
  const beats = [beat('start',[]),beat('middle',all,record.moment?[record.moment.claimId]:[]),
    beat('gap',[]),beat('later',all),beat('end',all)];
  const score = {version:2,scenes:[{id,beats}]};
  const scene = compiler.compile(story,{score,evidence}).scenes.find(s => s.id === id);
  const player = runtime.create({reducedMotion:true});
  player.load(id,scene.beats);
  const rules = all.map(claimId=>({claimId,first:'middle',last:'later'}));
  return {scene,record,player,rules,all};
}
test('all 12 actual cards require both a window and an explicit current-beat reference',()=>{
  let count=0;
  for (const id of Object.keys(evidence)) {
    const {scene,record,player,rules,all} = synthetic(id);
    const g = gate.create(scene,record,rules);
    const ids = i => g.visible(player.seek(i)).map(c => c.claimId);
    for (const i of [0,1,2,3,4,3,1,0])
      assert.deepEqual(ids(i),i===1 || i===3 ? all : []);
    assert.deepEqual(g.visible(player.replay()),[]);
    assert.deepEqual(gate.create(scene,record).visible(player.seek(1)),[]);
    assert.deepEqual(gate.create(scene,record,rules.slice(0,1)).visible(player.view()).map(c=>c.claimId),all.slice(0,1));
    count+=all.length;
    player.destroy();
    assert.deepEqual(g.visible(player.view()),[]);
  }
  assert.equal(count,12);
});

test('bad rules fail closed, including unknown keys, partial windows and duplicates',()=>{
  const {scene,record,player,rules} = synthetic('s14');
  const one = rules[0];
  for (const bad of [null,{},[null],[{claimId:one.claimId,first:'middle'}],
    [one,one],[one,{...rules[1],claimId:'beijing-shun'}],
    [{...one,first:'not-a-beat'}],[{...one,last:'start'}],[{...one,show:true}]])
    assert.deepEqual(gate.create(scene,record,bad).visible(player.seek(1)),[]);
});

test('no migration, draft, cross-scene, altered snapshot, malformed or unsourced record can opt in',()=>{
  const {scene,record,player,rules} = synthetic('s19');
  const view=player.seek(1), policy=gate.create(scene,record,rules);
  for (const other of [null,{...scene,support:'draft'},{...scene,support:'scene'},
    {...scene,authorship:'migrated'}])
    assert.deepEqual(gate.create(other,record,rules).visible(view),[]);
  const unsupported=structuredClone(record);
  unsupported.cards[0].sources[0].supports='';
  for (const r of [null,unsupported,evidence.s07,{...record,cards:record.cards.map(()=>record.cards[0])}])
    assert.deepEqual(gate.create(scene,r,rules).visible(view),[]);
  const altered=structuredClone(view);
  altered.beat.claimIds.reverse();
  const wrongPrefix=structuredClone(view);
  wrongPrefix.played[0].caption='wrong';
  const cyclic=structuredClone(view);
  cyclic.beat.loop=cyclic;
  for (const bad of [null,{...view,sceneId:'s10'},{...view,index:0},
    {...view,beat:scene.beats[0]},altered,wrongPrefix,cyclic])
    assert.deepEqual(policy.visible(bad),[]);
});

test('browser parity; copies only declared inspector fields and freezes nested citations',()=>{
  const {scene,record,player,rules} = synthetic('s07');
  const browser={};
  vm.runInNewContext(readFileSync(require.resolve('../atlas-director-evidence.js'),'utf8'),browser);
  const source=structuredClone(record);
  source.cards[0].extra='hidden';
  const policy=gate.create(scene,source,rules);
  const view=player.seek(1);
  const cards=policy.visible(view);
  assert.deepEqual(structuredClone(browser.AtlasDirectorEvidence.create(scene,record,rules).visible(view)),cards);
  assert.ok(!('lon' in cards[0]) && !('extra' in cards[0]));
  assert.throws(()=>cards.pop(),TypeError);
  assert.throws(()=>{cards[0].sources[0].title='bad';},TypeError);
  assert.throws(()=>cards[0].sources.push({}),TypeError);
  rules[0].last='end';
  source.cards[0].text='changed';
  assert.equal(policy.visible(view)[0].text,record.cards[0].text);
  assert.deepEqual(policy.visible(player.seek(4)),[]);
});
