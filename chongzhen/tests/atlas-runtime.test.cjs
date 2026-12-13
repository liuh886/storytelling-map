'use strict';
const assert=require('node:assert/strict');
const {BOUNDS,compile,parse}=require('../program-contract.js');
const {createProjection,mapScale,layerVisible,createBeatIndex,compareMoment}=require('../stage-runtime.js');
const example=require('../program-example.json');

const geo=createProjection(BOUNDS);
assert.deepEqual(geo.coords(88,53),[0,0]);
assert.deepEqual(geo.coords(143,16),[1,1]);
assert.deepEqual(geo.xz(115.5,34.5),[0,0]);
assert.equal(geo.contains(143,16),true);
assert.equal(geo.contains(143.01,16),false);
for(const [w,h] of [[1051,536],[374,394],[720,330],[320,550]]){
  for(const mode of ['flat','three']){
    const d=geo.atlasDistance(w,h,mode);
    assert.equal(mapScale(d,d,'scene'),'atlas');
    assert.equal(mapScale(d*.78*.78,d,'atlas'),'atlas','small zoom or pan does not erase geography');
    assert.equal(mapScale(d*.60,d,'scene'),'scene','zooming out must clear the upper boundary');
    assert.equal(mapScale(d*.69,d,'scene'),'atlas');
    assert.equal(mapScale(255,d,'atlas'),'scene','even the widest local frame returns to scene labels');
    if(mode==='flat'){
      const {tx,ty,fx,fz}=geo.flatTransform({x:0,z:0,d},w,h,920);
      assert.ok(tx>0&&ty>0&&tx+920*fx<w&&ty+920*fz<h);
    }else{
      assert.ok(2*geo.halfFov*d>geo.depth&&2*geo.halfFov*d*w/h>geo.width);
    }
  }
}
for(const scale of ['atlas','scene']){
  assert.ok(layerVisible('hub',scale,false));
  assert.ok(layerVisible('person',scale,true));
  assert.equal(layerVisible('region',scale,false),scale==='atlas');
  assert.equal(layerVisible('person',scale,false),scale==='scene');
  for(const type of ['hub','person','region','place','realm']){
    assert.equal(layerVisible(type,scale,true,true),type==='hub');
  }
}
assert.deepEqual(compareMoment({remaining:0,paused:false},1600,false),{remaining:1600,paused:false});
assert.deepEqual(compareMoment({remaining:480,paused:true},1600,false),{remaining:1600,paused:true});
assert.deepEqual(compareMoment({remaining:480,paused:true},1600,true),{remaining:0,paused:false});

// Import through the same text contract as the browser. Omission uses legacy atlas labels;
// an explicit empty array requests an unlabelled atlas, not the built-in story.
const regions=[{id:'upper',label:'上游',ll:[104,30]},{id:'lower',label:'下游',ll:[119,32]}];
const legacy=compile(example);
assert.ok(!Object.hasOwn(legacy,'regions'));
assert.deepEqual(compile({...example,regions:[]}).regions,[]);
const scripted=parse(JSON.stringify({...example,regions}));
assert.deepEqual(scripted.regions,[['upper','上游',104,30],['lower','下游',119,32]]);
assert.deepEqual(scripted.scenes,legacy.scenes,'geographic context does not rewrite cues or camera');
assert.deepEqual(scripted.people,legacy.people);
assert.equal(scripted.authoringDraft,true);
for(const invalid of [null,[...regions,regions[0]],Array(25).fill(regions[0]),
  [{...regions[0],ll:[144,32]}],[{...regions[0],ll:[104,'30']}],[{...regions[0],ll:[104,30,1]}],
  [{...regions[0],id:'X'}],[{...regions[0],label:' '}],[{...regions[0],claimId:'unverified'}]]){
  assert.throws(()=>compile({...example,regions:invalid}),/regions/);
}

// Beat order in the source can differ from scene order. Past context is never a fallback point.
let reads=0;
const past={sceneId:'a'},future={sceneId:'z'};
const person={get beats(){reads++;return [future,{sceneId:'unlisted'},past];}};
const index=createBeatIndex(['opening','a','gap','z'].map(id=>({id})),[person]);
for(let n=0;n<200;n++){
  assert.equal(index.latest(person,0),null);
  assert.equal(index.exact(person,2),null);
  assert.equal(index.latest(person,2),past);
  assert.equal(index.exact(person,3),future);
  assert.equal(index.latest(person,1),past);
  assert.equal(index.exact(undefined,1),null);
}
assert.equal(reads,1,'no repeated beat scans during navigation or sorting');
console.log('PASS: portable atlas labels, projection and scale hysteresis, comparison pause, indexed exact vs prior records.');
