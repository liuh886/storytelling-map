// Geographic editing only: no routes, no interpolated inter-theater camera,
// and no carry-over of an expired evidence grant.
(function(host){
  'use strict';
  const starts=[0,104000,114000,201000,262000];
  const phases=['dengzhou','separator','liaoluo','dayuan','review'];
  const phaseAt=ms=>phases[starts.findLastIndex(t=>t<=ms)];
  const roles=Object.freeze({
    dengzhou:'离开地',xiamen:'贸易冲突前情',liaoluo:'交锋地',dayuan:'公司据点 · 日志背景'
  });
  const allowed={
    dengzhou:['dengzhou-departure'],liaoluo:['liaoluo-encounter','xiamen-dispute'],dayuan:['dayuan-base']
  };
  const placement={dengzhou:['dengzhou'],liaoluo:['liaoluo','xiamen'],dayuan:['liaoluo','dayuan']};
  const distances={dengzhou:69,liaoluo:32,dayuan:59};
  const review=Object.freeze([
    Object.freeze({title:'北 · 渤海沿岸',items:Object.freeze(['dengzhou'])}),
    Object.freeze({title:'南 · 台湾海峡',items:Object.freeze(['liaoluo','dayuan'])})
  ]);
  function create(evidence,views){
    const places={};
    for(const [key,role] of Object.entries(roles)){
      const p=evidence?.places?.[key];
      if(!p||!(typeof p.name==='string'&&Number.isFinite(p.lon)&&Number.isFinite(p.lat)))
        throw new Error('Missing S07 geographic anchor '+key);
      places[key]=Object.freeze({name:p.name,lon:p.lon,lat:p.lat,label:p.name+' · '+role});
    }
    const history={};
    for(const [key,ids] of Object.entries(allowed)){
      const v=views.get(key);
      const visibleCards=v?.visibleCards.filter(c=>ids.includes(c.claimId));
      if(visibleCards?.length!==ids.length||new Set(visibleCards.map(c=>c.claimId)).size!==ids.length||
         !placement[key].every(k=>v.f.places.some(p=>p.name===places[k].name&&p.lon===places[k].lon&&p.lat===places[k].lat)))
        throw new Error('Missing S07 grant '+key);
      const locations=placement[key].map(k=>places[k]);
      history[key]={visibleCards,frame:{id:'s07',date:'1633年',center:[locations[0].lon,locations[0].lat],
        zoom:8,filmDistance:distances[key],cameraMode:'overview',places:locations,realms:[],routes:[]}};
    }
    function validate(s,endMs){
      const phase=phaseAt(s.atMs),next=starts.find(t=>t>s.atMs)??Infinity;
      const validKind=phase==='review'||phase==='separator'?s.kind==='chapter':['map','closeup'].includes(s.kind);
      if(s.sceneId!=='s07'||s.beatId!==phase||!validKind||endMs>next||s.march||s.stage||s.camera)
        throw new Error('Unbound S07 shot '+s.id);
    }
    const reviewPanels=review.map(({title,items})=>({title,items:items.map(k=>({name:places[k].name,role:roles[k]}))}));
    function project(ms,kind){
      const beatId=phaseAt(ms);
      if(beatId==='review')return {reviewPanels,visibleCards:[]};
      if(kind!=='map'||!history[beatId])return {visibleCards:[]};
      const v=history[beatId];
      return {...v,f:{sceneId:'s07',beatId,places:v.frame.places,routes:[],cards:v.visibleCards,sources:[]}};
    }
    return Object.freeze({validate,project});
  }
  const api=Object.freeze({create,phaseAt});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else host.AtlasFilmS07=api;
})(globalThis);
