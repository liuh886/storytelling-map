/* Opt-in source preview. stage.js never boots its legacy scene on this path.
   One session owns the clock. Replaying a publication never falls back to the
   scene's full summary, people, evidence list or overlays. */
import './atlas-narrative-compiler.js';
import './atlas-narrative-runtime.js';
import './atlas-director-evidence.js';
import './atlas-director-view.js';
import './atlas-director-session.js';
import {mountCampaign} from './atlas-campaign-browser.js';
import {score,windows,editorialNotes,beijingLedger} from './atlas-director-score.js';

const $=id=>document.getElementById(id);
const questions={
  s07:'两片海，相隔多远？',s10:'会面之后，世子在哪里？',
  s14:'松山和锦州，谁在先？',s19:'三座城，哪一座变了？'
};
export function create(story,evidence,reduced,onFrame,mountGuided,stage) {
  const compiled=window.AtlasNarrativeCompiler.compile(story,{evidence,score});
  // Only chronology and a readback question, not legacy titles that may spoil later beats.
  const scenes=compiled.scenes.map(({id,date})=>({
    id,date:editorialNotes[id]?.displayDate||date,year:date.match(/[0-9]{4}/)?.[0]||'—',
    title:questions[id]||editorialNotes[id]?.question||'地理底图'
  }));
  const positions=new Map(scenes.map((s,i)=>[s.id,i]));
  const container=$('mapViewport');
  const inspector=$('evidencePanel');
  let previous;
  const session=window.AtlasDirectorSession.create(compiled,{
    rawScenes:story.scenes,evidence,windows,reducedMotion:reduced,onChange:publish
  });
  const rail=document.createElement('div');
  rail.id='directorControls';
  rail.className='camera-actions';
  rail.setAttribute('role','group');
  rail.setAttribute('aria-label','本幕分拍');
  const skin=document.createElement('style');
  skin.textContent=`
    #directorControls{background:var(--lacquer);color:var(--cream);display:flex;justify-content:center;gap:4px;flex-wrap:wrap}
    #directorControls button{min-height:44px;min-width:56px;flex:none;padding-inline:7px;color:inherit}
    #directorControls button:focus-visible{outline-color:var(--gold)}
    #directorControls button:not(:disabled):hover{background:#304f4a}
    #directorFilm:not([hidden]){display:grid;place-items:center;min-height:44px;padding-inline:8px;color:var(--gold);text-decoration:underline;text-underline-offset:3px}
    #directorPlay:not(:disabled){color:var(--gold)}
    .layout{grid-template-columns:minmax(0,1fr)}
    .marker.evidence-pin.hub{pointer-events:none}
    @media(max-width:650px){
      .masthead{display:none}
      .story{gap:2px 6px;padding-block:6px}
      .kicker #sceneDate,.kicker .dot{display:none}
      .story h1{font-size:16px}
      #sceneSummary{font-size:14px;line-height:1.45;margin-top:2px}
      .stage{height:clamp(310px,57svh,590px)}
      .north{display:none}
      .map-state{flex-shrink:0}
      .map-legend{max-width:calc(100% - 80px)}
    }
  `;
  document.head.append(skin);
  function action(id,text,handler) {
    const b=document.createElement('button');
    b.type='button';b.id='director'+id;b.textContent=text;
    b.addEventListener('click',handler);rail.append(b);return b;
  }
  const prev=action('Prev','上一拍',()=>session.step(-1));
  const play=action('Play','播放',()=>session.view().render.playing?session.pause():session.play());
  const next=action('Next','下一拍',()=>session.step());
  const replay=action('Replay','重看',()=>session.replay());
  let filmLink;
  if(document.documentElement.dataset.storymapFilm==='preview'){
    filmLink=document.createElement('a');
    filmLink.id='directorFilm';filmLink.hidden=true;
    filmLink.textContent='本幕短片';
    filmLink.setAttribute('aria-label','观看本幕短片（包含本幕完整情节）');
    filmLink.target='_blank';filmLink.rel='noopener';
    filmLink.addEventListener('click',()=>session.pause());
    rail.append(filmLink);
  }
  document.querySelector('.camera-strip').after(rail);
  document.querySelector('.side').hidden=true;
  const live=document.documentElement.dataset.storymapRelease==='campaign';
  const footer=document.querySelector('.hint');
  if(live)for(const part of footer.children)part.hidden=!part.classList.contains('lab-links');
  else footer.hidden=true;
  $('narrationPanel').hidden=true;
  $('sceneSummary').setAttribute('aria-live','polite');
  $('markers').setAttribute('aria-label','本拍地名与城市示意');
  $('roleplayCallout')?.remove();$('roleplayDialog')?.remove();$('openRoleplay')?.remove();
  $('resetView').title='回到本拍的主镜头';
  // Restoring a checkpoint may require load + seek. Only publish the final
  // projection to the UI and save adapter, never the transient opening beat.
  let restoring=false;
  function restore({sceneId,beatIndex}) {
    if(session.view().interruptedBy.length)return;
    restoring=true;
    try {
      session.select(sceneId);
      if(beatIndex)session.seek(beatIndex);
    } finally {restoring=false;}
    publish(session.view());
  }
  const campaign=mountCampaign(compiled,session,restore);
  const guided=mountGuided?.({rail,session,compiled,story,evidence,windows,stage,reduced,
    show(f,cards){
      const i=positions.get(f.sceneId);
      const frame=scenes[i]={...scenes[i],center:f.camera.center,zoom:f.camera.zoom,filmDistance:f.distance,
        cameraMode:'overview',places:f.places,realms:f.guidedCities?.map(c=>({...c,name:c.label}))||[],routes:[]};
      container.dataset.beatId=f.beatId;
      container.dataset.beatIndex=String(f.index);
      $('sceneTitle').textContent=({s01:'北京换了皇帝',s02:'宁远的饷，陕北的粮',s03:'海上的另一条前线',s18:'南京该去谁？',s07:'登州与料罗湾',s10:'父亲回去了',s14:'辽西两城',s19:'京师与两处远方'})[f.sceneId];
      $('sceneIndex').textContent='第 '+(i+1)+' 幕 / '+scenes.length;
      onFrame(i,frame,cards,f);
      if(f.guidedDate){$('sceneDate').textContent=f.guidedDate;$('mapDate').textContent=f.guidedDate;}
    },
    restore(){previous=null;publish(session.view());}
  });
  function publish({render:f,visibleCards,controls:c,interruptedBy}) {
    if(restoring)return;
    if(guided?.sync(f,interruptedBy))return;
    const i=positions.get(f.sceneId), scene=scenes[i];
    const moved=!previous||previous.sceneId!==f.sceneId||previous.beatId!==f.beatId;
    const blocked=interruptedBy.length>0;
    container.dataset.beatId=f.beatId;
    container.dataset.beatIndex=String(f.index);
    container.dataset.playing=String(f.playing);
    container.dataset.interrupted=interruptedBy.join(' ');
    prev.disabled=!c.canPrev;next.disabled=!c.canNext;
    play.disabled=!c.canPlay&&!c.canPause;
    play.textContent=f.playing?'暂停':f.reducedMotion?'手动':f.ended?'已停':'播放';
    replay.disabled=!c.canReplay;
    rail.hidden=f.count<2;
    if(filmLink){
      filmLink.hidden=blocked||!['s07','s10','s14','s19'].includes(f.sceneId);
      if(filmLink.hidden)filmLink.removeAttribute('href');
      else filmLink.href='./?film='+f.sceneId;
    }
    $('prevScene').disabled=blocked||i===0;
    $('nextScene').disabled=blocked||i===scenes.length-1;
    $('timeline').inert=blocked;
    campaign.update(f,interruptedBy);
    if(!moved)return;
    previous=f;
    // The only adapter between a semantic frame and BOTH existing backends.
    // Every camera fit, label and path consumes this clipped geometry.
    const frame={...scene,filmDistance:undefined,center:f.camera.center,zoom:f.camera.zoom,cameraMode:f.camera.mode,
      places:f.places,realms:f.cities.map(c=>({...c,name:c.label,changed:f.changes.includes(c)})),
      routes:f.routes.map(r=>({...r,motion:{effect:'static',delayMs:0,durationMs:0}}))};
    scenes[i]=frame;
    $('sceneIndex').textContent='第 '+(i+1)+' 幕 / '+scenes.length+' · '+(f.index+1)+' / '+f.count+' 拍';
    $('sceneTitle').textContent=f.sceneId===beijingLedger.sceneId&&f.beatId===beijingLedger.beatId?beijingLedger.title:scene.title;
    $('sceneDate').textContent=scene.date;
    $('sceneSummary').textContent=f.captionWithheld?'本幕尚未编排，当前仅供查看地形。':f.caption;
    $('mapDate').textContent=scene.date;
    $('previewBadge').hidden=false;
    $('previewBadge').textContent=f.isDraft?'未审稿':f.compatibilityOnly?'底图预览':f.isEditorial?'编排稿 · 待核':'分镜预演';
    container.dataset.sceneId=f.sceneId;
    onFrame(i,frame,visibleCards,f);
  }
  function pauseFor(reason) {
    session.setInterrupted(reason,true);
    session.setInterrupted(reason,false);
  }
  // Pause in the click task, not only in the asynchronous toggle event.
  inspector.addEventListener('click',()=>session.pause(),true);
  inspector.addEventListener('toggle',()=>session.setInterrupted('overlay',inspector.open));
  document.addEventListener('visibilitychange',()=>session.setInterrupted('hidden',document.hidden));
  return {
    story:{title:live?'崇祯篇':'崇祯篇 · 分镜预演',scenes},
    select(i){
      if(inspector.open)return;
      if(session.view()?.interruptedBy.length)return;
      guided?.exit();
      session.select(scenes[i].id);
      if(document.hidden)session.setInterrupted('hidden',true);
    },
    project:guided?.project,
    pauseExplore(){pauseFor('explore');},
    interrupt:(reason,active)=>session.setInterrupted(reason,active),
    reduce:value=>{guided?.reduce(value);session.setReducedMotion(value);}
  };
}
