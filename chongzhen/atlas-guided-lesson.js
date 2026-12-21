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
const yan=['延安','陕北 · 延安一带','neutral'];
const pidao=['皮岛（椵岛一带）','皮岛一带 · 东江镇据点','ming'];
const shuang=['双岛一带','双岛一带 · 处置地点','neutral'];
const meetingIsland=['双岛一带','双岛一带 · 会面地','neutral'];
const east=['liaoxi',110,[capital,ningyuan]];
const north=['hunger',110,[capital,yan]];
const wide=['liaoxi',145,[capital,['宁远（今兴城）','宁远 · 欠饷','ming'],['延安','延安一带 · 饥荒','neutral']]];
const sea=['island',126,[ningyuan,pidao]];
const shores=['mainland',69,[ningyuan,jinzhou]];
const bothIslands=['two-islands',92,[pidao,shuang]];
const s02={garrison:['liaoxi',99,[capital,jinzhou]],court:['liaoxi',64,[capital]],promise:east,
  supplies:['liaoxi',64,[ningyuan]],hunger:north,burden:north,compare:wide,recap:wide};
const s03={mainland:shores,island:sea,supply:sea,command:sea,
  twoIslands:['two-islands',92,[pidao,meetingIsland]],outcome:bothIslands,recap:['mainland',139,[ningyuan,jinzhou,pidao,shuang]]};
const zOld=['遵化','遵化 · 明','ming'];
const zLost=['遵化','遵化 · 失守','neutral'];
const bjAlarm=['北京','北京 · 戒严','ming'];
const appointed=['宁远（今兴城）','宁远 · 辽西任地','ming'];
const s04={intro:['alarm',94,[capital,zOld]],alarm:['alarm',94,[bjAlarm,zOld]],
  loss:['alarm',94,[bjAlarm,zLost]],relief:['summoned',119,[bjAlarm,appointed]],
  summoned:['summoned',55,[['北京','北京 · 第一次召见','ming']]],
  second:['custody',55,[['北京','北京 · 第二次召见','ming']]],
  custody:['custody',55,[['北京','北京 · 再召，下狱','ming']]],
  recap:['custody',55,[['北京','北京 · 袁崇焕被拘','ming']]]};
const s05={custody:['summons',57,[['北京','北京 · 袁崇焕仍被拘','ming']]],
  continuity:['sentence',127,[capital,ningyuan,jinzhou]],
  recovery:['summons',94,[capital,['遵化','遵化 · 明军收复','ming']]],
  charges:['summons',57,[['北京','北京 · 袁案审讯','ming']]],
  sentence:['sentence',127,[['北京','北京 · 袁崇焕被处死','ming'],ningyuan,jinzhou]],
  'still-here':['still-here',63,[ningyuan,jinzhou]]};
const daling='大凌河城一带';
const intact=[daling,'大凌河城 · 明','ming'];
const depleted=[daling,'大凌河城 · 粮尽','ming'];
const surrendered=[daling,'大凌河城 · 降后金','jin'];
const pair6=(d)=>['pledge',61,[jinzhou,d]];
const s06={intro:pair6(intact),fortress:pair6(intact),supplies:pair6([daling,'大凌河城 · 被围','ming']),empty:pair6(depleted),pledge:pair6(surrendered),
  family:pair6(surrendered),return:pair6(surrendered),recap:pair6(surrendered)};
const steppe=['归化（今呼和浩特一带）','归化 · 草原参照','neutral'];
const fengyang=['凤阳','凤阳 · 明','ming'];
const fengyangLost=['凤阳','凤阳 · 失守','neutral'];
const ancestral=['凤阳','凤阳 · 皇陵楼殿受损','neutral'];
const s08={intro:['two-horizons',205,[capital,steppe,fengyang]],
  steppe:['steppe',85,[steppe]],succession:['steppe',85,[steppe]],
  mausoleum:['mausoleum',74,[fengyangLost]],aftermath:['mausoleum',74,[ancestral]],
  'two-horizons':['two-horizons',205,[capital,steppe,['凤阳','凤阳 · 皇陵旧事','neutral']]]};
const city9='盛京（沈阳）', county9='盩厔（今周至）';
const old9=[city9,'盛京 · 后金','jin'], new9=[city9,'盛京 · 大清','qing'];
const neutral9=[county9,'盩厔 · 今周至一带','neutral'];
const captured9=[county9,'周至一带 · 高迎祥被擒','neutral'];
const s09={intro:['parallel',169,[[city9,'盛京','neutral'],neutral9]],
  court:['dynasty',105,[capital,old9]],qing:['dynasty',105,[capital,new9]],
  shaanxi:['shaanxi',69,[neutral9]],capture:['shaanxi',69,[captured9]],
  recap:['parallel',169,[[city9,'盛京 · 四月立大清','qing'],[county9,'周至一带 · 七月擒高迎祥','neutral']]]};
const julu='巨鹿一带', juluNeutral=[julu,'巨鹿一带','neutral'];
const juluResult=[julu,'巨鹿一带 · 卢象升兵败','neutral'];
const pair11=(city)=>['julu',100,[capital,city]];
const s11={neutral:['summons',68,[bjAlarm]],court:['summons',62,[['北京','北京 · 崇祯召对','ming']]],
  counsel:['summons',62,[capital]],division:['summons',71,[capital]],
  julu:pair11(juluNeutral),result:pair11(juluResult),recap:pair11(juluResult)};
const rules={s01:open,s02,s03,s04,s05,s06,s08,s09,s11,s18:close};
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
  const lookup=id==='s18'?{'太原':'taiyuan'}:
    id==='s09'?{'北京':'s08-overview'}:id==='s11'?{'北京':'summons'}:
    id==='s02'?{'延安':'hunger'}:id==='s03'?{'皮岛（椵岛一带）':'island','双岛一带':'two-islands'}:id==='s05'?{'遵化':'s04-alarm'}:{};

  if(!base)throw Error('Unbound classroom view');
  const guidedCities=cities.map(([name,label,side])=>{
    const src=(id==='s01'||id==='s02'&&phase==='garrison')&&name==='锦州'?(jinzhouAnchor?.name===name?jinzhouAnchor:null):
      (lookup[name]?available.get(lookup[name])?.render:base)?.places.find(p=>p.name===name);
    if(!src||!Number.isFinite(src.lon)||!Number.isFinite(src.lat))throw Error('Unbound classroom place '+name);
    return {name,lon:src.lon,lat:src.lat,kind:'city',label,side,changed:(name==='遵化'&&(id==='s04'&&phase==='loss'||id==='s05'&&phase==='recovery'))||(id==='s06'&&phase==='pledge'&&name===daling)||(id==='s08'&&phase==='mausoleum'&&name==='凤阳')||(id==='s09'&&phase==='qing'&&name===city9),approximate:name.includes('一带')||name==='延安'||name===county9,
      focused:(id==='s02'&&(phase==='supplies'&&name.startsWith('宁远')||phase==='hunger'&&name==='延安'))||
        (id==='s03'&&(phase==='island'&&name.startsWith('皮岛')||phase==='outcome'&&name.startsWith('双岛')))||
        (id==='s04'&&(phase==='alarm'&&name==='北京'||phase==='loss'&&name==='遵化'))||
        (id==='s06'&&((['supplies','empty','pledge'].includes(phase)&&name===daling)||(['family','return'].includes(phase)&&name==='锦州')))||
        (id==='s08'&&phase==='mausoleum'&&name==='凤阳')||
        (id==='s09'&&phase==='capture'&&name===county9)||(id==='s11'&&phase==='result'&&name===julu)};
  });
  const center=guidedCities.reduce(([x,y],c)=>[x+c.lon/guidedCities.length,y+c.lat/guidedCities.length],[0,0]);
  const guidedDate=id==='s01'?({
     gate:'1627 年｜农历五月',wall:'1627 年｜农历五月',terms:'1627 年｜农历五月',
     corridor:'1627 年｜初夏',northeast:'1627 年｜农历六月',turn:'1627 年｜回看五月',
     accession:'1627 年｜农历八月',court:'1627 年｜农历十一月',
     era:'1627 年 → 1628 年',recap:'1627 年｜回看北京与关外',hook:'1628 年｜崇祯元年'
  })[phase]:id==='s02'?'1628 年｜崇祯元年':
    id==='s03'?'1629 年｜崇祯二年夏':
    id==='s04'?(['second','custody','recap'].includes(phase)?'崇祯二年｜农历十二月':'崇祯二年｜秋冬'):
    id==='s05'?(phase==='recovery'?'1630 年｜崇祯三年农历五月':['sentence','still-here'].includes(phase)?'1630 年｜崇祯三年农历八月':'1630 年｜崇祯三年'):
    id==='s06'?'1631 年｜崇祯四年':
    id==='s08'?(['intro','two-horizons'].includes(phase)?'1634–1635 年｜南北两事':
     phase==='steppe'?'1634 年｜草原':phase==='succession'?'1635 年｜草原':'1635 年｜崇祯八年正月'):
    id==='s09'?(['court','qing'].includes(phase)?'1636 年｜农历四月':
      ['shaanxi','capture'].includes(phase)?'1636 年｜农历七月':'1636 年｜盛京与陕西'):
    id==='s11'?(['julu','result'].includes(phase)?'崇祯十一年｜冬':phase==='recap'?'崇祯十一年｜秋到冬':'崇祯十一年｜京师戒严'):
    phase==='question'?'1644 年｜崇祯十七年':
    ['march','repeat','recap'].includes(phase)?'1644 年｜农历三月':'1644 年｜农历二月';
  return {render:{...base,beatId:phase,guidedDate,caption:'',places:[],guidedCities,routes:[],
    camera:{...base.camera,center},distance,claimIds:[]},visibleCards:[]};
}
export function proposalCards(id,phase){
  if(id==='s11'&&phase==='division')return [
    {name:'卢象升',detail:'宣府、大同、山西',result:'所节制的援军'},
    {name:'高起潜',detail:'关宁诸路',result:'所节制的援军'}
  ];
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
