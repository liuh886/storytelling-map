const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const timeline=require('../atlas-film-timeline.js');
const moduleSource=fs.readFileSync(require('node:path').join(__dirname,'../atlas-guided-lesson.js'));
const lesson=import('data:text/javascript;base64,'+moduleSource.toString('base64'));
const geo={北京:[116.4,39.9],山海关:[119.7,40], '宁远（今兴城）':[120.72,40.62], 沈阳:[123.45,41.8], 太原:[112.5,37.8], 锦州:[121.127,41.09]};
function entry(...names){
  return {render:{places:names.map(name=>({name,lon:geo[name][0],lat:geo[name][1]})),camera:{zoom:8},claimIds:['external']},visibleCards:[{claimId:'external'}]};
}
const anchor={...entry('锦州').render.places[0],side:'qing',claims:['late']};
test('Opening binds the change of ruler, never a change of polity',async()=>{
  const {lessonView}=await lesson;
  const a=new Map([['accession',entry('北京')],['beyond-pass',entry('北京','山海关','宁远（今兴城）')],
    ['two-centres',entry('北京','宁远（今兴城）','沈阳')]]);
  const before=lessonView('s01','turn',a,anchor);
  const after=lessonView('s01','accession',a,anchor);
  assert.deepEqual(before.render.guidedCities.map(c=>c.side),['ming']);
  assert.deepEqual(after.render.guidedCities.map(c=>c.side),['ming']);
  assert.match(before.render.guidedCities[0].label,/天启/);
  assert.match(after.render.guidedCities[0].label,/朱由检/);
  for(const p of ['northeast','recap']){
    const v=lessonView('s01',p,a,anchor);
    assert.deepEqual(v.render.guidedCities.map(c=>c.side),['ming','ming','ming','jin']);
    assert.deepEqual(v.visibleCards,[]);
    assert.deepEqual(v.render.routes,[]);
    assert(v.render.guidedCities.every(c=>!c.changed&&!c.claims));
  }
  assert.throws(()=>lessonView('s01','gate',a,null),/Unbound classroom place/);
});
test('Nanjing only on proposal cards, never a marker, grant or route',async()=>{
  const {lessonView,lessonPhases,proposalCards}=await lesson;
  const views=new Map([['beijing',entry('北京')],['taiyuan',entry('太原')]]);
  for(const phase of lessonPhases.s18){
    const v=lessonView('s18',phase,views);
    assert.deepEqual(v.render.guidedCities.map(c=>c.name),phase==='taiyuan'?['北京','太原']:['北京']);
    assert.deepEqual(v.render.routes,[]);
    assert.deepEqual(v.visibleCards,[]);
    assert.deepEqual(v.render.claimIds,[]);
  }
  assert.deepEqual(proposalCards('s18','compare').map(x=>x.name),['皇帝去南京','皇帝守北京，太子去南京']);
  assert(proposalCards('s18','recap').every(x=>x.result==='未实行'));
  assert.deepEqual(proposalCards('s19','recap'),[]);
});
for(const id of ['s01','s18'])test(id+' score preserves named boundaries both ways',async()=>{
  const score=require('../assets/guided/'+id+'.json');
  const {lessonPhases}=await lesson;
  const t=timeline.create(score);
  assert(score.durationMs>=300000&&score.durationMs<360000);
  assert.deepEqual([...new Set(score.shots.map(s=>s.stage))],lessonPhases[id]);
  for(const s of score.shots.slice(1)){
    assert.equal(t.sample(s.atMs).shot.id,s.id);
    assert.notEqual(t.sample(s.atMs-1).shot.id,s.id);
    assert.equal(t.sample(s.atMs+1).shot.id,s.id);
    assert.notEqual(t.sample(s.atMs-1).shot.id,s.id);
  }
});
