// First-party opt-in only. No campaign adapter, save access or independent beat clock.
import './atlas-narrative-compiler.js';
import './atlas-narrative-runtime.js';
import './atlas-director-evidence.js';
import './atlas-director-view.js';
import './atlas-director-session.js';
import './atlas-film-timeline.js';
import './atlas-march-motion.js';
import './atlas-film-clock.js';
import './atlas-film-score.js';
import './atlas-film-s14.js';
import './atlas-film-s07.js';
import {score,windows} from './atlas-director-score.js';

const $=id=>document.getElementById(id);
const stamp=t=>[Math.floor(t/60000),Math.floor(t/1000)%60].map(n=>String(n).padStart(2,'0')).join(':');
const ease=p=>p*p*(3-2*p);
const link=document.createElement('link');
link.rel='stylesheet';link.href=new URL('./atlas-film.css',import.meta.url).href;
document.head.append(link);

// Use the complete recording as a random-access media object. Some static
// preview servers don't implement byte ranges; native currentTime can otherwise
// appear to seek but play from zero. This intentionally stays same-origin.
async function loadTake(path){
  if(!path)return {source:undefined,url:null};
  const uri=new URL(path,import.meta.url);
  if(uri.origin!==location.origin)throw new Error('Cross-origin film take');
  try {
    const res=await fetch(uri,{signal:AbortSignal.timeout(20000)});
    if(!res.ok)throw new Error('Film take: '+res.status);
    const blob=await res.blob();
    if(!blob.size||blob.size>20*1024*1024||
       !/^(audio\/|application\/octet-stream)/i.test(blob.type))throw new Error('Invalid film audio');
    const url=URL.createObjectURL(blob);
    return {source:url,url};
  }catch{
    // An opted-in soundtrack never silently substitutes a running wall clock.
    return {source:'data:audio/mpeg;base64,',url:null};
  }
}
export async function create(raw,evidence,reducedMotion,display,stage) {
  const key=new URLSearchParams(location.search).get('film');
  const id=['s07','s10','s14'].includes(key)?key:'s19';
  const film=window.AtlasFilmScores?.[id]??(id==='s19'?window.AtlasFilmScore:null);
  const timeline=window.AtlasFilmTimeline.create(film);
  const take=await loadTake(film.audioSrc);
  const compiled=window.AtlasNarrativeCompiler.compile(raw,{evidence,score});
  const session=window.AtlasDirectorSession.create(compiled,{rawScenes:raw.scenes,evidence,windows});
  const scene=compiled.scenes.find(s=>s.id===id);
  const views=new Map();
  session.select(id);
  for(const [index,beat] of scene.beats.entries()){
    const {render:f,visibleCards}=session.seek(index);
    if(f.captionWithheld||f.isEditorial||f.isDraft||f.compatibilityOnly)continue;
    views.set(beat.id,{f,visibleCards,frame:{
      id,date:scene.date,center:f.camera.center,zoom:f.camera.zoom,cameraMode:'overview',
      places:f.places,realms:f.cities.map(c=>({...c,name:c.label,changed:f.changes.includes(c)})),routes:[]
    }});
  }
  session.destroy();
  const s14=id==='s14'?window.AtlasFilmS14.create(evidence.s14,views):null;
  const s07=id==='s07'?window.AtlasFilmS07.create(evidence.s07,views):null;
  const motion=new Map();
  for(const s of film.shots){
    if(s07){s07.validate(s,timeline.sample(s.atMs).shot.endMs);continue;}
    if(s.kind!=='map')continue;
    if(s14){s14.validate(s,timeline.sample(s.atMs).shot.endMs);continue;}
    const v=views.get(s.beatId);
    if(!v||s.sceneId!==id)throw new Error('Unbound map shot: '+s.id);
    if(s.stage && (s.stage!=='departure' || id!=='s10'||s.beatId!=='hostage'))
      throw new Error('Unsupported film substage: '+s.id);
    const m=s.march;
    if(!m)continue;
    if(id!=='s10'||s.beatId!=='hostage'||s.stage!=='departure'||!v.visibleCards.some(c=>c.claimId==='sohyeon-hostage')||
       m.from!=='三田渡一带'||m.to!=='盛京（沈阳）'||m.startMs<s.atMs||
       m.endMs>timeline.sample(s.atMs).shot.endMs)throw new Error('Unbound movement: '+s.id);
    const points=[m.from,m.to].map(name=>{
      const p=v.f.places.find(p=>p.name===name);
      return stage.xz(p.lon,p.lat);
    });
    // Short, interior movement glyph; neither endpoint gets a departure/arrival animation.
    const interior=[.24,.68].map(p=>points[0].map((a,i)=>a+(points[1][i]-a)*p));
    motion.set(s.id,window.AtlasMarchMotion.create(interior,{startMs:m.startMs,durationMs:m.endMs-m.startMs}));
  }
  const blank={id,date:scene.date,center:[116,39],zoom:7,cameraMode:'overview',places:[],realms:[],routes:[]};
  const story={title:'崇祯篇 · 影像预演',scenes:[blank]};
  const viewport=$('mapViewport'),box=viewport.parentElement;
  document.body.classList.add('film');
  viewport.setAttribute('aria-label','历史沙盘，拖动或缩放可暂停短片');
  box.insertAdjacentHTML('beforeend',`
    <svg id="filmMarch" aria-hidden="true">
      <path stroke="#321711" stroke-width="5" stroke-dasharray="2 8" stroke-linecap="round"/><path stroke="#ffac69" stroke-width="3" stroke-dasharray="2 8" stroke-linecap="round"/>
      <g><ellipse rx="16" ry="5" cy="-3" fill="#ffad5b" opacity=".19"/>
        <path stroke="#dca86b" stroke-width="2" d="M0-6V-27"/><path d="M1-26Q7-30 20-25L16-20L21-15Q12-19 1-14Z" fill="#a83322" stroke="#ffda92"/></g>
    </svg>
    <div id="filmCut"><img alt=""><span></span><h2></h2><div id="filmReview" hidden></div></div>
    <div id="filmSlug"></div><div id="filmNote"></div>
    <div id="filmCaption"></div>`);
  box.insertAdjacentHTML('afterend',`<nav id="filmControls" aria-label="短片播放">
    <button id="filmPlay" disabled>播放</button>
    <input id="filmSeek" aria-label="短片时间" type="range" min="0" max="${film.durationMs}" step="1" value="0">
    <output id="filmTime"></output><a href="./?director=1">回沙盘</a>
    <small id="filmStatus" role="status"></small></nav>`);
  const cut=$('filmCut'),march=$('filmMarch'),play=$('filmPlay'),seek=$('filmSeek');
  const img=cut.querySelector('img');
  const blockers=new Set(['renderer']);
  let last,head,started=false,playing=false;
  const images=new Map();
  for(const shot of film.shots)if(shot.kind==='closeup'){
    const path=shot.image||'assets/palace-dusk.webp';
    if(!images.has(path)){const image=new Image();image.src=path;images.set(path,image);}
  }
  function clearMovement(){
    head=null;march.style.display='none';
    for(const p of march.querySelectorAll(':scope > path'))p.removeAttribute('d');
    march.querySelector('g').removeAttribute('transform');
  }
  function project(toScreen){
    if(!head)return;
    const trail=head.trail.map(toScreen);
    if(trail.some(p=>!p)){march.style.display='none';return;}
    const [x,y]=trail.at(-1),[a,b]=trail[0];
    // An offset, short wake expresses direction; it is not a surveyed itinerary.
    const length=Math.hypot(x-a,y-b),fraction=Math.min(1,72/(length||1));
    const path='M'+[x+(a-x)*fraction,y+(b-y)*fraction]+' L'+[x,y];
    march.style.display='';
    for(const p of march.querySelectorAll(':scope > path'))p.setAttribute('d',path);
    march.querySelector('g').setAttribute('transform','translate('+trail.at(-1)+')');
    march.style.opacity=String(head.opacity??1);
  }
  function onFrame(ms,{reducedMotion:still}){
    const {shot:s,progress,cue}=timeline.sample(ms);
    const map=s.kind==='map',p07=s07?.project(ms,s.kind),
      view=map?(s14?s14.project(ms):p07||views.get(s.beatId)):null;
    const p=still?0:ease(progress);
    if(last!==s.id){
      last=s.id;
      clearMovement();
      cut.dataset.kind=s.kind;cut.dataset.shot=s.id;
      const review=$('filmReview');
      review.hidden=!p07?.reviewPanels;
      // One absolute cue per cut; no animation timers to drift on reverse seek.
      const recall=p07?.reviewPanels
        ? s.atMs<277000?['pair','两片海']
        : s.atMs<292000?['names','两组人']
        : s.atMs<307000?['roles','三个地名']
        : s.atMs<321000?['source','事与书']
        : ['south','海峡两边'] : null;
      review.dataset.reading=recall?.[0]||'';
      review.replaceChildren();
      for(const panel of p07?.reviewPanels||[]){
        const section=document.createElement('section'), title=document.createElement('strong');
        title.textContent=recall?.[0]==='names'
          ? (review.childElementCount?'郑芝龙所部与荷兰东印度公司':'孔有德、耿仲明部')
          : panel.title;section.append(title);
        for(const item of panel.items){
          const row=document.createElement('p'),name=document.createElement('b'),role=document.createElement('small');
          name.textContent=item.name;role.textContent=item.role;row.append(name,role);section.append(row);
        }
        review.append(section);
      }
      viewport.inert=!map;
      viewport.dataset.sceneId=id;
      viewport.dataset.beatId=view?.f.beatId||'';
      const early=s.stage==='departure';
      const frame=story.scenes[0]=early?{...view.frame,
        places:view.frame.places.filter(p=>p.name!=='盛京（沈阳）'),
        filmFraming:view.frame.places.map(p=>[p.lon,p.lat])
      }:view?.frame||blank;
      const render=early?{...view.f,places:frame.places,title:'其后 · 世子北行',
        caption:'昭显世子随清军北行。这里只概示方向，不标抵达。',cards:[],sources:[]}:view?.f;
      display(0,frame,early?[]:view?.visibleCards||[],render);
      cut.hidden=map;
      cut.querySelector('span').textContent=map?'':s.kind==='chapter'?(p07?.reviewPanels?'1633 年 · 两片海，非同一事件':'崇 祯 纪 事'):'现场演绎 · 非史料影像';
      cut.querySelector('h2').textContent=map?'':(recall?recall[1]:s.title)||'';
      if(s.kind==='closeup')img.src=s.image||'assets/palace-dusk.webp';
      else img.removeAttribute('src');
      $('filmSlug').textContent=map?(s14?view.frame.date:s.title||scene.date):'';
      $('filmNote').textContent=map?(s14?view.people:p07&&s.atMs===201000?'大员 · 热兰遮城所在':s.note||''):'';
      const focus=({beijing:'北京',xian:'西安',nanjing:'南京'})[s.focus]||s.focus||(p07?({114000:'厦门',129000:'料罗湾',144000:'料罗湾',201000:'大员',216000:'料罗湾',247000:'大员'})[s.atMs]:null);
      for(const mark of viewport.querySelectorAll(p07?'.marker.place':'.marker.hub')){
        mark.classList.toggle('film-focus',!!focus&&mark.textContent.includes(focus));
      }
    }
    if(map){
      const from=s14?1:s.camera?.from??1,to=s14?1:s.camera?.to??from;
      const sample=motion.get(s.id)?.sample(ms,{reducedMotion:still});
      const fade=s.march?Math.max(0,Math.min(1,1-(ms-s.march.endMs)/620)):0;
      // Fade a directional graphic; never make it look as if the party encamped
      // at the end of this illustrative stretch.
      head=sample?.head&&fade>0?{...sample,
        opacity:fade*(sample.phase==='hold'?.7:Math.min(1,.62+sample.progress*1.5))}:null;
      if(!head)clearMovement();
      if(s.march)$('filmSlug').textContent=s.march.label;
      stage.camera(from+(to-from)*p);
    }else img.style.transform='scale('+(1+.065*p)+')';
    $('filmCaption').textContent=cue?.text||'';
    seek.value=String(ms);
    $('filmTime').textContent=stamp(ms)+' / '+stamp(film.durationMs);
    stage.draw();
  }
  const clock=window.AtlasFilmClock.create({durationMs:film.durationMs,audioSrc:take.source,reducedMotion,onFrame,
    onState(active,detail){
      playing=active;
      play.textContent=active?'暂停':detail.status==='ended'?'重播':'播放';
      $('filmStatus').textContent=({error:'音轨无法载入，可拖动查看',partial:'音轨提前结束',blocked:'请再次按播放',waiting:'音轨缓冲中',loading:'正在载入'})[detail.status]||(detail.silent?'无声预演':'');
    }});
  const seekTo=ms=>{clock.pause();clock.seek(ms);};
  play.onclick=()=>playing?clock.pause():clock.play();
  seek.oninput=()=>seekTo(seek.valueAsNumber);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clock.pause();});
  window.addEventListener('pagehide',e=>{clock.pause();if(!e.persisted&&take.url)URL.revokeObjectURL(take.url);});
  window.AtlasFilmPreview=Object.freeze({seek:seekTo,drawFrame:clock.drawFrame,getState:clock.getState});
  return {story,project,
    select(){if(!started){started=true;clock.seek(0);}},
    interrupt(reason,active){
      if(active){blockers.add(reason);clock.pause();}else blockers.delete(reason);
      play.disabled=!!blockers.size;
    },
    pauseExplore:clock.pause,reduce:clock.setReducedMotion
  };
}
