const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const timeline=require('../atlas-film-timeline.js');
const moduleSource=fs.readFileSync(require('node:path').join(__dirname,'../atlas-guided-lesson.js'));
const lesson=import('data:text/javascript;base64,'+moduleSource.toString('base64'));
const geo={'盛京（沈阳）':[123.45,41.8],'盩厔（今周至）':[108.22,34.16],'巨鹿一带':[115.03,37.22],北京:[116.4,39.9],'大凌河城一带':[121.4,41.17],凤阳:[117.567,32.865],'归化（今呼和浩特一带）':[111.65,40.82],遵化:[117.965,40.192],山海关:[119.7,40], '宁远（今兴城）':[120.72,40.62], 沈阳:[123.45,41.8], 太原:[112.5,37.8], 锦州:[121.127,41.09], 延安:[109.5,36.6], '皮岛（椵岛一带）':[124.6,39.6], '双岛一带':[121.2,38.8]};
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
test('Ningyuan and north Shaanxi are two pressures, never a transport route',async()=>{
  const {lessonView}=await lesson;
  const views=new Map([['liaoxi',entry('北京','宁远（今兴城）')],['hunger',entry('北京','延安')]]);
  const v=p=>lessonView('s02',p,views,anchor).render;
  assert.deepEqual(v('garrison').guidedCities.map(c=>c.name),['北京','锦州']);
  assert.deepEqual(v('supplies').guidedCities.map(c=>c.name),['宁远（今兴城）']);
  assert.deepEqual(v('hunger').guidedCities.map(c=>c.name),['北京','延安']);
  assert.deepEqual(v('compare').guidedCities.map(c=>c.name),['北京','宁远（今兴城）','延安']);
  assert(v('compare').guidedCities[2].approximate);
  for(const phase of ['garrison','court','compare','recap']){
    assert.deepEqual(v(phase).routes,[]);assert.deepEqual(v(phase).claimIds,[]);
  }
});
test('The first island is a retained base; only the later scene introduces the encounter and outcome',async()=>{
  const {lessonView}=await lesson;
  const views=new Map([['mainland',entry('宁远（今兴城）','锦州')],
    ['island',entry('皮岛（椵岛一带）','宁远（今兴城）')],
    ['two-islands',entry('双岛一带','皮岛（椵岛一带）')]]);
  const v=p=>lessonView('s03',p,views).render;
  assert(v('command').guidedCities.some(c=>c.name.startsWith('皮岛')));
  assert(!v('command').guidedCities.some(c=>c.name.startsWith('双岛')));
  assert.match(v('twoIslands').guidedCities[1].label,/会面地/);
  assert.match(v('outcome').guidedCities[1].label,/处置地点/);
  assert(v('outcome').guidedCities.every(c=>c.approximate&&!c.changed));
  assert.equal(v('recap').guidedCities.find(c=>c.name.startsWith('皮岛')).side,'ming');
  assert.deepEqual(v('recap').routes,[]);
});
test('Beijing alert precedes Zunhua falling; both audiences remain in Beijing',async()=>{
  const {lessonView,lessonPhases}=await lesson;
  const views=new Map([['alarm',entry('北京','遵化')],['summoned',entry('北京','宁远（今兴城）')],['custody',entry('北京')]]);
  const v=p=>lessonView('s04',p,views).render;
  assert(!v('intro').guidedCities[0].label.includes('戒严'));
  assert(v('alarm').guidedCities[0].label.includes('戒严'));
  assert(!v('alarm').guidedCities[1].label.includes('失守'));
  assert(v('loss').guidedCities[1].label.includes('失守'));
  assert.equal(v('loss').guidedCities[0].side,'ming');
  assert.deepEqual(v('relief').guidedCities.map(c=>c.name),['北京','宁远（今兴城）']);
  assert.match(v('summoned').guidedCities[0].label,/第一次召见/);
  assert.match(v('custody').guidedCities[0].label,/再召，下狱/);
  for(const p of lessonPhases.s04){assert.deepEqual(v(p).routes,[]); assert.deepEqual(v(p).claimIds,[]);}
});
test("Yuan’s case ends over separate windows without changing the Liaoxi cities",async()=>{
  const {lessonView,lessonPhases}=await lesson;
  const views=new Map([['summons',entry('北京')],['sentence',entry('北京','宁远（今兴城）','锦州')],['still-here',entry('宁远（今兴城）','锦州')],['s04-alarm',entry('遵化')]]);
  const v=p=>lessonView('s05',p,views).render;
  assert(![...lessonPhases.s05.slice(0,3)].some(p=>v(p).guidedCities.some(c=>c.label.includes('处死'))));
  assert.match(v('sentence').guidedCities[0].label,/被处死/);
  assert.match(v('recovery').guidedCities[1].label,/明军收复/);
  assert(!v('charges').guidedCities.some(c=>c.name==='遵化'));
  assert.deepEqual(v('still-here').guidedCities.map(c=>c.label),['宁远 · 明','锦州 · 明']);
  for(const p of lessonPhases.s05){assert(v(p).guidedCities.every(c=>c.side==='ming'&&(c.changed===(p==='recovery'&&c.name==='遵化')))); assert.deepEqual(v(p).routes,[]); assert.deepEqual(v(p).claimIds,[]);}
});
test('Daling offer and return never change Jinzhou allegiance',async()=>{
  const {lessonView,lessonPhases}=await lesson;
  const views=new Map([['pledge',entry('大凌河城一带','锦州')]]);
  const v=p=>lessonView('s06',p,views).render;
  assert(v('intro').guidedCities[1].approximate);
  assert.match(v('supplies').guidedCities[1].label,/被围/);
  assert.match(v('empty').guidedCities[1].label,/粮尽/);
  assert.equal(v('empty').guidedCities[1].side,'ming');
  assert.equal(v('pledge').guidedCities[1].side,'jin');
  for(const p of lessonPhases.s06){
    assert.equal(v(p).guidedCities[0].label,'锦州 · 明');assert(!v(p).guidedCities[0].changed);
    assert.deepEqual(v(p).routes,[]);assert.deepEqual(v(p).claimIds,[]);
  }
});
test('Fengyang and the northern grasslands are distinct times and stakes, not an itinerary',async()=>{
  const {lessonView,lessonPhases}=await lesson;
  const n='归化（今呼和浩特一带）';
  const views=new Map([['two-horizons',entry('北京',n,'凤阳')],['steppe',entry(n)],['mausoleum',entry('凤阳')]]);
  const v=p=>lessonView('s08',p,views).render;
  assert(v('intro').guidedCities.every(c=>!c.changed));
  assert.deepEqual(v('succession').guidedCities.map(c=>c.name),[n]);
  assert(v('succession').guidedCities[0].approximate);
  assert.equal(v('succession').guidedCities[0].side,'neutral');
  assert.deepEqual(v('mausoleum').guidedCities.map(c=>c.label),['凤阳 · 失守']);
  assert.match(v('aftermath').guidedCities[0].label,/皇陵/);
  assert.equal(v('two-horizons').guidedCities.find(c=>c.name==='北京').side,'ming');
  for(const p of lessonPhases.s08){assert.deepEqual(v(p).routes,[]);assert.deepEqual(v(p).claimIds,[]);}
});
for(const id of ['s01','s02','s03','s04','s05','s06','s08','s09','s11','s18'])test(id+' score preserves named boundaries both ways',async()=>{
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
test('1636 changes the state name in the same city; captivity is not territorial change', async()=>{
  const {lessonView,lessonPhases}=await lesson;
  const city='盛京（沈阳）', area='盩厔（今周至）';
  const views=new Map([['parallel',entry(city,area)],['dynasty',entry(city)],
    ['shaanxi',entry(area)],['s08-overview',entry('北京')]]);
  const v=p=>lessonView('s09',p,views);
  assert(!v('intro').render.guidedCities.some(c=>/大清|被擒/.test(c.label)));
  const [beijing, old]=v('court').render.guidedCities;
  const [beijingAfter, renamed]=v('qing').render.guidedCities;
  assert.deepEqual(beijingAfter,beijing);
  assert.deepEqual([old.lon,old.lat,old.name],[renamed.lon,renamed.lat,renamed.name]);
  assert.equal(old.side,'jin');
  assert.equal(renamed.side,'qing');
  assert(renamed.changed&&!beijingAfter.changed);
  assert.match(v('qing').render.guidedDate,/四月/);
  const [before]=v('shaanxi').render.guidedCities;
  const [after]=v('capture').render.guidedCities;
  assert(before.approximate&&after.approximate&&!after.changed&&after.side==='neutral');
  assert(!before.label.includes('被擒')&&after.label.includes('被擒'));
  assert.match(v('capture').render.guidedDate,/七月/);
  for(const p of lessonPhases.s09){
    assert.deepEqual(v(p).visibleCards,[]);
    assert.deepEqual(v(p).render.routes,[]);
    assert.deepEqual(v(p).render.claimIds,[]);
  }
});
test('Lu has a bounded geographic result and command comparison, not a Gao-location marker',async()=>{
  const {lessonView,lessonPhases,proposalCards}=await lesson;
  const views=new Map([['summons',entry('北京')],['julu',entry('巨鹿一带')]]);
  const v=p=>lessonView('s11',p,views);
  assert.deepEqual(v('division').render.guidedCities.map(c=>c.name),['北京']);
  assert.deepEqual(proposalCards('s11','division').map(x=>[x.name,x.detail]),
    [['卢象升','宣府、大同、山西'],['高起潜','关宁诸路']]);
  assert.deepEqual(proposalCards('s11','julu'),[]);
  assert(!v('julu').render.guidedCities[1].label.includes('兵败'));
  assert.match(v('result').render.guidedCities[1].label,/兵败/);
  for(const p of lessonPhases.s11){
    assert(v(p).render.guidedCities.every(c=>['北京','巨鹿一带'].includes(c.name)&&!c.changed));
    assert.deepEqual(v(p).visibleCards,[]);
    assert.deepEqual(v(p).render.routes,[]);
    assert.deepEqual(v(p).render.claimIds,[]);
  }
  assert.equal(v('result').render.guidedCities[0].side,'ming');
  assert(v('result').render.guidedCities[1].approximate);
});
