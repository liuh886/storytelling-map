const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../atlas-film-s14.js');
const a={name:'松山一带',lon:121.11,lat:41.01},b={name:'锦州',lon:121.126,lat:41.112};
const evidence={places:{songshan:a,jinzhou:b}};
const view=(p,claimId)=>({visibleCards:[{claimId}],f:{places:[p]}});
const views=new Map([['songshan',view(a,'hong-songshan')],['jinzhou',view(b,'zu-jinzhou')]]);
const adapter=create(evidence,views);
test('S14 neutral → Songshan only → Jinzhou only, same anchors and camera',()=>{
 const states=[213999,0,214000,97999,98000,214000,0].map(t=>adapter.project(t));
 assert.deepEqual(states.map(s=>s.visibleCards.map(c=>c.claimId)),[['hong-songshan'],[],['zu-jinzhou'],[],['hong-songshan'],['zu-jinzhou'],[]]);
 assert.deepEqual(states.map(s=>s.frame.realms.map(r=>r.changed)),[[true,false],[false,false],[true,true],[false,false],[true,false],[true,true],[false,false]]);
 assert.deepEqual(states[2].frame.realms[0],states[0].frame.realms[0]);
 assert.deepEqual(states[1].frame.realms[1],states[0].frame.realms[1]);
 assert.deepEqual(states[2],states[5]);
 assert.deepEqual(states[1],states[6]);
 for(const {frame} of states){
  assert.deepEqual(frame.realms.map(r=>[r.lon,r.lat]),[[a.lon,a.lat],[b.lon,b.lat]]);
  assert.deepEqual(frame.center,[a.lon,a.lat]); assert.equal(frame.filmDistance,19);
  assert.deepEqual(frame.routes,[]);
 }
});
test('S14 rejects phase smuggling, moving routes, and incomplete grants',()=>{
 const shot={id:'lead',sceneId:'s14',atMs:0,beatId:'leadup'};
 assert.doesNotThrow(()=>adapter.validate(shot,98000));
 assert.throws(()=>adapter.validate(shot,98001));
 assert.throws(()=>adapter.validate({...shot,beatId:'jinzhou'},100));
 assert.throws(()=>adapter.validate({...shot,march:{}},100));
 assert.throws(()=>create(evidence,new Map()));
});
