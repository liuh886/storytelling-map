/* Editorial film phase projection. Site coordinates are from the reviewed
   scene gazetteer; outcomes and cards must still match the director grant. */
(function(host){
  'use strict';
  const first=98000,last=214000;
  const phaseAt=ms=>ms<first?'leadup':ms<last?'songshan':'jinzhou';
  function create(evidence,views){
    const keys=['songshan','jinzhou'];
    const anchors=keys.map(k=>{
      const p=evidence?.places?.[k];
      if(!(p&&Number.isFinite(p.lon)&&Number.isFinite(p.lat)&&p.name===({songshan:'松山一带',jinzhou:'锦州'})[k]))
        throw new Error('Unbound S14 anchor '+k);
      return {kind:'city',label:p.name,lon:p.lon,lat:p.lat};
    });
    const grants=keys.map((k,i)=>{
      const view=views.get(k);
      const claim=i===0?'hong-songshan':'zu-jinzhou';
      const cards=view?.visibleCards.filter(c=>c.claimId===claim);
      if(!(cards?.length===1&&view.f.places.some(p=>p.name===anchors[i].label&&p.lon===anchors[i].lon&&p.lat===anchors[i].lat)))
        throw new Error('Unbound S14 grant '+k);
      return cards[0];
    });
    function validate(s,endMs){
      if(s.sceneId!=='s14'||s.march||s.stage||phaseAt(s.atMs)!==s.beatId||
        (s.atMs<first&&endMs>first)||(s.atMs<last&&endMs>last))
        throw new Error('Unbound S14 phase window '+s.id);
    }
    function project(ms){
      const id='s14',beatId=phaseAt(ms),phase=keys.indexOf(beatId);
      const visibleCards=phase<0?[]:[grants[phase]];
      const date=['崇祯十四年 · 辽西地理参照','崇祯十五年二月（农历） · 松山','崇祯十五年三月（农历） · 锦州'][phase+1];
      const people=['','松山一带：洪承畴被俘','锦州：祖大寿出降'][phase+1];
      const realms=anchors.map((p,i)=>({...p,name:p.label+(i<=phase?(i===0?' · 已失守':' · 已出降'):''),
        side:i<=phase?'qing':'neutral',changed:i<=phase}));
      return {visibleCards,people,frame:{id,date,center:[anchors[0].lon,anchors[0].lat],zoom:8,
        cameraMode:'overview',filmDistance:19,places:[],realms,routes:[]},
        f:{sceneId:id,beatId,places:[],routes:[],cards:visibleCards,sources:[]}};
    }
    return Object.freeze({validate,project});
  }
  const api=Object.freeze({create,phaseAt});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else host.AtlasFilmS14=api;
})(globalThis);
