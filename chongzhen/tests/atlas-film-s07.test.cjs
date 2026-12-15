const test=require('node:test'),assert=require('node:assert/strict');
const {create,phaseAt}=require('../atlas-film-s07.js');
const score=require('../../docs/film/s07-paper-cut.json');
const places=Object.fromEntries(['dengzhou','xiamen','liaoluo','dayuan'].map((id,i)=>[id,{name:id,lon:i,lat:i}]));
const view=(points,claims)=>({f:{places:points.map(k=>places[k])},visibleCards:claims.map(claimId=>({claimId}))});
const views=new Map([
 ['dengzhou',view(['dengzhou'],['dengzhou-departure'])],
 ['liaoluo',view(['liaoluo','xiamen'],['liaoluo-encounter','xiamen-dispute'])],
 ['dayuan',view(['liaoluo','dayuan'],['dayuan-base','liaoluo-encounter'])]
]);
const a=create({places},views);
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
