// Engineering audition only. The campaign keeps its cursor and save while the
// audio borrows its map. Claim windows come from the normal director policies.
import './atlas-film-clock.js';
import './atlas-march-motion.js';

import './atlas-film-timeline.js';
const $=id=>document.getElementById(id);
const stamp=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
export function mount({rail,session,compiled,story,evidence,windows,stage,reduced,show,restore}){
  const chapters=new Set(['s07','s10']);
  let track,timeline,views,moves,chapter;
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
  function prepare(id,score){
    chapter=id;track=score;
    timeline=window.AtlasFilmTimeline.create(track);
    views=new Map();moves=new Map();
    const available=new Map();
    const reader=window.AtlasDirectorSession.create(compiled,{rawScenes:story.scenes,evidence,windows});
    reader.select(id);
    compiled.scenes.find(s=>s.id===id).beats.forEach((beat,i)=>{
      const v=reader.seek(i);
      if(v.visibleCards.length&&!v.render.captionWithheld)available.set(beat.id,v);
    });
    reader.destroy();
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
  overlay.innerHTML='<img alt=""><span></span>';
  const subtitles=document.createElement('div');
  subtitles.id='guidedCaptions';subtitles.hidden=true;
  $('mapViewport').after(overlay,subtitles);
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
  #guidedCaptions:not([hidden]):not(:empty){display:block;position:absolute;bottom:38px;left:50%;transform:translateX(-50%);width:max-content;max-width: min(92%,34em);text-align:center;text-wrap:balance;pointer-events:none;z-index:9;background:#091916df;color:#fff9e6;padding:5px 9px;font:500 clamp(15px,1.7vw,23px)/1.48 sans-serif;border-radius:5px}
  #guidedPair:not([hidden]){position:absolute;inset:6% 3% 31%;display:flex;justify-content:center;gap:2%}
  #guidedPair div{isolation:isolate;position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;width:48%;max-width:460px;border:1px solid #baa176;color:#dac39b;text-align:center;font-size:clamp(13px,1.7vw,22px);padding:3%}
  #guidedPair svg{position:absolute;inset:0;width:100%;height:100%;z-index:-2}
  #guidedPair div:before{content:'';position:absolute;inset:0;background:linear-gradient(#081613ed,transparent 47%,#091812ef);z-index:-1}
  #guidedPair b{display:block;color:#ffeeca;text-shadow:0 1px 6px #000;font:600 1.6em serif}
  #guidedPair em,#guidedPair small{font:inherit;text-shadow:0 1px 2px #000;text-wrap:balance}
  #guidedPair[data-focus="north"] div:first-child,#guidedPair[data-focus="south"] div:last-child{box-shadow:inset 0 0 0 2px #fed498;border-color:#fed498}
  #guidedInset:has(#guidedPair:not([hidden])){bottom:38px}
  #guidedCC[aria-pressed="true"],#guidedStart:not([hidden]){color:#ffd78d;background:#70432a}
  #guidedControls button{min-height:44px;color:inherit;white-space:nowrap}
  #guidedControls input{min-width:32px;flex:1;max-width:680px;accent-color:#d99f5f}
  #guidedControls output{white-space:nowrap;font-variant-numeric:tabular-nums}
  @media(max-width:520px){#guidedControls:not([hidden]){gap:3px;padding-inline:3px;font-size:11px}#guidedControls button{padding-inline:6px;font-size:13px}}
  #guidedInset{position:absolute;inset:0;z-index:6;pointer-events:none;overflow:hidden;background:#132621}
  #guidedInset img{width:100%;height:100%;object-fit:cover}
  #guidedInset span{position:absolute;top:12%;left:7%;padding:.4em;background:#142b28dd;color:#f3deb2}
  #guidedInset[data-chapter] span{inset:42% auto auto 12%;font-size:clamp(20px,4vw,44px)}
  #directorControls[hidden],#guidedStart[hidden],body.guiding #campaignPanel{display:none!important}
  `;
  document.head.append(style);
  const play=$('guidedPlay'),seek=$('guidedSeek'),time=$('guidedTime'),panel=$('evidencePanel');

  let clock=null,source=null,active=false,serial=0,last=null,blocked=false;
  function paint(ms,{reducedMotion}){
    if(!active)return;
    const {shot,cue,progress}=timeline.sample(ms);
    const departure=chapter==='s10'&&shot.stage==='departure';
    const map=shot.kind==='map';
    const key=map?shot.stage||shot.beatId:'insert';
    if(key!==last){
      previousZoom=null;returning=false;
      const v=views.get(shot.id);
      show(v.render,v.visibleCards);
      $('mapViewport').dataset.guidedStage=key;
      last=key;
    }
    const pair=shot.beatId==='review';
    $('guidedPair').hidden=!pair;
    if(pair)$('guidedPair').dataset.focus=shot.id.endsWith('.2')?'north':shot.id.endsWith('.3')?'south':'both';
    overlay.querySelector('span').hidden=pair;
    overlay.hidden=map;
    const img=overlay.querySelector('img');
    const k=reducedMotion?0:progress*progress*(3-2*progress);
    if(!map){
      const detail=shot.kind==='closeup';
      overlay.toggleAttribute('data-chapter',!detail);
      img.hidden=!detail;
      if(detail){
        const src=shot.image;
        if(img.getAttribute('src')!==src)img.src=src;
        img.style.transform='scale('+(1+k*.05)+')';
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
    active=false;last=null;sample=null;direction.style.display='none';
    clock?.destroy();clock=null;
    if(source)URL.revokeObjectURL(source);
    delete $('mapViewport').dataset.guidedStage;
    subtitles.hidden=true;subtitles.textContent='';
    source=null;overlay.hidden=true;controls.hidden=true;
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
  seek.addEventListener("keydown",event=>{if(["ArrowRight","ArrowLeft"].includes(event.key)&&clock){event.preventDefault();clock.pause();previousZoom=null;clock.seek(Math.max(0,Math.min(track.durationMs,seek.valueAsNumber+(event.key==="ArrowRight"?5000:-5000))));}});
  seek.oninput=()=>{if(!clock)return;clock.pause();previousZoom=null;clock.seek(seek.valueAsNumber);};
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
      else if(!blocked&&!clock?.getState().playing)play.textContent='继续';
      $('timeline').inert=blocked;
      return true;
    }};
}
