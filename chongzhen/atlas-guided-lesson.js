// Classroom geography is editorial: only existing scene places, no grants,
// no routes or choice consequences and no reuse of the next scene's geometry.
const capital=['北京','北京 · 明','ming'];
const pass=['山海关','山海关','neutral'];
const ningyuan=['宁远（今兴城）','宁远 · 明','ming'];
const shenyang=['沈阳','沈阳 · 后金','jin'];
const jinzhou=['锦州','锦州 · 明','ming'];
const open={
  gate:['accession',26,[jinzhou]],wall:['accession',31,[jinzhou]],
  terms:['accession',105,[capital,jinzhou]],
  corridor:['beyond-pass',108,[capital,pass,ningyuan,jinzhou]],
  northeast:['two-centres',116,[capital,ningyuan,jinzhou,shenyang]],
  turn:['accession',74,[['北京','北京 · 天启帝','ming']]],
  accession:['accession',74,[['北京','北京 · 朱由检即位','ming']]],
  court:['accession',74,[['北京','北京 · 朱由检','ming']]],
  era:['accession',74,[['北京','北京 · 明','ming']]],
  recap:['two-centres',116,[capital,ningyuan,jinzhou,shenyang]],
  hook:['two-centres',108,[capital,ningyuan,jinzhou]]
};
const bj=['beijing',78,[capital]];
const close={question:bj,taiyuan:['beijing',88,[capital,['太原','太原 · 已失守','neutral']]],
  emperor:bj,prince:bj,retained:bj,compare:bj,february:bj,march:bj,repeat:bj,recap:bj};
const rules={s01:open,s18:close};
const proposals={
  emperor:['a'],prince:['b'],retained:['a','b'],compare:['a','b'],
  february:['a','b'],march:['a'],repeat:['b'],recap:['a','b']
};
export const lessonPhases=Object.fromEntries(Object.entries(rules).map(([id,r])=>[id,Object.keys(r)]));
export function lessonView(id,phase,available,jinzhouAnchor){
  const rule=rules[id]?.[phase];
  if(!rule)throw Error('Unknown classroom phase');
  const [beat,distance,cities]=rule;
  const base=available.get(beat)?.render;
  const taiyuan=available.get('taiyuan')?.render;
  if(!base)throw Error('Unbound classroom view');
  const guidedCities=cities.map(([name,label,side])=>{
    const src=id==='s01'&&name==='锦州'?(jinzhouAnchor?.name===name?jinzhouAnchor:null):
      (name==='太原'?taiyuan:base)?.places.find(p=>p.name===name);
    if(!src||!Number.isFinite(src.lon)||!Number.isFinite(src.lat))throw Error('Unbound classroom place '+name);
    return {name,lon:src.lon,lat:src.lat,kind:'city',label,side,changed:false};
  });
  const center=guidedCities.reduce(([x,y],c)=>[x+c.lon/guidedCities.length,y+c.lat/guidedCities.length],[0,0]);
  const guidedDate=id==='s01'?({
     gate:'1627 年｜农历五月',wall:'1627 年｜农历五月',terms:'1627 年｜农历五月',
     corridor:'1627 年｜初夏',northeast:'1627 年｜农历六月',turn:'1627 年｜回看五月',
     accession:'1627 年｜农历八月',court:'1627 年｜农历十一月',
     era:'1627 年 → 1628 年',recap:'1627 年｜回看北京与关外',hook:'1628 年｜崇祯元年'
  })[phase]:phase==='question'?'1644 年｜崇祯十七年':
    ['march','repeat','recap'].includes(phase)?'1644 年｜农历三月':'1644 年｜农历二月';
  return {render:{...base,beatId:phase,guidedDate,caption:'',places:[],guidedCities,routes:[],
    camera:{...base.camera,center},distance,claimIds:[]},visibleCards:[]};
}
export function proposalCards(id,phase){
  if(id!=='s18')return [];
  const result={
    february:'二月 · 未落实',
    march:'三月 · 再请，未实行',
    repeat:'三月 · 再请，未实行',
    recap:'未实行'
  }[phase]||'提议';
  return (proposals[phase]||[]).map(p=>p==='a'
    ?{name:'皇帝去南京',detail:phase==='march'?'李建泰再请':'李明睿提议',result}
    :{name:'皇帝守北京，太子去南京',detail:'李邦华请太子监国',result});
}
