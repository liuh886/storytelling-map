const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const Compiler=require('../atlas-narrative-compiler.js');
const Director=require('../atlas-director-session.js');
const {project}=require('../atlas-director-people.js');
const env={window:{}};
for(const file of ['../evidence/generated-scenes.js','../story-data.js'])
  vm.runInNewContext(readFileSync(require.resolve(file),'utf8'),env);
const {CHONGZHEN_STORY:story,STORYMAP_EVIDENCE:evidence}=structuredClone(env.window);
async function fixture() {
  const {score,windows}=await import('../atlas-director-score.js');
  const compiled=Compiler.compile(story,{evidence,score});
  return {compiled,d:Director.create(compiled,{rawScenes:story.scenes,evidence,windows,reducedMotion:true})};
}
test('only named participants with authorized, on-screen anchors can be followed',async()=>{
  const {compiled,d}=await fixture();
  const found={};
  for(const scene of compiled.scenes){
    d.select(scene.id);
    for(const [i,beat] of scene.beats.entries()){
      const {render,visibleCards}=d.seek(i);
      const active=project(render,visibleCards,evidence[scene.id]);
      assert.ok(Object.isFrozen(active));
      for(const p of active){
        assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.position));
        assert.deepEqual(Object.keys(p).sort(),['id','name','position']);
        assert.ok(render.places.some(place=>place.name===p.position.name));
      }
      if(active.length)found[scene.id+'/'+beat.id]=active.map(p=>p.name+':'+p.position.name);
    }
  }
  assert.deepEqual(found,{
    's10/meeting':['皇太极:三田渡一带','仁祖:三田渡一带','昭显世子:三田渡一带'],
    's10/hostage':['昭显世子:盛京（沈阳）'],
    's14/songshan':['洪承畴:松山一带'],
    's14/jinzhou':['祖大寿:锦州']
  });
  d.destroy();
});
test('future cards, wrong beat, duplicate or moved places and untrusted scenes are never position grants',async()=>{
  const {d}=await fixture();
  const {render,visibleCards}=d.select('s10');
  const future=d.step();
  const place=render.places.find(p=>p.name==='三田渡一带');
  for(const patch of [{sceneId:'s14'},{beatId:'hostage'},{claimIds:[]},{isDraft:true},
      {isEditorial:true},{compatibilityOnly:true},{captionWithheld:true},{places:[]},
      {places:[place,place]},{places:[{...place,lat:place.lat+0.01}]}])
    assert.deepEqual(project({...render,...patch},visibleCards,evidence.s10),[]);
  for(const cards of [[],future.visibleCards,visibleCards.concat(visibleCards)])
    assert.deepEqual(project(render,cards,evidence.s10),[]);
  assert.deepEqual(project(render,visibleCards,evidence.s14),[]);
  assert.deepEqual(project(render,visibleCards,undefined),[]);
  assert.deepEqual(project(future.render,future.visibleCards,evidence.s10).map(p=>p.id),['sohyeon']);
  d.destroy();
});
