// Geographic editing only: no routes, no interpolated inter-theater camera,
// and no carry-over of an expired evidence grant.
(function(host){
  'use strict';
  const phases=['dengzhou','separator','liaoluo','dayuan','review'];
  const readings={pair:'两片海',names:'两组人',roles:'三个地名',source:'事与书',south:'海峡两边'};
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
  function create(evidence,views,{shots,durationMs}){
    // The score owns timing. A beat can occur in only one contiguous run;
    // its name, never its length or its screen focus, selects the grant.
    const starts=[],cuts=[];
    let position=-1,reading=-1;
    if(!Number.isFinite(durationMs)||durationMs<=0)throw new Error('Invalid S07 duration');
    for(const shot of shots){
      const {atMs,beatId,kind,focusPlace,recall}=shot;
      if(!Number.isFinite(atMs)||atMs>=durationMs||(cuts.length?atMs<=cuts.at(-1).atMs:atMs!==0))
        throw new Error('Invalid S07 cue time');
      if(position<0||beatId!==phases[position]){
        if(++position>=phases.length||beatId!==phases[position])throw new Error('Invalid S07 phase order');
        starts.push(atMs);
      }
      if(focusPlace!==undefined&&(kind!=='map'||!placement[beatId]?.includes(focusPlace)))
        throw new Error('Invalid S07 focus');
      if(beatId==='review'){
        const index=Object.keys(readings).indexOf(recall);
        if(index<0||index<reading||index>reading+1)throw new Error('Invalid S07 review order');
        reading=index;
      }else if(recall!==undefined)throw new Error('Unexpected S07 review');
      cuts.push({atMs,kind,focusPlace,recall});
    }
    if(starts.length!==phases.length||reading!==Object.keys(readings).length-1)
      throw new Error('Incomplete S07 edit');
    const phaseAt=ms=>Number.isFinite(ms)&&ms>=0&&ms<=durationMs?phases[starts.findLastIndex(t=>t<=ms)]:undefined;
    shots.forEach((s,i)=>validate(s,shots[i+1]?.atMs??durationMs));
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
      const phase=phaseAt(s.atMs),next=starts.find(t=>t>s.atMs)??durationMs;
      const validKind=phase==='review'||phase==='separator'?s.kind==='chapter':['map','closeup'].includes(s.kind);
      if(!phase||!Number.isFinite(endMs)||endMs<=s.atMs||s.routes||s.sceneId!=='s07'||s.beatId!==phase||!validKind||endMs>next||s.march||s.stage||s.camera)
        throw new Error('Unbound S07 shot '+s.id);
    }
    const reviewPanels=review.map(({title,items})=>({title,items:items.map(k=>({name:places[k].name,role:roles[k]}))}));
    function project(ms,kind){
      const beatId=phaseAt(ms);
      if(!beatId)return {visibleCards:[]};
      const shot=cuts.findLast(c=>c.atMs<=ms);
      if(beatId==='review')return {reviewPanels,recall:[shot.recall,readings[shot.recall]],visibleCards:[]};
      if(shot.kind!==kind)return {visibleCards:[]};
      if(kind!=='map'||!history[beatId])return {visibleCards:[]};
      const v=history[beatId];
      return {...v,focus:places[shot.focusPlace]?.name,f:{sceneId:'s07',beatId,places:v.frame.places,routes:[],cards:v.visibleCards,sources:[]}};
    }
    return Object.freeze({validate,project,phaseAt});
  }
  const api=Object.freeze({create});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else host.AtlasFilmS07=api;
})(globalThis);
