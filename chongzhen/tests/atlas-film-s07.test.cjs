const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../atlas-film-s07.js');
const score=require('../../docs/film/s07-paper-cut.json');
const places=Object.fromEntries(['dengzhou','xiamen','liaoluo','dayuan'].map((id,i)=>[id,{name:id,lon:i,lat:i}]));
const view=(points,claims)=>({f:{places:points.map(k=>places[k])},visibleCards:claims.map(claimId=>({claimId}))});
const views=new Map([
 ['dengzhou',view(['dengzhou'],['dengzhou-departure'])],
 ['liaoluo',view(['liaoluo','xiamen'],['liaoluo-encounter','xiamen-dispute'])],
 ['dayuan',view(['liaoluo','dayuan'],['dayuan-base','liaoluo-encounter'])]
]);
require('../atlas-film-score.js');
const real=globalThis.AtlasFilmScores.s07;
const a=create({places},views,real);
const {phaseAt}=a;
test('all paper-cut shots form cleanly separated evidence windows',()=>{
 for(const s of score.shots){
  const beatId=phaseAt(s.startMs);
  const kind=beatId==='review'||s.shot==='title'?'chapter':s.shot==='insert'?'closeup':'map';
  assert.doesNotThrow(()=>a.validate({id:s.id,sceneId:'s07',atMs:s.startMs,beatId,kind},s.endMs));
 }
 const sample=(ms,kind='map')=>a.project(ms,kind).visibleCards.map(c=>c.claimId);
 assert.deepEqual([0,103999,104000,114000,201000,262000,0].map(t=>sample(t)),
  [['dengzhou-departure'],['dengzhou-departure'],[],['liaoluo-encounter','xiamen-dispute'],['dayuan-base'],[],['dengzhou-departure']]);
 assert.deepEqual(sample(173000,'closeup'),[]);
 assert.deepEqual(a.project(201000,'map').frame.places.map(x=>x.label),['liaoluo · 交锋地','dayuan · 公司据点 · 日志背景']);
 assert.deepEqual(a.project(262000,'chapter').reviewPanels.map(p=>p.items.map(x=>x.name)),[['dengzhou'],['liaoluo','dayuan']]);
 assert.deepEqual(a.project(114000,'map').frame.routes,[]);
});
test('refuses to bake travel into the edit or reveal a future plot',()=>{
 const base={id:'x',sceneId:'s07',atMs:103000,beatId:'dengzhou',kind:'map'};
 assert.throws(()=>a.validate(base,104001));
 assert.throws(()=>a.validate({...base,camera:{}},104000));
 assert.throws(()=>a.validate({...base,march:{}},104000));
 assert.throws(()=>a.validate({...base,beatId:'dayuan'},104000));
 assert.throws(()=>a.validate({...base,atMs:104000,beatId:'separator'},114000));
});

test('actual S07 film, not just its paper edit, respects the five windows',()=>{
 const src=require('../../docs/film/s07.json');
 const scope={};
 require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../atlas-film-score.js'),'utf8'),scope);
 const cut=scope.AtlasFilmScores.s07;
 assert.equal(cut.durationMs,334000);
 assert.equal(cut.shots.length,src.lines.length);
 let mapMs=0;
 cut.shots.forEach((shot,i)=>{
   const end=cut.shots[i+1]?.atMs??cut.durationMs;
   assert.equal(shot.atMs,src.lines[i].atMs);
   assert.equal(shot.kind,src.lines[i].shot.kind);
   assert.ok(end>shot.atMs);
   a.validate(shot,end);
   if(shot.kind==='map')mapMs+=end-shot.atMs;
 });
 assert.ok(mapMs>cut.durationMs/2);
});

test('re-timing named cues moves grants, focus and recall; backward seeks do not carry prior state',()=>{
 const edit=structuredClone(real);
 for(const s of edit.shots)if(s.atMs>=104000)s.atMs-=4000;
 const v=create({places},views,edit);
 assert.equal(v.phaseAt(99999),'dengzhou');
 assert.equal(v.phaseAt(100000),'separator');
 assert.deepEqual(v.project(100000,'map').visibleCards,[]);
 assert.equal(v.project(110000,'map').focus,'xiamen');
 assert.equal(v.project(197000,'map').focus,'dayuan');
 assert.deepEqual(v.project(212000,'map').visibleCards.map(x=>x.claimId),['dayuan-base']);
 assert.equal(v.project(212000,'map').focus,'liaoluo');
 assert.equal(v.project(273000,'chapter').recall[0],'names');
 assert.deepEqual(v.project(258000,'chapter').visibleCards,[]);
 assert.deepEqual(v.project(169000,'map').visibleCards,[]);
 assert.deepEqual(v.project(100000,'map').visibleCards,[]);
 for(const ms of [-1,NaN,Infinity,334001])assert.deepEqual(v.project(ms,'map').visibleCards,[]);
});
test('missing, repeated, out-of-order, cross-window and foreign cues fail closed',()=>{
 for(const mutate of [
   a=>a.splice(8,1),a=>a[14].beatId='dengzhou',a=>a[10].atMs=a[9].atMs,
   a=>a[9].focusPlace='dayuan',a=>a[21].recall='pair',a=>a[4].routes=[],
   a=>a[16].sceneId='s10',a=>a[8].atMs=NaN,a=>a[8].kind='map'
 ]){
   const edit=structuredClone(real);mutate(edit.shots);
   assert.throws(()=>create({places},views,edit));
 }
});
