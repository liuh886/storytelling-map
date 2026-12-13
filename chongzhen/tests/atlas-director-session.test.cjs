const assert=require('node:assert/strict'), {test}=require('node:test');
const Director=require('../atlas-director-session.js');
const Compiler=require('../atlas-narrative-compiler.js');
const vm=require('node:vm'),fs=require('node:fs');
const context=vm.createContext({window:{}});
for(const file of ['evidence/generated-scenes.js','story-data.js'])vm.runInContext(fs.readFileSync(require.resolve('../'+file),'utf8'),context);
const {CHONGZHEN_STORY:story,STORYMAP_EVIDENCE:evidence}=JSON.parse(JSON.stringify(context.window));
const compiled=Compiler.compile(story,{evidence});
const defaults={rawScenes:story.scenes,evidence};
function clockFixture(){
  let now=0,seq=0,queue=new Map();
  return {
    now:()=>now,setTimeout(fn,ms){queue.set(++seq,{due:now+ms,fn});return seq;},
    clearTimeout(id){queue.delete(id);},
    tick(ms){now+=ms;for(const [id,t] of queue)if(t.due<=now){queue.delete(id);t.fn();}},
    staged:()=>[...queue.values()].map(x=>x.fn)
  };
}
test('whole atlas and curated final state both share one renderer view',()=>{
  const d=Director.create(compiled,{...defaults,reducedMotion:true});
  for(const scene of compiled.scenes){
    const start=d.select(scene.id);
    assert.equal(start.render.sceneId,scene.id);
    assert.deepEqual(start.visibleCards,[]);
    assert.equal(start.render.compatibilityOnly,true);
    assert.equal(start.render.isDraft,false);
    if (scene.id !== 's19') {
      assert.equal(start.render.captionWithheld,true);
      assert.equal(start.render.caption,'');
    }
    assert.equal(start.controls.canPlay,false);
    if(scene.id!=='s19'){ d.step();assert.equal(d.view().render.sceneId,scene.id); }
  }
  const first=d.select('s19');
  const second=d.step();
  assert.equal(first.render.caption,evidence.s19.moment.before.summary);
  assert.equal(second.render.caption,evidence.s19.moment.after.caption);
  assert.equal(second.render.changes.length,1);
  assert.equal(second.render.changes[0].side,'shun');
  assert.equal(first.render.changes.length,0);
  assert.deepEqual(d.step(-1).render.cities,first.render.cities);
  assert.deepEqual(d.view().visibleCards,[]);
  d.destroy();
  assert.equal(d.view(),null);
});
test('nested interruptions freeze the exact beat and require explicit resume',()=>{
  const clock=clockFixture();
  const d=Director.create(compiled,{...defaults,clock});
  d.select('s19');d.play();clock.tick(150);
  const oldJob=clock.staged()[0];
  d.setInterrupted('explore');
  d.setInterrupted('overlay');
  clock.tick(5000);oldJob();
  assert.equal(d.elapsedMs(),150);
  assert.equal(d.step().render.index,0);
  assert.equal(d.select('s07').render.sceneId,'s19');
  assert.equal(d.play().controls.canPlay,false);
  d.setInterrupted('explore',false);
  assert.deepEqual(d.view().interruptedBy,['overlay']);
  d.setInterrupted('overlay',false);
  assert.equal(d.view().render.playing,false);
  assert.ok(d.view().controls.canPlay);
  assert.equal(d.elapsedMs(),150);
  d.play();clock.tick(1449);
  assert.equal(d.view().render.index,0);
  clock.tick(1);
  assert.equal(d.view().render.index,1);
  d.select('s07');
  assert.equal(d.view().render.index,0);
  assert.equal(d.view().render.sceneId,'s07');
  d.destroy();
});
test('authorized card and final city state enter the same publication and both rewind',()=>{
  const claimId='beijing-shun';
  const score={version:2,scenes:[{id:'s19',beats:[
    {id:'old',durationMs:1600,caption:{source:'before'},camera:{mode:'overview'},emphasis:{places:[]}},
    {id:'new',durationMs:3000,caption:{source:'after'},camera:{mode:'overview'},emphasis:{places:[]},changes:[claimId]}
  ]}]};
  const directed=Compiler.compile(story,{evidence,score});
  const d=Director.create(directed,{...defaults,windows:{s19:[{claimId,first:'new',last:'new'}]}});
  assert.deepEqual(d.select('s19').visibleCards,[]);
  const next=d.step();
  assert.deepEqual(next.visibleCards.map(c=>c.claimId),[claimId]);
  assert.deepEqual(next.render.claimIds,[claimId]);
  assert.equal(next.render.changes[0].side,'shun');
  const prev=d.step(-1);
  assert.deepEqual(prev.visibleCards,[]);
  assert.deepEqual(prev.render.claimIds,[]);
  assert.ok(!prev.render.cities.some(c=>c.lon===evidence.s19.places.beijing.lon&&c.side==='shun'));
  d.destroy();
});
test('authored multi-beat tracks never publish whole-scene summaries',()=>{
  const beat=(id,caption,claimIds=[])=>({id,durationMs:1000,caption,claimIds,
    camera:{mode:'focus'},emphasis:{places:[]}});
  const claimId='zu-jinzhou';
  const score={version:2,scenes:[{id:'s14',beats:[
    beat('songshan',{source:'summary'}),
    beat('jinzhou',{source:'claim',claimId},[claimId])
  ]}]};
  const directed=Compiler.compile(story,{evidence,score});
  const d=Director.create(directed,{...defaults,windows:{s14:[{claimId,first:'jinzhou',last:'jinzhou'}]}});
  const first=d.select('s14');
  assert.equal(first.render.compatibilityOnly,false);
  assert.equal(first.render.isDraft,false);
  assert.equal(first.render.captionWithheld,true);
  assert.equal(first.render.caption,'');
  assert.doesNotMatch(JSON.stringify(first),/祖大寿最终降清|洪承畴被俘/);
  const next=d.step();
  assert.equal(next.render.captionWithheld,false);
  assert.equal(next.render.caption,evidence.s14.cards.find(card=>card.claimId===claimId).text);
  assert.deepEqual(d.step(-1),first);
  d.destroy();
});
test('second story uses the same session without inheriting curated geography or claims',()=>{
  const input=require('../program-example.json');
  const normal=require('../program-contract.js').compile(input);
  const second=Compiler.compileProgram(input);
  const d=Director.create(second,{rawScenes:normal.scenes,evidence,windows:{},reducedMotion:true});
  for(const scene of second.scenes){
    const view=d.select(scene.id);
    assert.equal(view.render.sceneId,scene.id);
    assert.equal(view.render.isDraft,true);
    assert.equal(view.render.compatibilityOnly,false);
    assert.deepEqual(view.render.cities,[]);
    assert.deepEqual(view.visibleCards,[]);
    assert.equal(view.render.caption,scene.beats[0].caption);
  }
  d.destroy();
});
