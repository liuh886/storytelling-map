'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const compiler = require('../atlas-narrative-compiler.js');
const runtime = require('../atlas-narrative-runtime.js');
const {project} = require('../atlas-director-view.js');
const browser = vm.createContext({window:{}});
for (const file of ['../evidence/generated-scenes.js','../story-data.js','../atlas-director-view.js'])
  vm.runInContext(readFileSync(require.resolve(file),'utf8'),browser);
const {CHONGZHEN_STORY:story, STORYMAP_EVIDENCE:evidence} = structuredClone(browser.window);
const shot = (id, source) => ({id, durationMs:1200, caption:{source},
  camera:{mode:'overview'}, emphasis:{places:[]}});

function fixture(t, id, beats) {
  const score = {version:2, scenes:[{id, beats}]};
  const scene = compiler.compile(story,{evidence,score}).scenes.find(s => s.id === id);
  const raw = structuredClone(story.scenes.find(s => s.id === id));
  const clock = runtime.create();
  t.after(() => clock.destroy());
  clock.load(id, scene.beats);
  return {clock, raw};
}

test('only the current snapshot survives a seek: no historical outcome in labels, identifiers or raw copy', t => {
  const opening = shot('opening','before');
  opening.emphasis.places = ['北京','南京','西安','山海关'];
  const {clock, raw} = fixture(t,'s19',[opening,
    {...shot('transfer','after'),changes:['beijing-shun']},shot('hold','after')]);
  for (const key of ['title','summary','narration','moment','realms','hubs'])
    Object.defineProperty(raw,key,{get(){throw Error('unexpected read: ' + key);}});
  const start = project(clock.view(),raw);
  assert.deepEqual(start.places.map(p => p.name), ['山海关']);
  assert.deepEqual(start.cities.map(c => c.label), ['明·北京','大顺·西安','明·南京留都']);
  assert.doesNotMatch(JSON.stringify(start), /beijing-shun|大顺·北京|自缢|北京失守|北京易手/);
  assert.deepEqual(start.controls, {canPrev:false,canNext:true,canPlay:true,canPause:false,canReplay:true});
  assert.equal(project(clock.play(),raw).controls.canPause,true);
  const transfer = project(clock.step(),raw);
  assert.deepEqual(transfer.changes.map(c => c.label), ['大顺·北京']);
  assert.deepEqual(transfer.cities.slice(1),start.cities.slice(1));
  assert.deepEqual(transfer.claimIds,[]);
  const hold = project(clock.seek(2),raw);
  assert.deepEqual(hold.cities,transfer.cities);
  assert.deepEqual(hold.changes,[]);
  assert.deepEqual(hold.controls, {canPrev:true,canNext:false,canPlay:false,canPause:false,canReplay:true});
  assert.deepEqual(project(clock.seek(0),raw), start);
  assert.equal(project(clock.setReducedMotion(true),raw).controls.canPlay,false);
  assert.equal(project(clock.view(),raw).controls.canNext,true);
});

test('claim captions require both beat reference and policy authorization; no fallback to scene summary', t => {
  const [card, other] = evidence.s07.cards;
  const {claimId} = card;
  const {clock, raw} = fixture(t,'s07',[{...shot('read','claim'),
    caption:{source:'claim',claimId},claimIds:[claimId]}]);
  raw.summary = 'forbidden';
  for (const options of [undefined,{visibleCards:[other]}]) {
    const hidden = project(clock.view(),raw,options);
    assert.deepEqual(hidden.claimIds,[]);
    assert.equal(hidden.captionWithheld,true);
    assert.equal(hidden.caption,'');
    assert.ok(!JSON.stringify(hidden).includes(claimId));
  }
  const open = project(clock.view(),raw,{visibleCards:[other,card]});
  assert.equal(open.captionWithheld,false);
  assert.equal(open.caption,card.text);
  assert.deepEqual(open.claimIds,[claimId]);
  assert.equal(open.controls.canReplay,false);
  assert.throws(() => open.claimIds.push('other'), TypeError);
  assert.equal(Object.isFrozen(card),false);
});

test('map data are selected, detached, immutable, and identical in browser and Node', t => {
  const {clock,raw} = fixture(t,'s04',[{...shot('approach','title'),
    camera:{mode:'focus',place:'北京',zoom:6},
    emphasis:{places:['遵化','北京'],routeIndices:[1]}}]);
  raw.routes[1].label = raw.places[0].claimId = 'forbidden';
  const view = project(clock.view(),raw);
  assert.deepEqual(view.camera, {mode:'focus',center:[116.391,39.917],zoom:6});
  assert.deepEqual(view.places.map(p => p.name),['遵化','北京']);
  const {side,certainty,points} = raw.routes[1];
  assert.deepEqual(view.routes,[{side,certainty,points}]);
  assert.doesNotMatch(JSON.stringify(view), /forbidden|motion|delayMs|played/);
  assert.deepEqual(structuredClone(browser.AtlasDirectorView.project(clock.view(),raw)),view);
  assert.throws(() => {view.routes[0].points[0][0] = 0;},TypeError);
  assert.throws(() => {view.controls.canPlay = true;},TypeError);
  const old = view.routes[0].points[0][0];
  points[0][0] += 1;
  assert.equal(view.routes[0].points[0][0],old);
  assert.throws(() => project(clock.view(),{...raw,id:'s01'}),/mismatched scene/);
  assert.throws(() => project(clock.view(),{...raw,places:[]}),/unbound/);
  assert.throws(() => project(clock.view(),{...raw,routes:[]}),/unbound/);
  assert.throws(() => project({...clock.view(),ended:false},raw),/invalid clock/);
});
