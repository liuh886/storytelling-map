// Engineering audition only. The campaign keeps its cursor and save while the
// audio borrows its map. Claim windows come from the normal director policies.
import './atlas-film-clock.js';
import './atlas-march-motion.js';
import './atlas-film-score.js';
import './atlas-film-timeline.js';
const $=id=>document.getElementById(id);
const stamp=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
export function mount({rail,session,compiled,story,evidence,windows,stage,reduced,show,restore}){
  const track=window.AtlasFilmScores.s10;
  const timeline=window.AtlasFilmTimeline.create(track);
  const available=new Map();
  const reader=window.AtlasDirectorSession.create(compiled,{rawScenes:story.scenes,evidence,windows});
  reader.select('s10');
  compiled.scenes.find(s=>s.id==='s10').beats.forEach((beat,i)=>{
    const v=reader.seek(i);
    if(['meeting','hostage'].includes(beat.id)&&v.visibleCards.length)available.set(beat.id,v);
  });
  reader.destroy();
  const moves=new Map();
  for(const shot of track.shots){
    if(shot.kind==='map'&&(shot.sceneId!=='s10'||!available.has(shot.beatId)))throw Error('Missing S10 grant');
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
  const open=document.createElement('button');
  open.id='guidedStart';open.hidden=true;open.textContent='听本幕讲述';rail.append(open);
  const controls=document.createElement('div');
  controls.id='guidedControls';controls.hidden=true;
  controls.innerHTML='<button id="guidedPlay">播放</button><input id="guidedSeek" type="range" aria-label="讲述进度" min="0" step="1" value="0"><output id="guidedTime"></output><button id="guidedExit">结束讲述</button>';
  rail.after(controls);
  const overlay=document.createElement('div');
  overlay.id='guidedInset';overlay.hidden=true;
  overlay.innerHTML='<img alt=""><span></span>';
  $('mapViewport').after(overlay);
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
  #guidedControls button{min-height:44px;color:inherit;white-space:nowrap}
  #guidedControls input{min-width:32px;flex:1;max-width:680px;accent-color:#d99f5f}
  #guidedControls output{white-space:nowrap;font-variant-numeric:tabular-nums}
  #guidedInset{position:absolute;inset:0;z-index:6;pointer-events:none;overflow:hidden;background:#132621}
  #guidedInset img{width:100%;height:100%;object-fit:cover}
  #guidedInset span{position:absolute;top:12%;left:7%;padding:.4em;background:#142b28dd;color:#f3deb2}
  #guidedInset[data-chapter] span{inset:42% auto auto 12%;font-size:clamp(20px,4vw,44px)}
  #directorControls[hidden],#guidedStart[hidden],body.guiding #campaignPanel{display:none!important}
  `;
  document.head.append(style);
  const play=$('guidedPlay'),seek=$('guidedSeek'),time=$('guidedTime'),panel=$('evidencePanel');
  seek.max=track.durationMs;
  let clock=null,source=null,active=false,serial=0,last=null,blocked=false;
  function paint(ms,{reducedMotion}){
    if(!active)return;
    const {shot,cue,progress}=timeline.sample(ms);
    const departure=shot.stage==='departure';
    const map=shot.kind==='map';
    const key=!map?'insert':departure?'departure':shot.beatId;
    if(key!==last){
      previousZoom=null;returning=false;
      const v=available.get(key);
      const base=v||available.get('meeting');
      if(!base)throw Error('Missing approved meeting');
      const f=v?v.render:{...base.render,beatId:key,claimIds:[],places:departure?
        base.render.places.filter(p=>p.name==='三田渡一带'):[],cards:[],sources:[],caption:''};
      show(f,v?.visibleCards||[]);
      last=key;
    }
    overlay.hidden=map;
    const img=overlay.querySelector('img');
    const k=reducedMotion?0:progress*progress*(3-2*progress);
    if(!map){
      const detail=shot.kind==='closeup';
      overlay.toggleAttribute('data-chapter',!detail);
      img.hidden=!detail;
      if(detail){
        const src=shot.image||'assets/palace-dusk.webp';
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
    $('previewBadge').textContent=departure?'北行示意 · 试音':'测试配音';
    $('sceneSummary').textContent=cue?.text||'';
    seek.value=String(ms);time.textContent=stamp(ms)+' / '+stamp(track.durationMs);
  }
  function exit(){
    serial++;
    open.disabled=false;open.textContent='听本幕讲述';
    if(!active)return;
    active=false;last=null;sample=null;direction.style.display='none';
    clock?.destroy();clock=null;
    if(source)URL.revokeObjectURL(source);
    source=null;overlay.hidden=true;controls.hidden=true;
    document.body.classList.remove('guiding');
    restore();
  }
  open.onclick=async()=>{
    session.pause();
    const ticket=++serial;
    open.disabled=true;open.textContent='载入讲述…';
    try{
      const res=await fetch(new URL(track.audioSrc,import.meta.url),{signal:AbortSignal.timeout(20000)});
      if(!res.ok)throw Error('Audio unavailable');
      const blob=await res.blob();
      if(ticket!==serial)return;
      if(session.view().interruptedBy.length||session.view().render.sceneId!=='s10'||session.view().render.playing){exit();return;}
      source=URL.createObjectURL(blob);
      active=true;blocked=false;
      document.body.classList.add('guiding');
      controls.hidden=false;rail.hidden=true;
      clock=window.AtlasFilmClock.create({durationMs:track.durationMs,audioSrc:source,reducedMotion:reduced,onFrame:paint,
        onState(playing,state){
          if(!active)return;
          play.textContent=playing?'暂停':state.status==='error'?'音轨异常':state.status==='ended'?'重播':'继续';
          $('mapViewport').dataset.playing=String(playing);
        }});
      clock.seek(0);await clock.play();
    }catch{
      if(ticket!==serial)return;
      exit();open.textContent='重试讲述';
    }
  };
  play.onclick=()=>{
    if(blocked||panel.open||!clock)return;
    if(clock.getState().playing)clock.pause();else {returning=true;clock.play();}
  };
  seek.oninput=()=>{if(!clock)return;clock.pause();previousZoom=null;clock.seek(seek.valueAsNumber);};
  $('guidedExit').onclick=exit;
  panel.addEventListener('click',()=>clock?.pause(),true);
  return {exit,project,reduce(value){reduced=value;clock?.setReducedMotion(value);},
    sync(f,reasons){
      blocked=!!reasons.length;
      open.hidden=f.sceneId!=='s10'||blocked;
      if(!active)return false;
      if(blocked)clock?.pause();
      play.disabled=blocked;
      if(reasons.includes('overlay'))play.textContent='先收起史料';
      else if(!blocked&&!clock?.getState().playing)play.textContent='继续';
      $('timeline').inert=blocked;
      return true;
    }};
}
