// Engineering audition only. The campaign keeps its cursor and save while the
// audio borrows its map. Claim windows come from the normal director policies.
import './atlas-film-clock.js';
import './atlas-march-motion.js';

import './atlas-film-timeline.js';
import {lessonPhases,lessonView,proposalCards} from './atlas-guided-lesson.js';
const $=id=>document.getElementById(id);
const stamp=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
export function mount({rail,session,compiled,story,evidence,windows,stage,reduced,show,restore}){
  const chapters=new Set(['s01','s02','s03','s04','s05','s06','s08','s09','s11','s18','s07','s10','s14','s19']);
  if(window.storymapOfflineHas)for(const id of chapters){
    if(!window.storymapOfflineHas('assets/guided/'+id+'.json'))chapters.delete(id);
  }
  let track,timeline,views,moves,chapter,cueStarts;
  const behindInsert=new Map();
  // Each restriction is narrower than (or equal to) the standard campaign
  // grant. In particular the Xiamen introduction has no encounter pin.
  const coast={
    north:['dengzhou',null,['登州'],69],
    departure:['dengzhou','dengzhou-departure',['登州'],69],
    trade:['liaoluo',null,[],88],
    xiamen:['liaoluo','xiamen-dispute',['厦门'],36],
    bay:['liaoluo','liaoluo-encounter',['厦门','料罗湾'],32],
    base:['dayuan','dayuan-base',['料罗湾','大员'],59]
  };
  const windows07=new Map([
    ['dengzhou.address','north'],['dengzhou.departure','departure'],
    ['separator.coast','break'],['liaoluo.zheng','trade'],
    ['liaoluo.dispute.3','xiamen'],['liaoluo.bay','bay'],
    ['dayuan.market','trade'],['dayuan.market.2','base'],['review.emperor','recap']
  ]);
  const phaseOrder={
    ...lessonPhases,
    s14:['overview','relief','songshan','holdout','jinzhou','recap'],
    s19:['overview','beijing','change','news','recap']
  };
  function readback(id,phase,available,shot){
    if(lessonPhases[id])return lessonView(id,phase,available,evidence.s14?.places?.jinzhou);
    const keys=id==='s14'?['songshan','jinzhou']:['beijing','xian','nanjing'];
    const ordinal=phaseOrder[id].indexOf(phase);
    const late=id==='s14'?ordinal>=4:ordinal>=2;
    const beat=id==='s14'?late?'jinzhou':'songshan':late?'after':'before';
    const base=available.get(beat);
    const allowed=id==='s14'?(phase==='songshan'&&shot.id!=='songshan.change.2'?['hong-songshan']:phase==='jinzhou'?['zu-jinzhou']:[]):
      phase==='change'?['beijing-shun']:phase==='news'?['nanjing-ming','xian-founded']:[];
    const visibleCards=base.visibleCards.filter(c=>allowed.includes(c.claimId));
    if(visibleCards.length!==allowed.length)throw Error('Unbound guided grant');
    const cities=keys.map((k,i)=>{
      const p=evidence[id]?.places?.[k];
      if(!p||!Number.isFinite(p.lon)||!Number.isFinite(p.lat))throw Error('Unbound guided place');
      const changed=id==='s14'?i===0?ordinal>=2:late:i===0&&late;
      const status=id==='s14'?i===0?(changed?'失守':'明军驻守'):(changed?'出降':'明军仍守'):
        i===0?(changed?'大顺':'明'):(i===1?'大顺':'明');
      return {kind:'city',name:p.name,label:p.name+' · '+status,lon:p.lon,lat:p.lat,
        focused:id==='s14'?(phase==='relief'||phase==='songshan'?i===0:phase==='holdout'||phase==='jinzhou'?i===1:false):
          phase==='beijing'||phase==='change'?i===0:phase==='news'?i===2:false,
        side:id==='s14'?(changed?'qing':'ming'):(status==='明'?'ming':'shun'),
        changed:phase===(id==='s14'?(i===0?'songshan':'jinzhou'):'change')&&changed};
    });
    if(id==='s19'&&phase==='overview'&&shot.kind==='map'&&shot.focusPlace==='shengjing'){
      const p=evidence.s10?.places?.shenyang;
      if(!p||!Number.isFinite(p.lon)||!Number.isFinite(p.lat))throw Error('Unbound regional reference');
      cities.push({kind:'city',name:p.name,label:'盛京 · 清（远参）',lon:p.lon,lat:p.lat,side:'neutral',changed:false});
    }
    const center=cities.reduce(([x,y],c)=>[x+c.lon/cities.length,y+c.lat/cities.length],[0,0]);
    return {render:{...base.render,beatId:phase,places:[],guidedCities:cities,routes:[],
      camera:{...base.render.camera,center},distance:id==='s14'?(phase==='overview'?31:18):145,
      claimIds:visibleCards.map(c=>c.claimId)},visibleCards};
  }
  function prepare(id,score){
    chapter=id;track=score;behindInsert.clear();
    timeline=window.AtlasFilmTimeline.create(track);
    views=new Map();moves=new Map();cueStarts=new Map();
    const available=new Map();
    const reader=window.AtlasDirectorSession.create(compiled,{rawScenes:story.scenes,evidence,windows});
    reader.select(id);
    compiled.scenes.find(s=>s.id===id).beats.forEach((beat,i)=>{
      const v=reader.seek(i);
      if((phaseOrder[id]||v.visibleCards.length)&&!v.render.captionWithheld)available.set(beat.id,v);
    });
    if(id==='s05'){
      reader.select('s04');
      const alarm=reader.seek(0);
      if(!alarm.render.captionWithheld&&alarm.render.places.some(p=>p.name==='遵化'))available.set('s04-alarm',alarm);
    }
    if(id==='s09'){
      reader.select('s08');
      const overview=reader.seek(2);
      if(!overview.render.captionWithheld&&overview.render.places.some(p=>p.name==='北京'))available.set('s08-overview',overview);
    }
    reader.destroy();
    if(phaseOrder[id]){
      let cursor=-1;
      for(const shot of track.shots){
        if(shot.sceneId!==id||shot.march||(lessonPhases[id]&&shot.kind!=='map'))throw Error('Invalid guided chapter');
        const i=phaseOrder[id].indexOf(shot.stage);
        if(shot.kind==='closeup'&&(i!==cursor||shot.image!==({s14:'assets/film/s14-empty-grain.webp',s19:'assets/film/s19-gray-eaves.webp'})[id]))
          throw Error('Unbound guided illustration');
        if(i<0||i<cursor||i>cursor+1)throw Error('Invalid guided phase order');
        if(i!==cursor)cueStarts.set(shot.stage,shot.atMs);
        cursor=i;
        const v=readback(id,shot.stage,available,shot);
        if(shot.kind==='closeup'){
          behindInsert.set(shot.id,{render:{...v.render,claimIds:[]},visibleCards:[]});
          const preload=new Image();
          preload.src=window.storymapOfflineAsset?.(shot.image)??shot.image;
        }
        if(shot.kind!=='map'){
          v.render={...v.render,beatId:'insert',guidedCities:[],claimIds:[]};v.visibleCards=[];
        }
        views.set(shot.id,v);
      }
      if(cursor!==phaseOrder[id].length-1)throw Error('Incomplete guided chapter');
      return;
    }
    const first=available.get(id==='s07'?'dengzhou':'meeting');
    if(!first)throw Error('Missing chapter');
    function restrict(base,beat,claim,names,distance){
      const places=base.render.places.filter(p=>names.some(n=>p.name.startsWith(n)));
      const visibleCards=base.visibleCards.filter(c=>claim&&c.claimId===claim);
      if(places.length!==names.length||visibleCards.length!==(claim?1:0))throw Error('Missing grant '+beat);
      const camera={...base.render.camera};
      if(places.length===1)camera.center=[places[0].lon,places[0].lat];
      return {render:{...base.render,beatId:beat,caption:'',places,distance,camera,
        claimIds:visibleCards.map(c=>c.claimId)},visibleCards};
    }
    let phase=null;
    const windows10=new Map([['together','meeting'],['departure','departure'],['residence','hostage']]);
    const policy=id==='s07'?windows07:windows10;
    const boundaries=[...policy.keys()];
    for(const shot of track.shots){
      if(shot.sceneId!==id)throw Error('Mismatched chapter');
      if(policy.has(shot.id)){
        if(boundaries.shift()!==shot.id)throw Error('Invalid chapter order');
        phase=policy.get(shot.id);
      }
      if((id==='s07'||shot.kind==='map')&&(shot.stage||shot.beatId)!==phase)
        throw Error('Premature chapter grant');
      if(shot.march&&(id!=='s10'||shot.kind!=='map'))throw Error('Unsupported motion');
      if(shot.kind==='closeup'&&!/^assets\/film\/(warm-quilt|papers-(window|crease|negative))\.webp$/.test(shot.image))
        throw Error('Missing illustration');
      if(shot.kind!=='map'){
        views.set(shot.id,restrict(first,'insert',null,[]));
        continue;
      }
      if(id==='s07'){
        const rule=coast[shot.stage];
        if(!rule||rule[0]!==shot.beatId)throw Error('Missing coastal rule '+shot.stage);
        const [beat,claim,names,distance]=rule;
        views.set(shot.id,restrict(available.get(beat),beat,claim,names,distance));
        continue;
      }
      if(!available.has(shot.beatId))throw Error('Missing S10 grant');
      views.set(shot.id,shot.stage==='departure'?restrict(first,'departure',null,['三田渡']):available.get(shot.beatId));
      const m=shot.march;
      if(!m)continue;
      if(shot.stage!=='departure'||shot.beatId!=='hostage'||m.from!=='三田渡一带'||m.to!=='盛京（沈阳）'||
          m.startMs<shot.atMs||m.endMs>timeline.sample(shot.atMs).shot.endMs)throw Error('Unexpected motion');
      const [a,b]=[m.from,m.to].map(name=>{
        const place=available.get('hostage').render.places.find(p=>p.name===name);
        return stage.xz(place.lon,place.lat);
      });
      moves.set(shot.id,window.AtlasMarchMotion.create([.12,.54].map(r=>a.map((n,i)=>n+r*(b[i]-n))),
        {startMs:m.startMs,durationMs:m.endMs-m.startMs}));
    }
    if(boundaries.length)throw Error('Missing chapter cut');
  }
  const open=document.createElement('button');
  open.id='guidedStart';open.hidden=true;open.textContent='听本幕讲述';rail.append(open);
  const controls=document.createElement('div');
  controls.id='guidedControls';controls.hidden=true;
  controls.innerHTML='<button id="guidedPlay">播放</button><input id="guidedSeek" type="range" aria-label="讲述进度" min="0" step="1" value="0"><output id="guidedTime"></output><button id="guidedCC" aria-pressed="true">字幕</button><button id="guidedExit" aria-label="结束讲述">退出</button>';
  rail.after(controls);
  const overlay=document.createElement('div');
  overlay.id='guidedInset';overlay.hidden=true;
  overlay.innerHTML='<img alt=""><span></span><button id="guidedMapPeek" type="button" hidden>查看此时地图</button>';
  const subtitles=document.createElement('div');
  subtitles.id='guidedCaptions';subtitles.hidden=true;
  const proposals=document.createElement('aside');
  proposals.id='guidedProposals';proposals.hidden=true;
  proposals.setAttribute('aria-label','南迁提议对照');
  $('mapViewport').after(overlay,proposals,subtitles);
  const cc=$('guidedCC');
  cc.onclick=()=>{
    subtitles.hidden=!subtitles.hidden;
    cc.setAttribute('aria-pressed',String(!subtitles.hidden));
  };
  // Independent regional crops of the credited relief, never a continuous voyage.
  const crop=box=>'<svg aria-hidden="true" viewBox="'+box+'" preserveAspectRatio="xMidYMid slice"><image href="assets/relief.jpg" width="1464" height="1152"/></svg>';
  overlay.insertAdjacentHTML('beforeend','<div id="guidedPair" hidden>'+
    '<div>'+crop('724 318 235 300')+'<em>渤海沿岸</em><b>登州</b><small>孔有德、耿仲明</small></div>'+
    '<div>'+crop('680 737 265 315')+'<em>台湾海峡</em><b>料罗湾</b><small>郑芝龙与荷兰东印度公司</small></div></div>');
  overlay.insertAdjacentHTML('afterend','<svg id="guidedDirection" aria-hidden="true" style="display:none;position:absolute;inset:0;width:100%;height:100%;pointer-events:none"><path stroke="#fcd496" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 8"/><g><path d="M0 0V-26" stroke="#f4d690" stroke-width="2"/><path d="M0 -26Q8 -30 21 -25L16 -20L21 -15Q11 -18 0 -14Z" fill="#a73b23" stroke="#f4d690"/></g></svg>');
  const direction=$('guidedDirection');
  let sample=null,previousZoom=null,returning=false;
  function project(toScreen){
    if(!sample?.head)return;
    const [x,y]=toScreen(sample.head),[a,b]=toScreen(sample.trail[0]);
    const r=Math.min(1,58/(Math.hypot(x-a,y-b)||1));
    direction.querySelector('path').setAttribute('d','M'+[x+r*(a-x),y+r*(b-y)]+' L'+[x,y]);
    direction.querySelector('g').setAttribute('transform','translate('+[x,y]+')');
    direction.style.display='';
  }
  const style=document.createElement('style');
  style.textContent=`
  #guidedControls:not([hidden]){display:flex;align-items:center;justify-content:center;gap:8px;background:#102e2c;color:#efdcb3;font-size:13px;padding:3px 8px}
  .guiding .viewport .marker.place::before{display:none}
  .guiding .viewport .marker-guide{stroke:#ffe4a0;stroke-width:1.4}
  .film-region-anchor{fill:#25352e;stroke:#ffe4a0;stroke-width:1.7}
  .film-region-anchor.film-region-approx{stroke-dasharray:3 2;fill:#10292555;stroke-width:1.65}
  #guidedCaptions:not([hidden]):not(:empty){display:block;position:absolute;bottom:38px;left:50%;transform:translateX(-50%);width:max-content;max-width: min(92%,34em);text-align:center;text-wrap:balance;pointer-events:none;z-index:9;background:#091916df;color:#fff9e6;padding:5px 9px;font:500 clamp(15px,1.7vw,23px)/1.48 sans-serif;border-radius:5px}
  #guidedProposals:not([hidden]){position:absolute;z-index:7;inset:auto 4% 104px;display:flex;gap:6px;justify-content:center;pointer-events:none}
  #guidedProposals section{max-width:260px;flex:0 1 45%;padding:6px 9px;border:1px solid #967948;border-radius:4px;background:#102925ed;color:#f2e0b6;text-align:center;line-height:1.35}
  #guidedProposals b,#guidedProposals small{display:block;text-wrap:balance}
  #guidedProposals b{font-size:clamp(13px,1.8vw,20px)}
  #guidedProposals small{color:#f5ca7e;font-size:clamp(11px,1.15vw,14px)}
  @media(max-width:420px){#guidedProposals:not([hidden]){inset-inline:3%;bottom:101px}#guidedProposals section{padding-inline:4px}}
  #guidedPair:not([hidden]){position:absolute;inset:6% 3% 31%;display:flex;justify-content:center;gap:2%}
  #guidedPair div{isolation:isolate;position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;width:48%;max-width:460px;border:1px solid #baa176;color:#dac39b;text-align:center;font-size:clamp(13px,1.7vw,22px);padding:3%}
  #guidedPair svg{position:absolute;inset:0;width:100%;height:100%;z-index:-2}
  #guidedPair div:before{content:'';position:absolute;inset:0;background:linear-gradient(#081613ed,transparent 47%,#091812ef);z-index:-1}
  #guidedPair b{display:block;color:#ffeeca;text-shadow:0 1px 6px #000;font:600 1.6em serif}
  #guidedPair em,#guidedPair small{font:inherit;text-shadow:0 1px 2px #000;text-wrap:balance}
  #guidedPair[data-focus="north"] div:first-child,#guidedPair[data-focus="south"] div:last-child{box-shadow:inset 0 0 0 2px #fed498;border-color:#fed498}
  .guiding #markers .hub{border-color:var(--side);box-shadow:0 2px 8px #081b1cd9;background:#132621;color:var(--side);padding:3px 6px;text-shadow:none}
    .guiding #markers .hub.moment-pin{border-width:2px;background:#2b1915;color:#ffe5b5;box-shadow:0 0 18px rgba(248,191,109,var(--guided-change-glow,0)),0 2px 8px #081b1cd9}
  .guiding #markers .hub.moment-pin::after{content:'';position:absolute;inset:-7px;border:1px solid #ffd991;opacity:var(--guided-change-glow,0);border-radius:4px;pointer-events:none}
  .guiding #markers .hub.guided-focus{outline:1px solid var(--side);outline-offset:2px}
  .guiding #markers .hub+.hub{white-space:nowrap}
  #guidedInset:has(#guidedPair:not([hidden])){bottom:38px}
  #guidedCC[aria-pressed="true"],#guidedStart:not([hidden]){color:#ffd78d;background:#70432a}
  #guidedControls button{min-height:44px;color:inherit;white-space:nowrap}
  #guidedControls input{min-width:32px;flex:1;max-width:680px;accent-color:#d99f5f}
  #guidedControls output{white-space:nowrap;font-variant-numeric:tabular-nums}
  @media(max-width:520px){#guidedControls:not([hidden]){gap:3px;padding-inline:3px;font-size:11px}#guidedControls button{padding-inline:6px;font-size:13px}}
  #guidedInset{position:absolute;inset:0;z-index:6;pointer-events:none;overflow:hidden;background:#132621}
  #guidedInset img{width:100%;height:100%;object-fit:cover}
  #guidedInset[data-detail="empty-grain"] img{object-position:24% 54%;transform-origin:25% 62%}
  #guidedInset[data-detail="gray-eaves"] img{object-position:57% 51%;transform-origin:56% 48%}
  #guidedMapPeek{position:absolute;top:10%;right:5%;pointer-events:auto;min-height:44px;padding:4px 10px;border:1px solid #8e7860;border-radius:5px;background:#142b28ee;color:#f3deb2}
  #guidedInset span{position:absolute;top:12%;left:7%;padding:.4em;background:#142b28dd;color:#f3deb2}
  #guidedInset[data-chapter] span{inset:42% auto auto 12%;font-size:clamp(20px,4vw,44px)}
  #directorControls[hidden],#guidedStart[hidden],body.guiding #campaignPanel{display:none!important}
  `;
  document.head.append(style);
  const play=$('guidedPlay'),seek=$('guidedSeek'),time=$('guidedTime'),panel=$('evidencePanel');

  let clock=null,source=null,active=false,serial=0,last=null,blocked=false,exploreInsert=false;
  const peek=$('guidedMapPeek');
  let currentShot=null;
  function updatePeek(playing){
    peek.hidden=playing||exploreInsert||!behindInsert.has(currentShot?.id);
  }
  peek.onclick=()=>{
    if(!active||clock.getState().playing||!behindInsert.has(currentShot?.id))return;
    exploreInsert=true;
    paint(clock.getState().ms,{reducedMotion:reduced});
    play.focus({preventScroll:true});
  };
  function paint(ms,{reducedMotion}){
    if(!active)return;
    const {shot,cue,progress}=timeline.sample(ms);
    currentShot=shot;
    if(!behindInsert.has(shot.id))exploreInsert=false;
    const explore=exploreInsert&&behindInsert.has(shot.id);
    const departure=chapter==='s10'&&shot.stage==='departure';
    const map=shot.kind==='map';
    const key=explore?'peek-'+shot.stage:map?(shot.focusPlace==='shengjing'?'overview-north':chapter==='s14'&&shot.id==='songshan.change.2'?'songshan-fall':shot.stage||shot.beatId):'insert';
    if(key!==last){
      previousZoom=null;returning=false;
      const v=explore?behindInsert.get(shot.id):views.get(shot.id);
      show(v.render,v.visibleCards);
      const notes=proposalCards(chapter,shot.stage);
      proposals.setAttribute('aria-label',chapter==='s11'?'援军分属对照':'南迁提议对照');
      proposals.hidden=!notes.length;
      proposals.replaceChildren(...notes.map(({name,detail,result})=>{
        const card=document.createElement('section');
        for(const [tag,label] of [['small',result],['b',name],['small',detail]]){
          const node=document.createElement(tag);node.textContent=label;card.append(node);
        }
        return card;
      }));
      $('mapViewport').dataset.guidedStage=key;
      last=key;
    }
    if(phaseOrder[chapter]){
      const glow=!reducedMotion&&key!=='insert'?Math.max(0,1-(ms-(cueStarts.get(shot.stage)??0))/1250):0;
      $('mapViewport').style.setProperty('--guided-change-glow',String(glow.toFixed(3)));
    }
    const pair=chapter==='s07'&&shot.beatId==='review';
    $('guidedPair').hidden=!pair;
    if(pair)$('guidedPair').dataset.focus=shot.id.endsWith('.2')?'north':shot.id.endsWith('.3')?'south':'both';
    overlay.querySelector('span').hidden=pair;
    overlay.hidden=map||explore;
    updatePeek(clock?.getState().playing);
    const img=overlay.querySelector('img');
    const k=reducedMotion?0:progress*progress*(3-2*progress);
    if(!map){
      const detail=shot.kind==='closeup';
      overlay.toggleAttribute('data-chapter',!detail);
      img.hidden=!detail;
      overlay.dataset.detail=detail?shot.id:'';
      if(detail){
        const src=shot.image;
        if(!/^assets\/(film|guided)\/[a-z0-9-]+\.webp$/.test(src))throw Error('Invalid guided illustration');
        if(img.getAttribute('src')!==src)img.src=src;
        const pan=shot.id==='gray-eaves'?k*2:0;
        img.style.transform='scale('+(1+k*(shot.id==='empty-grain'?.14:.07))+') translateX(-'+pan+'%)';
      }
      overlay.querySelector('span').textContent=detail?'场景演绎':shot.title;
    }
    const from=shot.camera?.from??1;
    const zoom=from+((shot.camera?.to??from)-from)*k;
    sample=reducedMotion?null:moves.get(shot.id)?.sample(ms);
    if(sample?.phase==='hold')sample=null;
    if(!sample)direction.style.display='none';
    if(zoom!==previousZoom||returning||sample){
      stage.aim(zoom,returning);previousZoom=zoom;returning=false;
    }
    const badge=departure?'北行示意':'合成旁白 · 评审';
    if($('previewBadge').textContent!==badge)$('previewBadge').textContent=badge;
    if(subtitles.textContent!==(cue?.text||''))subtitles.textContent=cue?.text||'';
    if($('sceneSummary').textContent!==(shot.title||''))$('sceneSummary').textContent=shot.title||'';
    seek.value=String(ms);time.textContent=stamp(ms)+' / '+stamp(track.durationMs);
  }
  function exit(){
    serial++;
    open.disabled=false;open.textContent='听本幕讲述';
    if(!active)return;
    active=false;last=null;sample=null;exploreInsert=false;currentShot=null;direction.style.display='none';
    clock?.destroy();clock=null;
    if(source)URL.revokeObjectURL(source);
    delete $('mapViewport').dataset.guidedStage;
    $('mapViewport').style.removeProperty('--guided-change-glow');
    subtitles.hidden=true;subtitles.textContent='';
    source=null;overlay.hidden=true;proposals.hidden=true;proposals.replaceChildren();controls.hidden=true;
    document.body.classList.remove('guiding');
    restore();
  }
  open.onclick=async()=>{
    session.pause();
    const ticket=++serial;
    open.disabled=true;open.textContent='载入讲述…';
    try{
      const id=session.view().render.sceneId;
      if(!chapters.has(id))throw Error('Unknown chapter');
      const load=ext=>fetch(new URL('assets/guided/'+id+ext,import.meta.url),{signal:AbortSignal.timeout(30000)});
      const [json,res]=await Promise.all([load('.json'),load('.mp3')]);
      const score=await json.json();
      if(!res.ok)throw Error('Audio unavailable');
      const blob=await res.blob();
      if(ticket!==serial)return;
      if(session.view().interruptedBy.length||session.view().render.sceneId!==id||session.view().render.playing){exit();return;}
      prepare(id,score);seek.max=track.durationMs;
      subtitles.hidden=cc.getAttribute('aria-pressed')!=='true';
      source=URL.createObjectURL(blob);
      active=true;blocked=false;
      document.body.classList.add('guiding');
      controls.hidden=false;rail.hidden=true;
      $('mapViewport').scrollIntoView({block:'start',behavior:'instant'});
      clock=window.AtlasFilmClock.create({durationMs:track.durationMs,audioSrc:source,reducedMotion:reduced,onFrame:paint,
        onState(playing,state){
          if(!active)return;
          if(playing&&exploreInsert){exploreInsert=false;paint(state.ms,{reducedMotion:reduced});}
          updatePeek(playing);
          play.textContent=playing?'暂停':state.status==='error'?'音轨异常':state.status==='ended'?'重播':'继续';
          $('mapViewport').dataset.playing=String(playing);
        }});
      clock.seek(0);await clock.play();
    }catch(error){console.warn('Guided playback:',error.message);
      if(ticket!==serial)return;
      exit();open.textContent='重试讲述';
    }
  };
  play.onclick=()=>{
    if(blocked||panel.open||!clock)return;
    if(clock.getState().playing)clock.pause();else {returning=true;clock.play();}
  };
  seek.addEventListener("keydown",event=>{if(["ArrowRight","ArrowLeft"].includes(event.key)&&clock){event.preventDefault();clock.pause();exploreInsert=false;previousZoom=null;clock.seek(Math.max(0,Math.min(track.durationMs,seek.valueAsNumber+(event.key==="ArrowRight"?5000:-5000))));}});
  seek.oninput=()=>{if(!clock)return;const at=seek.valueAsNumber;clock.pause();exploreInsert=false;previousZoom=null;clock.seek(at);};
  $('guidedExit').onclick=exit;
  panel.addEventListener('click',()=>clock?.pause(),true);
  return {exit,project,reduce(value){reduced=value;clock?.setReducedMotion(value);},
    sync(f,reasons){
      blocked=!!reasons.length;
      open.hidden=!chapters.has(f.sceneId)||blocked;
      if(!active)return false;
      if(blocked)clock?.pause();
      play.disabled=blocked;
      if(reasons.includes('overlay'))play.textContent='先收起史料';
      else if(!blocked&&!clock?.getState().playing){
        const status=clock?.getState().status;
        play.textContent=status==='ended'?'重播':status==='error'?'音轨异常':'继续';
      }
      $('timeline').inert=blocked;
      return true;
    }};
}
