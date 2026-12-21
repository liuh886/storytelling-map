(async () => {
  'use strict';
  const $ = id => document.getElementById(id);
  const motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
  let reduced=motionPreference.matches;
  const runtime=window.StoryMapStage;
  const projection=runtime.createProjection(window.StoryMapProgram.BOUNDS);
  const {width:WIDTH,depth:DEPTH,contains:isLL,coords,xz}=projection;
  const RASTER=920;
  const THEATER_LABELS=[
    ['plateau','青藏高原',93.0,32.6],['steppe','漠南草原',109.0,43.5],
    ['liaodong','辽东',122.5,42.0],['korea','朝鲜半岛',128.0,38.0],
    ['capital','京畿',116.4,40.3],['northwest','陕北',108.7,37.6],
    ['central','中原',114.1,34.9],['sichuan','四川',103.6,30.9],
    ['huguang','湖广',112.5,29.7],['jiangnan','江南',119.6,31.4],
    ['southwest','云贵',102.7,25.5],['coast','东南沿海',117.9,25.5],
    ['strait','台湾海峡',120.0,23.5],['japan','日本列岛',138.5,36.5]
  ];
  const COLORS = {water:"#9acddd",amber:"#efc777",neutral:"#d0d4bc",ming:'#a9d4d0',jin:'#eed087',qing:'#e9bc6a',rebel:'#ee9c80',shun:'#ec8d70',mongol:'#c5b8e2',joseon:'#a4cfa3',xi:'#e9b485'};
  const SIDES = {water:"水蓝",amber:"琥珀",neutral:"中性",ming:'明',jin:'后金',qing:'清',rebel:'起事各部',shun:'大顺',mongol:'蒙古诸部',joseon:'朝鲜',xi:'大西'};
  const color = side => COLORS[side] || '#e7cfa3';
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const mix = (a,b,f) => a + (b-a)*f;
  const svg = (name, attrs={}) => {
    const el=document.createElementNS('http://www.w3.org/2000/svg',name);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
    return el;
  };
  const el = (tag,klass,text) => {
    const item=document.createElement(tag);
    if (klass) item.className=klass;
    if (text !== undefined) item.textContent=text;
    return item;
  };
  const button = (klass,text,fn) => {
    const item=el('button',klass,text); item.type='button'; item.addEventListener('click',fn); return item;
  };
  let data=window.CHONGZHEN_STORY;
  let isPreview=false;
  let isProgram=false;
  const params=new URLSearchParams(location.search);
  const requestedPreview=params.get('preview')==='1';
  if(params.get('program')==='1'){
    try{
      const api=window.StoryMapProgram;
      data=api.parse(sessionStorage.getItem(api.KEY)||'');
      isProgram=true;isPreview=true;
    }catch(e){
      $('sceneTitle').textContent='没有可播放的场景脚本';
      $('sceneSummary').textContent='请从「场景脚本」导入并校验；此模式不会替换为内置历史故事。';
      $('docTitle').textContent='场景脚本';
      $('mapState').textContent='等待有效脚本';
      return;
    }
  }else if (requestedPreview) {
    try {
      const stash=JSON.parse(sessionStorage.getItem('chongzhen-authoring-preview-v1') || 'null');
      const candidate=stash?.story || stash;
      if (candidate && Array.isArray(candidate.scenes) && candidate.scenes.length) {
        data={...candidate,people:Array.isArray(candidate.people)?candidate.people:[]}; isPreview=true;
      }
    } catch (_) { /* Show the curated story if the current draft is invalid. */ }
  }
  if (!data || !Array.isArray(data.scenes) || !data.scenes.length) {
    $('sceneTitle').textContent='故事数据未加载';
    $('sceneSummary').textContent='请同时保留本页与配套故事数据文件。';
    $('mapState').textContent='故事数据未加载';
    return;
  }
  let director,guide;
  const campaignRelease=document.documentElement.dataset.storymapRelease==='campaign';
  const film=document.documentElement.dataset.storymapFilm==='preview'&&['1','s19','s10','s14','s07'].includes(params.get('film'))&&!requestedPreview&&!isProgram;
  if(film){
    try {
      const adapter=await import('./atlas-film-browser.js');
      director=await adapter.create(data,window.STORYMAP_EVIDENCE,reduced,displayBeat,{
        xz,camera:filmCamera,draw:()=>renderFrame(0)
      });
      data=director.story;
    } catch(error) {
      console.warn('Film preview unavailable:', error.message);
      $('sceneTitle').textContent='短片预演未就绪';
      $('sceneSummary').textContent='请移除 film 参数，返回原版沙盘。';
      return;
    }
  } else if((campaignRelease||params.get('director')==='1')&&!requestedPreview&&!isProgram){
    try {
      // Source opt-in or the explicit campaign build marker, never imported drafts.
      const adapter=await import('./atlas-director-browser.js');
      await import('./atlas-director-people.js');
      const guided=document.documentElement.dataset.storymapGuided==='1'?
        (await import('./atlas-guided.js')).mount:null;
      director=adapter.create(data,window.STORYMAP_EVIDENCE,reduced,displayBeat,guided,{xz,aim(zoom,returning){
        const from={...state};filmCamera(zoom);
        if(returning&&!reduced){state=from;cameraTween={from,age:0,durationMs:460,easing:'smoothstep'};}
        invalidate();
      }});
      data=director.story;
      guide=window.AtlasDirectorPeople.mount({
        pause:()=>{if(!pointers.size)director.pauseExplore();},
        refocus:()=>{fitBeat(scenes[index]);drawMarkers();}
      });
    } catch(error) {
      console.warn('Director preview unavailable:',error.message);
      $('sceneTitle').textContent='分镜预演未就绪';
      $('sceneSummary').textContent=campaignRelease?'正篇暂未载入，请刷新页面重试。':'请移除网址中的 director 参数，返回原版沙盘。';
      $('mapState').textContent='未载入分镜';
      return;
    }
  }
  const scenes=data.scenes, people=Array.isArray(data.people)?data.people:[];
  const protagonist=data.protagonist&&typeof data.protagonist.id==='string'?data.protagonist:null;
  const cast=protagonist?[protagonist,...people]:people;
  const beats=runtime.createBeatIndex(scenes,cast);
  const regions=isProgram&&data.regions!==undefined?data.regions:THEATER_LABELS;
  const byId=new Map(cast.map(p=>[p.id,p]));
  const rawLens=data.lenses?.hongtaiji;
  const hongtaijiLens=rawLens && people.some(p=>p.id===rawLens.focusId) && Array.isArray(rawLens.memberIds)
    ? {name:rawLens.name||'皇太极视角', focusId:rawLens.focusId, members:new Set([rawLens.focusId,...rawLens.memberIds])}
    : null;
  let lensActive=false, allPeopleQuery='';
  const viewport=$('mapViewport');
  const notice=$('mapNotice');
  let index=0, selected=null, following=null, mapMode='loading', exploring=false, theater=false;
  let T=null, renderer=null, camera=null, world=null, mesh=null, mapOverlays=null, dem=null;
  let markerEntries=[], orderedMarkers=[], routeObjects=[], hasRendered=false;
  let scale='scene', routesDirty=true, routeEnd=0, comparing=false;
  const compareControl=$('compareMoment');
  let trajectoryAge=0, cameraTween=null;
  const {ease,routeFrame,createMoment,stepMoment,toggleMoment}=window.StoryMapStage;
  let momentState=createMoment(0,reduced);
  const momentChanged=()=>momentState.remaining===0;
  let dirty=true;
  const frames=window.StoryMapStage.createFrameScheduler(requestAnimationFrame.bind(window),renderFrame);
  function invalidate(){dirty=true;frames.request();}
  const roleplay=director?null:window.StoryMapRoleplay?.mount(invalidate);
  let state={x:0,z:0,d:115,bearing:-0.10,tilt:.83};
  let target={...state};
  const temp={w:0,h:0,scale:1,tx:0,ty:0,fx:1,fz:1};
  const pointers=new Map();
  let dragMode='', lastPinch=0;

  document.title='会讲故事的地图 · '+(data.title||'崇祯十七年');
  $('docTitle').textContent=data.title||'崇祯十七年';
  $('previewBadge').hidden=!isPreview;
  if(isProgram)$('previewBadge').textContent='脚本预演 · 未核史实';
  if (requestedPreview&&!isPreview) {
    $('mapNotice').hidden=false;
    $('mapNotice').textContent='找不到本标签页的讲稿预演，已返回策展故事。';
    setTimeout(()=>{$('mapNotice').hidden=true;},3400);
  }

  function elevation(x,z) {
    if (!dem) return 0;
    const xx=clamp((x/WIDTH+.5)*(dem.width-1),0,dem.width-1);
    const zz=clamp((z/DEPTH+.5)*(dem.height-1),0,dem.height-1);
    const ix=Math.floor(xx), iz=Math.floor(zz), nx=Math.min(ix+1,dem.width-1), nz=Math.min(iz+1,dem.height-1);
    const p=(a,b)=>{const i=(b*dem.width+a)*4;return dem.data[i]*256+dem.data[i+1];};
    return mix(mix(p(ix,iz),p(nx,iz),xx-ix),mix(p(ix,nz),p(nx,nz),xx-ix),zz-iz)*.0017;
  }

  function loadImage(src) {
    return new Promise((resolve,reject)=>{
      const img=new Image();
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error('无法载入 '+src));
      img.src=src;
    });
  }

  async function setupMap() {
    try {
      if (!window.THREE) throw new Error('地图渲染组件未载入');
      T=window.THREE;
      renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'high-performance'});
      const heights=loadImage('assets/elevation.webp').catch(()=>loadImage('assets/elevation.png'));
      const [heightmap, tile]=await Promise.all([heights,loadImage('assets/relief.jpg')]);
      const canvas=document.createElement('canvas');canvas.width=heightmap.width;canvas.height=heightmap.height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(heightmap,0,0);
      dem=ctx.getImageData(0,0,canvas.width,canvas.height);
      renderer.setClearColor(0x0e1915,0);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.75));
      if ('outputColorSpace' in renderer && T.SRGBColorSpace) renderer.outputColorSpace=T.SRGBColorSpace;
      world=new T.Scene();
      world.background=new T.Color(0x0b1513);
      world.fog=new T.FogExp2(0x10201b,.0017);
      camera=new T.PerspectiveCamera(projection.fov,1,.45,2500);
      const geom=new T.PlaneGeometry(WIDTH,DEPTH,342,276);
      geom.rotateX(-Math.PI/2);
      const pos=geom.attributes.position;
      for (let i=0;i<pos.count;i++) pos.setY(i,elevation(pos.getX(i),pos.getZ(i)));
      geom.computeVertexNormals();
      const tex=new T.Texture(tile);
      if ('colorSpace' in tex && T.SRGBColorSpace) tex.colorSpace=T.SRGBColorSpace;
      else if ('encoding' in tex && T.sRGBEncoding) tex.encoding=T.sRGBEncoding;
      tex.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);
      tex.needsUpdate=true;
      mesh=new T.Mesh(geom,new T.MeshStandardMaterial({map:tex,roughness:.92,metalness:.08}));
      world.add(mesh);
      world.add(new T.HemisphereLight(0xffeacc,0x547069,2.4));
      const sun=new T.DirectionalLight(0xffe7be,1.55);sun.position.set(-95,130,-80);world.add(sun);
      const fill=new T.DirectionalLight(0xafcbd2,.38);fill.position.set(85,30,90);world.add(fill);
      mapOverlays=new T.Group();world.add(mapOverlays);
      renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();useFlat('WebGL 已断开');});
      $('terrainCanvas').replaceChildren(renderer.domElement);
      mapMode='three';
      temp.w=0;temp.h=0;
      viewport.dataset.mapMode='three';
      $('mapState').textContent='真实地形 · 3D';
      rebuildSceneOverlays();
      invalidate();
    } catch (error) {
      console.warn('3D terrain unavailable:',error.message);
      renderer?.dispose();
      await useFlat('3D 不可用');
    }
  }

  async function useFlat(reason) {
    director?.interrupt('renderer',true);
    try {
      const im=$('flatSurface').querySelector('img');
      if (!im.complete||!im.naturalWidth) await loadImage(im.getAttribute('src'));
      mapMode='flat';
      viewport.dataset.mapMode='flat';
      $('terrainCanvas').hidden=true;
      $('flatSurface').hidden=false;
      temp.w=0;temp.h=0;
      $('mapState').textContent='真实地形 · 2D 回退';
      $('mapState').title=reason+'，正在显示同一份真实高程的二维地形图。';
      rebuildSceneOverlays();
      invalidate();
    } catch (_) {
      mapMode='unavailable';
      if(!director)paintMomentControl();
      viewport.dataset.mapMode='unavailable';
      $('mapState').textContent='未能载入地图资源';
      notice.textContent='地形资源未加载。仍可翻幕并阅读本幕史实。';
      notice.hidden=false;
      invalidate();
    } finally {
      director?.interrupt('renderer',false);
    }
  }

  const exactBeat=(person,i=index)=>beats.exact(person,i);
  const latestBeat=(person,i=index)=>beats.latest(person,i);

  const hasPosition = b => b && b.locationKind !== "context" && isLL(b.lon,b.lat) && !/无确|未知|不详|待考|未确认/.test(b.certainty||'');
  const isApprox = b => /示意|约|推测|范围|争议|并非|大致/.test(b?.certainty||'');
  const deadBefore = p => {const b=latestBeat(p);return !!(b?.closed && b.sceneId!==scenes[index].id);};
  function sceneCenter() {
    const s=scenes[index];
    const center=Array.isArray(s.center)?s.center:[116.4,39.9];
    return isLL(...center)?center:[116.4,39.9];
  }
  function sceneFrame(overview) {
    const s=scenes[index];
    const center=sceneCenter();
    const [authoredX,authoredZ]=xz(center[0],center[1]);
    const points=[[authoredX,authoredZ]];
    for(const place of s.places||[])if(isLL(place.lon,place.lat))points.push(xz(place.lon,place.lat));
    for(const r of s.routes||[])for(const p of routePoints(r))points.push(xz(...p));
    if(film)for(const [lon,lat] of s.filmFraming||[])if(isLL(lon,lat))points.push(xz(lon,lat));
    if(director)for(const city of s.realms||[])points.push(xz(city.lon,city.lat));
    if(overview&&!director) {
      for(const realm of s.realms||[])if (isLL(realm.lon,realm.lat))points.push(xz(realm.lon,realm.lat));
      for(const p of cast) {
        const b=exactBeat(p);
        if(hasPosition(b))points.push(xz(b.lon,b.lat));
      }
    }
    const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
    const midX=(Math.min(...xs)+Math.max(...xs))/2,midZ=(Math.min(...zs)+Math.max(...zs))/2;
    const blend=overview?1:s.cameraMode==='focus'?0:.48;
    const spot=!overview&&guide?.current()?.position;
    const [x,z]=spot?xz(spot.lon,spot.lat):[mix(authoredX,midX,blend),mix(authoredZ,midZ,blend)];
    const aspect=Math.max(director ? .3 : .95,viewport.clientWidth/Math.max(viewport.clientHeight,1));
    const margin=director ? .51 : overview ? .7 : .81;
    const halfFov=projection.halfFov;
    const dx=Math.max(...xs.map(v=>Math.abs(v-x)));
    const dz=Math.max(...zs.map(v=>Math.abs(v-z)));
    const fit=Math.max(dx/(halfFov*aspect*margin), dz*.78/(halfFov*margin))+10;
    let desired=90;
    if(Number.isFinite(s.zoom)){
      if(s.zoom>8)desired=clamp(s.zoom,35,180);
      else if(s.zoom>0)desired=clamp(188-(s.zoom-1)*22,62,188);
    }
    return {x,z,d:clamp(!overview&&s.cameraMode==='focus'?desired:Math.max(fit,overview?desired*1.18:desired),50,255)};
  }
  function theaterDistance(){
    return projection.atlasDistance(viewport.clientWidth,viewport.clientHeight,mapMode);
  }
  function setComparison(value){
    comparing=value;
    if(compareControl)compareControl.setAttribute('aria-pressed',String(value));
  }
  function setCamera({snap=false,keepOrbit=false,overview=false,wide=false,motion,compare=false}={}) {
    setComparison(compare);
    const person=byId.get(following);
    const beat=exactBeat(person);
    const frame=sceneFrame(overview);
    if(!overview&&!wide&&hasPosition(beat)){
      [frame.x,frame.z]=xz(beat.lon,beat.lat);
      frame.d=Math.min(frame.d,49);
    }
    target=wide ? {x:0,z:0,d:theaterDistance(),bearing:0,tilt:1.55}
                : {...frame,bearing:keepOrbit?target.bearing:-.12,tilt:keepOrbit?target.tilt:.83};
    theater=wide;
    viewport.dataset.cameraScope=wide?'theater':overview?'scene-overview':'scene';
    $('theaterView').setAttribute('aria-pressed',String(wide));
    $('overview').setAttribute('aria-pressed',String(overview&&!compare));
    cameraTween=null;
    if(snap||reduced||motion?.durationMs===0)state={...target};
    else if(motion&&Object.keys(target).some(k=>state[k]!==target[k]))cameraTween={...motion,from:{...state},age:0};
    exploring=overview||wide;
    updateFollowHUD();
    invalidate();
  }

  let filmZoom=1;
  function filmCamera(zoom){
    filmZoom=zoom;
    const frame=sceneFrame(true);
    // The legacy distance cap clips eastern anchors on portrait screens.
    const span=Math.max(0,...[...scenes[index].places,...scenes[index].realms].map(p=>Math.abs(xz(p.lon,p.lat)[0]-frame.x)),...(scenes[index].filmFraming||[]).map(p=>Math.abs(xz(...p)[0]-frame.x)));
    const portraitFit=span*temp.h/(Math.max(55,temp.w/2-62)*.70);
    target={...frame,d:Math.max((scenes[index].filmDistance??frame.d)/zoom,portraitFit),bearing:-.12,tilt:.89};
    state={...target};cameraTween=null;dirty=true;exploring=false;
  }
  function filmProject([x,z]){
    if(mapMode==='three'){
      const v=new T.Vector3(x,elevation(x,z)+1,z).project(camera);
      return [(v.x*.5+.5)*temp.w,(-v.y*.5+.5)*temp.h];
    }
    if(mapMode==='flat')return [temp.tx+(x/WIDTH+.5)*RASTER*temp.fx,temp.ty+(z/DEPTH+.5)*RASTER*temp.fz];
    return null;
  }
  function routePoints(route) {
    return (Array.isArray(route?.points)?route.points:[]).filter(p=>Array.isArray(p)&&isLL(p[0],p[1]));
  }
  function sideWord(side){return SIDES[side]||side||'其他';}
  function sourceLinks(container, sources) {
    container.replaceChildren();
    for (const source of Array.isArray(sources)?sources:[]) {
      const url=source?.url;
      if (typeof url!=='string'||!/^https?:\/\//i.test(url)) continue;
      const a=el('a','',source.title||'参考资料');a.href=url;a.target='_blank';a.rel='noopener noreferrer';
      const li=el('li');li.appendChild(a);
      if(source.locator||source.supports)li.append(el('small','source-locator',[source.locator,source.supports].filter(Boolean).join(' · ')));
      container.appendChild(li);
    }
    container.hidden=!container.childElementCount;
  }
  function renderEvidenceCards(cards) {
    const panel=$('evidencePanel'), container=$('evidenceCards');
    container.replaceChildren();
    panel.open=false;
    panel.hidden=!Array.isArray(cards)||!cards.length;
    if(panel.hidden) return;
    for(const card of cards){
      const item=el('details','evidence-card');
      item.dataset.claim=card.claimId;
      const summary=el('summary','',card.title);
      const refs=el('ul','sources');
      sourceLinks(refs,card.sources);
      item.append(summary,el('p','detail-meta',[card.phase,card.evidenceTime].filter(Boolean).join(' · ')),
        el('p','',card.text),el('p','detail-meta','图示范围：'+card.limit),refs);
      container.append(item);
    }
  }
  function openEvidence(claimId) {
    const panel=$('evidencePanel');
    const card=Array.from($('evidenceCards').children).find(x=>x.dataset.claim===claimId);
    if(!card) return;
    panel.open=true;
    card.open=true;
    card.querySelector('summary').focus();
  }
  function paintMomentControl(){
    const control=$('replayMoment');
    control.hidden=!scenes[index].moment||reduced||mapMode==='unavailable';
    if(compareControl){
      const s=scenes[index];
      compareControl.hidden=!following||!s.moment||mapMode==='unavailable'||
        s.realms?.filter(r=>r.kind==='city').length!==3;
      compareControl.title=reduced?'查看三座城市，保留人物跟随':
        momentState.paused?'返回变化前的三城对照，保持暂停':'从头对照三座城市，保留人物跟随';
    }
    control.textContent=momentChanged()?'重播变化':momentState.paused?'继续变化':'暂停变化';
  }
  function paintMoment(pulse=false){
    const moment=scenes[index].moment;
    const card=$('momentCaption');
    card.hidden=!moment;
    paintMomentControl();
    const before=Boolean(moment&&!momentChanged());
    document.body.classList.toggle('moment-before',before);
    $('narrationPanel').hidden=before;
    if(before)$('narrationPanel').open=false;
    if(!moment){delete viewport.dataset.momentPhase;return;}
    $('sceneSummary').textContent=before?moment.before.summary:scenes[index].summary;
    const step=momentChanged()?moment.after:moment.before;
    card.textContent=step.caption;
    card.style.setProperty('--moment-side',color(step.side));
    viewport.dataset.momentPhase=momentChanged()?'after':'before';
    const evidence=Array.from($('evidenceCards').children).find(c=>c.dataset.claim===moment.claimId);
    if(evidence){
      evidence.hidden=!momentChanged();
      if(!momentChanged())evidence.open=false;
    }
    const entry=markerEntries.find(m=>m.node.dataset.evidenceMarker===moment.claimId);
    if(entry){paintMomentPin(entry.node,step,pulse);entry.width=0;}
  }
  function paintMomentPin(node,step,pulse){
    node.textContent=step.label;
    node.style.setProperty('--side',color(step.side));
    node.classList.add('moment-pin');
    node.classList.toggle('moment-pulse',pulse);
    node.title=momentChanged()?'查看这个城市状态的史料':'京师易手前的状态';
    node.setAttribute('aria-disabled',String(!momentChanged()));
  }
  function resetMoment(){
    momentState=createMoment(scenes[index].moment?.changeAtMs,reduced||mapMode==='unavailable');
    paintMoment();
    invalidate();
  }
  // A director publication is a complete replacement. A play/pause event
  // never re-enters this block and never resets the observer's camera.
  function displayBeat(i,frame,cards,projection) {
    index=i;
    guide?.replace(projection,cards,window.STORYMAP_EVIDENCE[frame.id]);
    renderEvidenceCards(cards);
    renderTimeline();
    fitBeat(frame);
    rebuildSceneOverlays();
    drawMarkers();
  }
  function fitBeat(frame) {
    const focus=guide?.current();
    setCamera({snap:true,overview:!focus&&frame.cameraMode==='overview',wide:!focus&&frame.cameraMode==='theater'});
  }
  function setScene(i) {
    if (!Number.isInteger(i)||i<0||i>=scenes.length) return;
    if(director)return director.select(i);
    index=i;
    const s=scenes[index];
    viewport.dataset.sceneId=s.id;
    roleplay?.sync(!isPreview && !requestedPreview && data===window.CHONGZHEN_STORY,s.id,s.roleplay);
    $('sceneTitle').textContent=s.title||'未命名幕次';
    $('sceneIndex').textContent='第 '+String(index+1).padStart(2,'0')+' 幕 / '+String(scenes.length).padStart(2,'0');
    $('sceneDate').textContent=s.date||s.year||'';
    $('sceneSummary').textContent=s.summary||'';
    $('mapDate').textContent=(s.date||s.year||'')+' · '+(s.title||'');
    $('narration').textContent=s.narration||s.summary||'';
    sourceLinks($('sceneSources'),s.sources);
    renderEvidenceCards(s.evidenceCards);
    $('narrationPanel').open=false;
    $('openingTip').hidden=isPreview||index!==0;
    $('prevScene').disabled=index===0;
    $('nextScene').disabled=index===scenes.length-1;
    if(!following) selected=byId.has(s.focalPerson)?s.focalPerson:(protagonist?.id||null);
    renderTimeline();
    renderPeople();
    setCamera({snap:!hasRendered,wide:!following&&(isProgram?s.cameraMode==='theater':!isPreview&&(index===0||index===scenes.length-1)),
      overview:!following&&isProgram&&s.cameraMode==='overview',motion:following?undefined:s.cameraMotion});
    trajectoryAge=reduced?Infinity:0;
    resetMoment();
    rebuildSceneOverlays();
    drawMarkers();
  }
  function renderTimeline() {
    const timeline=$('timeline');
    timeline.replaceChildren();
    for (const [i,s] of scenes.entries()) {
      const num=String(i+1).padStart(2,'0');
      const label=i>index?num:num+' · '+(s.year||s.date||'');
      const item=button(i>index?'future':'',label,()=>setScene(i));
      item.dataset.index=String(i);
      item.setAttribute('aria-label', i>index?'跳至第 '+(i+1)+' 幕':'第 '+(i+1)+' 幕：'+(s.title||''));
      if(i===index) item.setAttribute('aria-current','step');
      timeline.appendChild(item);
    }
    const current=timeline.querySelector('[aria-current]');
    if (current) timeline.scrollLeft=clamp(current.offsetLeft-timeline.offsetLeft-timeline.clientWidth*.40,0,timeline.scrollWidth);
  }

  function renderLens(visibleCount) {
    $('peopleLenses').hidden=!hongtaijiLens;
    $('peopleLenses').dataset.activeLens=lensActive?'hongtaiji':'all';
    $('allPeople').setAttribute('aria-pressed',String(!lensActive));
    $('hongtaijiLens').setAttribute('aria-pressed',String(lensActive));
    if(hongtaijiLens) $('hongtaijiLens').textContent=hongtaijiLens.name;
    $('lensStatus').hidden=!lensActive;
    $('lensStatus').textContent=lensActive?('聚焦 '+visibleCount+' 位相关人物；地图保留同幕全局。'):'';
    $('peopleSearch').placeholder=lensActive?'搜索本视角人物':'搜索人物';
  }

  function renderPeople() {
    const q=$('peopleSearch').value.trim().toLowerCase();
    const visible=lensActive?people.filter(p=>hongtaijiLens.members.has(p.id)):people;
    renderLens(visible.length);
    const list=$('peopleList');
    const scroll=list.scrollTop;
    const focused=document.activeElement?.getAttribute('data-person-id');
    list.replaceChildren();
    const located=visible.filter(p=>hasPosition(exactBeat(p))).length;
    $('peopleCount').textContent=located+' 人有本幕位置';
    $('castFooter').textContent=(people.length?people.length+' 条人物支线。':'')+'位置按本幕史料呈现。区域示意不是精确坐标；无记录时不补写。';
    const lead=$('mainCharacter');
    lead.replaceChildren();
    lead.hidden=!protagonist;
    if(protagonist){
      const current=exactBeat(protagonist);
      const leadBtn=button('',undefined,()=>select(protagonist.id,true));
      leadBtn.dataset.personId=protagonist.id;
      leadBtn.setAttribute('aria-pressed',String(protagonist.id===selected));
      leadBtn.append(el('span','lead-badge','主线'),el('strong','',protagonist.name),el('small','',hasPosition(current)?(current.place||'本幕有记录'):'本幕无位置'));
      lead.appendChild(leadBtn);
      if(focused===protagonist.id)leadBtn.focus({preventScroll:true});
    }
    const all=visible.filter(p=>!q||[p.name,p.role].some(word=>String(word||'').toLowerCase().includes(q)));
    all.sort((a,b)=>(lensActive?Number(b.id===hongtaijiLens.focusId)-Number(a.id===hongtaijiLens.focusId):0)
      || Number(hasPosition(exactBeat(b)))-Number(hasPosition(exactBeat(a))));
    for(const person of all){
      const current=exactBeat(person);
      const known=hasPosition(current);
      const item=button(known?'located':'unlocated',undefined,()=>select(person.id,true));
      item.dataset.personId=person.id;
      item.setAttribute('aria-pressed',String(person.id===selected));
      item.style.setProperty('--side',color(current?.side||person.side));
      const label=known?(current.place||'本幕有记录'):(deadBefore(person)?'故事已收束':'本幕无位置');
      item.append(el('i'),el('strong','',person.name),el('small','',label));
      list.appendChild(item);
      if (focused===person.id) item.focus({preventScroll:true});
    }
    list.scrollTop=scroll;
    if(!all.length) list.append(el('p','empty-state','没有匹配的人物。'));
  }
  function updateFollowHUD(){
    const p=byId.get(following);
    const b=exactBeat(p);
    const hud=$('followHud');
    hud.hidden=!p;
    if(p){ hud.textContent=exploring?'自由观察 · 仍跟随 '+p.name:'跟随 '+p.name+(hasPosition(b)?' · '+(b.place||'本幕位置'):' · 本幕无可靠位置'); }
  }
  function renderDetails() {
    const person=byId.get(selected);
    const detail=$('personDetail');detail.replaceChildren();
    const fb=exactBeat(byId.get(following));
    $('followChip').hidden=!following;
    $('breakFollow').hidden=!following;
    $('followText').textContent=following?'跟随 '+byId.get(following).name+(hasPosition(fb)?'':' · 此幕无定位'):'';
    updateFollowHUD();
    paintMomentControl();
    // Re-prioritize only on scene/selection changes. Panning and zooming keep DOM identity.
    const priority=m=>m.node.dataset.evidenceMarker?-1:m.type==='place'||m.type==='region'?0:
      m.personId===following?1:m.personId===selected?2:m.type==='realm'?3:4;
    orderedMarkers=[...markerEntries].sort((a,b)=>priority(a)-priority(b));
    if(!person){
      detail.append(el('p','empty-state','点地图上的人物，或者从下方选择一个名字。你可以停在这一幕多看一会儿，时间不会自行前进。'));
      return;
    }
    const current=exactBeat(person);
    const latest=latestBeat(person);
    detail.append(el('h3','',person.name));
    if (current) {
      const meta=[current.place,current.certainty].filter(Boolean).join(' · ');
      if (meta) detail.append(el('p','detail-meta',meta));
      if(current.evidenceTime)detail.append(el('p','detail-meta',current.evidenceTime));
      detail.append(el('p','',current.text||'本幕暂无详情。'));
    } else if(latest) {
      const earlier=scenes[beats.sceneIndex(latest.sceneId)];
      detail.append(el('p','detail-meta',(latest.closed?'故事于此收束':'此前最后记录')+' · '+(earlier?.date||earlier?.year||'')+(latest.place?' · '+latest.place:'')));
      detail.append(el('p','',latest.text||'本幕没有可靠定位。'));
      if(!latest.closed) detail.append(el('p','detail-meta','这不是本幕实时位置。'));
    } else {
      detail.append(el('p','detail-meta','截至本幕，暂无可呈现记录。'));
    }
    if(person.id!==following) detail.append(button('', '跟随人物',()=>select(person.id,true)));
    const evidence=current?.sources?.length?current.sources:(latest&&person.sources);
    if(evidence?.length){
      const folded=el('details','person-sources');
      const ul=el('ul','sources');
      sourceLinks(ul,evidence);
      if(!ul.hidden){folded.append(el('summary','','人物资料'),ul);detail.appendChild(folded);}
    }
    if(index===scenes.length-1&&person.postscript){
      const post=typeof person.postscript==='string'?{text:person.postscript}:person.postscript;
      const folded=el('details','postscript');
      folded.append(el('summary','','史后记 · 本幕之后'),el('p','',post.text||''));
      if(post.sources?.length){const list=el('ul','sources');sourceLinks(list,post.sources);folded.append(list);}
      detail.append(folded);
    }
    for (const m of markerEntries) if(m.type==='person') {
      m.node.classList.toggle('selected',m.personId===selected);
      m.node.classList.toggle('following',m.personId===following);
      m.node.setAttribute('aria-pressed',String(m.personId===following));
    }
  }
  function select(personId,follow) {
    if(!byId.has(personId)) return;
    selected=personId;
    if(follow){following=personId;viewport.dataset.following=personId;setCamera();}
    renderPeople();
    renderDetails();
    $('personDetail').focus({preventScroll:true});
    invalidate();
  }
  function setPeopleLens(active) {
    if(!hongtaijiLens || active===lensActive) return;
    lensActive=active;
    const search=$('peopleSearch');
    const list=$('peopleList');
    list.scrollTop=0;
    if(active) {
      allPeopleQuery=search.value;
      search.value='';
      select(hongtaijiLens.focusId,true);
      return;
    }
    search.value=allPeopleQuery;
    if(following===hongtaijiLens.focusId) stopFollow();
    renderPeople();
  }
  function stopFollow() {
    following=null;
    delete viewport.dataset.following;
    setCamera();
    renderDetails();
    invalidate();
  }

  function addMarker(node,type,lon,lat,personId) {
    if(!isLL(lon,lat)) return;
    const [x,z]=xz(lon,lat);
    node.hidden=true;
    $('markers').append(node);
    const regional=['place','hub'].includes(type)&&((film&&params.get('film')==='s07')||
      (document.body.classList.contains('guiding')&&['s01','s02','s03','s06','s07','s08','s09','s10','s11','s14','s18','s19'].includes(scenes[index].id)));
    const approximate=node.dataset.regionalAnchor==='true';
    const anchor=regional?svg('circle',{class:'film-region-anchor'+(approximate?' film-region-approx':''),r:approximate?'10':'4.5'}):null;
    const guide=type==='person'||regional?svg('line',{class:'marker-guide',stroke:node.style.getPropertyValue('--side')||'#c3b08c'}):null;
    if(guide)$('markerGuides').append(guide);
    if(anchor)$('markerGuides').append(anchor);
    markerEntries.push({node,type,lon,lat,x,z,personId,guide,anchor,width:0,height:0});
  }
  function drawMarkers() {
    const s=scenes[index];
    markerEntries=[];
    $('markers').replaceChildren(svg('svg',{id:'markerGuides',class:'marker-guides','aria-hidden':'true'}));
    const places=Array.isArray(s.places)?s.places:[];
    const realms=Array.isArray(s.realms)?s.realms:[];
    for(const [id,label,lon,lat] of regions){
      const mark=el('span','marker region',label);
      mark.dataset.region=id;
      addMarker(mark,'region',lon,lat);
    }
    for (const realm of realms) {
      if(realm.kind==='city'){
        if(director){
          const mark=el('span','marker place evidence-pin hub'+(realm.changed?' moment-pin':'')+(realm.focused?' guided-focus':''),realm.name);
          mark.style.setProperty('--side',color(realm.side));
          if(realm.approximate)mark.dataset.regionalAnchor='true';
          mark.style.pointerEvents='none';
          addMarker(mark,'hub',realm.lon,realm.lat);
          continue;
        }
        const change=s.moment?.claimId===realm.claimId?s.moment:null;
        const mark=button('marker place evidence-pin hub',realm.name,()=>{
          if(!change||momentChanged())openEvidence(realm.claimId);
        });
        mark.style.setProperty('--side',color(realm.side));
        mark.dataset.evidenceMarker=realm.claimId;
        mark.title='查看这个城市状态的史料';
        if(change)paintMomentPin(mark,momentChanged()?change.after:change.before,false);
        addMarker(mark,'hub',realm.lon,realm.lat);
      }else{
        const mark=el('span','marker realm',realm.name);
        mark.style.setProperty('--side',color(realm.side));
        addMarker(mark,'realm',realm.lon,realm.lat);
      }
    }
    for (const place of places) {
      if(place.claimId&&realms.some(r=>r.kind==='city'&&r.claimId===place.claimId)) continue;
      const label=place.label||place.name;
      const mark=place.claimId?button('marker place evidence-pin',label,()=>openEvidence(place.claimId)):el('span','marker place',label);
      const focus=guide?.current();
      if(focus&&focus.position.name===place.name){
        mark.dataset.directorPerson=focus.id;
        mark.textContent=focus.name+' · '+label;
      }
      if(place.claimId){
        mark.dataset.evidenceMarker=place.claimId;
        mark.title='查看这个地点的史料';
      }
      addMarker(mark,'place',place.lon,place.lat);
    }
    for(const person of cast){
      const beat=exactBeat(person);
      if(!hasPosition(beat)) continue;
      const mark=button('marker person'+(person===protagonist?' protagonist':'')+(isApprox(beat)?' approx':''),person.name+(beat.phase?' · '+beat.phase:''),()=>select(person.id,true));
      mark.title=(beat.place||'点此跟随')+(beat.certainty?' · '+beat.certainty:'');
      mark.style.setProperty('--side',person===protagonist?'#f4ca82':color(beat.side||person.side));
      mark.dataset.personMarker=person.id;
      addMarker(mark,'person',beat.lon,beat.lat,person.id);
    }
    if(director)orderedMarkers=[...markerEntries].sort((a,b)=>Number(a.type==='region')-Number(b.type==='region'));
    else renderDetails();
    invalidate();
  }
  function rebuildSceneOverlays(){
    const s=scenes[index];
    const realms=Array.isArray(s.realms)?s.realms:[];
    const routes=(Array.isArray(s.routes)?s.routes:[]).filter(r=>routePoints(r).length>=2);
    const legend=$('mapLegend');
    legend.replaceChildren();
    for (const r of routes) {
      const key=r.side||'';
      const item=el('span','',(r.label||sideWord(key))+' · 示意');
      item.title=r.certainty||'位置及通行路线不等同于精确历史复原';
      const symbol=el('i');symbol.style.background=color(key);item.prepend(symbol);
      legend.append(item);
    }
    const areas=realms.filter(r=>r.kind!=='city');
    if(areas.length)legend.append(el('span','','大致势力范围'));
    if(realms.length!==areas.length)legend.append(el('span','',realms.some(r=>r.approximate)?'虚线圈为区域示意':'仅标城市，不代表疆界'));
    if(mapMode==='three') drawThreeOverlay(areas,routes);
    if(mapMode==='flat') drawFlatOverlay(areas,routes);
    routesDirty=true;
    routeEnd=routeObjects.reduce((end,{motion})=>Math.max(end,motion.delayMs+motion.durationMs),0);
  }
  function motionFor(route,index){
    return route.motion||{effect:'draw',delayMs:index*75,durationMs:1100,easing:'ease-out'};
  }
  function routeSamples(route) {
    const points=routePoints(route).map(p=>xz(p[0],p[1]));
    const sampled=[];
    for(let i=0;i<points.length-1;i++){
      const [x,z]=points[i], [x2,z2]=points[i+1];
      const n=Math.max(6,Math.ceil(Math.hypot(x2-x,z2-z)*3));
      for(let t=0;t<n;t++){
        const k=t/n, a=mix(x,x2,k), b=mix(z,z2,k);
        sampled.push(new T.Vector3(a,elevation(a,b)+.9,b));
      }
    }
    const [x,z]=points[points.length-1];
    sampled.push(new T.Vector3(x,elevation(x,z)+.9,z));
    return sampled;
  }
  function disposeGroup(group){
    group.traverse(child=>{
      if(child.geometry)child.geometry.dispose();
      if(child.material){
        if(child.material.map && child.material.userData.transientMap)child.material.map.dispose();
        child.material.dispose();
      }
    });
    group.clear();
  }
  function drawThreeOverlay(realms,routes) {
    disposeGroup(mapOverlays);
    routeObjects=[];
    for (const realm of realms) {
      if(!isLL(realm.lon,realm.lat))continue;
      const [x,z]=xz(realm.lon,realm.lat);
      const radius=clamp(realm.radius||10,4,26);
      const geom=new T.PlaneGeometry(radius*2,radius*2,22,22);
      geom.rotateX(-Math.PI/2);
      geom.translate(x,0,z);
      const pos=geom.attributes.position;
      for(let i=0;i<pos.count;i++)pos.setY(i,elevation(pos.getX(i),pos.getZ(i))+.14);
      const mat=new T.ShaderMaterial({
        uniforms:{tint:{value:new T.Color(color(realm.side))}},
        vertexShader:'varying vec2 q; void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader:'varying vec2 q;uniform vec3 tint; void main(){float f=length((q-.5)*2.);float a=(1.-smoothstep(.17,1.,f))*.26;gl_FragColor=vec4(tint,a);}',
        transparent:true,depthWrite:false
      });
      const item=new T.Mesh(geom,mat);item.renderOrder=1;mapOverlays.add(item);
    }
    for (const [i,r] of routes.entries()) {
      const sampled=routeSamples(r);
      const motion=motionFor(r,i), curve=new T.CatmullRomCurve3(sampled);
      const side=color(r.side);
      const stroke=new T.Mesh(new T.TubeGeometry(curve,Math.min(sampled.length*2,700),.17,6,false),
        new T.MeshBasicMaterial({color:side,transparent:true,opacity:motion.effect==='travel'?.42:.86,depthWrite:false}));
      const glow=new T.Mesh(new T.TubeGeometry(curve,Math.min(sampled.length*2,700),.32,6,false),new T.MeshBasicMaterial({color:side,transparent:true,opacity:.26,depthWrite:false}));
      const head=new T.Mesh(new T.SphereGeometry(.70,10,10),new T.MeshBasicMaterial({color:side,transparent:true,opacity:.94}));
      const ring=new T.Mesh(new T.RingGeometry(.75,1.12,30),new T.MeshBasicMaterial({color:side,transparent:true,opacity:.43,side:T.DoubleSide,depthWrite:false}));
      ring.rotation.x=-Math.PI/2;
      head.position.copy(sampled[0]);
      const initial=stroke.geometry.index.count;
      for (const item of [glow,stroke,ring,head]) {item.renderOrder=3;mapOverlays.add(item);}
      routeObjects.push({stroke,glow,head,ring,curve,motion,drawTotal:initial});
    }
  }
  function drawFlatOverlay(realms,routes) {
    routeObjects=[];
    const parent=$('flatPaths');parent.replaceChildren();
    const defs=svg('defs');parent.appendChild(defs);
    for(const [i,realm] of realms.entries()){
      if(!isLL(realm.lon,realm.lat))continue;
      const [u,v]=coords(realm.lon,realm.lat);
      const gradient=svg('radialGradient',{id:'glow'+i});
      gradient.append(svg('stop',{offset:'0%','stop-color':color(realm.side),'stop-opacity':'.4'}),svg('stop',{offset:'100%','stop-color':color(realm.side),'stop-opacity':'0'}));
      defs.append(gradient);
      parent.append(svg('circle',{cx:u*RASTER,cy:v*RASTER,r:(realm.radius||10)*3,fill:'url(#glow'+i+')'}));
    }
    for(const [i,r] of routes.entries()){
      const path=routePoints(r).map((p,i)=>{const [u,v]=coords(...p);return(i?'L':'M')+(u*RASTER).toFixed(1)+' '+(v*RASTER).toFixed(1);}).join(' ');
      const item=svg('path',{d:path,fill:'none',stroke:color(r.side),'stroke-width':'2.2','stroke-linecap':'round','stroke-linejoin':'round'});
      parent.append(item);
      const length=item.getTotalLength();item.style.strokeDasharray=String(length);
      const motion=motionFor(r,i);
      if(motion.effect==='travel')item.setAttribute('stroke-opacity','.48');
      const head=svg('circle',{r:'3.5',fill:color(r.side),stroke:'#faf2d4','stroke-width':'1.2',visibility:'hidden','pointer-events':'none'});
      parent.append(head);
      routeObjects.push({item,length,head,motion});
    }
  }

  function resizeMap() {
    const w=viewport.clientWidth,h=viewport.clientHeight;
    if(!w||!h)return;
    if(temp.w!==w||temp.h!==h){
      temp.w=w;temp.h=h;
      for(const m of markerEntries)m.width=0;
      if(theater) target.d=theaterDistance();
      if(renderer&&camera&&mapMode==='three'){
        renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
      }
      dirty=true;
    }
  }
  // People may fan out on leader lines. A crowd must never cover a higher-priority
  // evidence pin. If no nearby slot is free, the person still has a sidebar entry.
  const personOffsets=[0,72,-72,110,-110].flatMap(dx=>
    [-28,28,-57,57,-86,86,0].map(dy=>[dx,dy])).filter(([dx,dy])=>dx||dy)
    .sort(([x,y],[u,v])=>x*x+y*y-u*u-v*v);
  const placeOffsets=[[0,0],[0,-25],[0,25],[34,-16],[-34,-16],[0,-39],[0,39],[0,-54],[0,54]];
  const regionOffsets=[[0,0],[0,-16],[0,16],[0,-13],[0,13],[-16,0],[16,0],[-16,-16],[16,-16],[-16,16],[16,16],
    [0,-25],[0,25],[25,0],[-25,0],[0,-32],[0,32],[-24,32],[24,32],[-24,-32],[24,-32]];
  function positionMarkers() {
    const active=temp.w&&temp.h&&['three','flat'].includes(mapMode);
    const hide=m=>{m.node.hidden=true;if(m.guide)m.guide.style.display='none';if(m.anchor)m.anchor.style.display='none';};
    if(!active){for(const m of markerEntries)hide(m);return;}
    const boxes=[];
    if(director){
      const rect=viewport.getBoundingClientRect();
      if(document.body.classList.contains('guiding')){
        const reserve=scenes[index].id==='s07'?118:105;
        boxes.push({l:0,r:temp.w,t:temp.h-reserve,b:temp.h});
      }
      for(const node of document.querySelectorAll('.map-legend,.map-tools,.north,.map-footer')){
        const b=node.getBoundingClientRect();
        boxes.push({l:b.left-rect.left,r:b.right-rect.left,t:b.top-rect.top,b:b.bottom-rect.top});
      }
    }
    const perspective=mapMode==='three';
    const vec=perspective?new T.Vector3():null;
    scale=runtime.mapScale(state.d,projection.atlasDistance(temp.w,temp.h,mapMode),scale);
    if(viewport.dataset.mapScale!==scale){
      viewport.dataset.mapScale=scale;
      $('theaterCaption').hidden=scale!=='atlas';
    }
    const visible=[];
    for(const m of orderedMarkers){
      if(!(director&&m.type==='place')&&!runtime.layerVisible(m.type,scale,m.personId===following,comparing)){hide(m);continue;}
      let px,py,onscreen=true;
      if(perspective){
        m.y??=elevation(m.x,m.z)+(m.type==='realm'?3.8:1.0);
        vec.set(m.x,m.y,m.z).project(camera);
        px=(vec.x*.5+.5)*temp.w;py=(-vec.y*.5+.5)*temp.h;
        onscreen=vec.z<1&&vec.z>-1;
      }else{
        const [u,v]=coords(m.lon,m.lat);
        px=temp.tx+u*RASTER*temp.fx;
        py=temp.ty+v*RASTER*temp.fz;
      }
      if(!onscreen||px<3||px>temp.w-3||py<7||py>temp.h-7){hide(m);continue;}
      if(m.node.hidden)m.node.hidden=false;
      visible.push({m,px,py});
    }
    // Batch the first measurement of newly shown labels before writing positions.
    for(const {m} of visible)if(!m.width){m.width=m.node.offsetWidth;m.height=m.node.offsetHeight;}
    for(const {m,px,py} of visible){
      const hw=Math.max(12,m.width/2),hh=Math.max(m.type==='region'?5:7,m.height/2);
      const offsets=m.type==='region'?regionOffsets:m.type==='person'?personOffsets:m.anchor?[[0,-26],[0,26],[0,-46],[0,46],[0,-62],[0,-82],...placeOffsets]:placeOffsets;
      const gap=m.type==='region'?0.5:2;
      const contested=box=>boxes.some(b=>box.l<b.r+3&&box.r>b.l-3&&box.t<b.b+gap&&box.b>b.t-gap);
      const padded=(x,y)=>({l:x-hw,r:x+hw,t:y-hh,b:y+hh});
      const toolWidth=51, toolHeight=following?248:214;
      const constrain=(x,y)=>clamp(x,hw+3,temp.w-hw-(y-hh<toolHeight?toolWidth:3));
      let placement=null;
      for(const [dx,dy] of offsets){
        const y=clamp(py+dy,hh+5,temp.h-hh-5),x=constrain(px+dx,y);
        const box=padded(x,y);
        if(box.t<50&&box.l<Math.min(230,temp.w*.62))continue;
        if(!contested(box)){placement={box,x,y};break;}
      }
      if(!placement){hide(m);continue;}
      boxes.push(placement.box);
      m.node.style.left=placement.x.toFixed(1)+'px';
      m.node.style.top=placement.y.toFixed(1)+'px';
      if(m.anchor){
        m.anchor.style.display='';
        m.anchor.setAttribute('cx',px.toFixed(1));
        m.anchor.setAttribute('cy',py.toFixed(1));
      }
      if(m.guide){
        const distance=Math.hypot(placement.x-px,placement.y-py);
        m.guide.style.display=distance>11?'':'none';
        m.guide.setAttribute('x1',px.toFixed(1));
        m.guide.setAttribute('y1',py.toFixed(1));
        m.guide.setAttribute('x2',placement.x.toFixed(1));
        m.guide.setAttribute('y2',placement.y.toFixed(1));
      }
    }
  }
  function renderFrame(dt) {
    if(roleplay?.isOpen())return false;
    const resized=film&&(temp.w!==viewport.clientWidth||temp.h!==viewport.clientHeight);
    resizeMap();
    if(resized&&!exploring)filmCamera(filmZoom);
    hasRendered=true;
    let transitioning=false;
    if(cameraTween){
      cameraTween.age+=dt;
      const f=Math.min(1,cameraTween.age/cameraTween.durationMs);
      const progress=ease(f,cameraTween.easing);
      for(const k of ['x','z','bearing','tilt','d'])state[k]=mix(cameraTween.from[k],target[k],progress);
      if(f===1)cameraTween=null;
      transitioning=true;
    }else for(const k of ['x','z','bearing','tilt','d']){
      const diff=target[k]-state[k];
      if(Math.abs(diff)>.001){
        state[k]+=diff*(reduced||pointers.size?1:(1-Math.exp(-dt/113)));transitioning=true;
      }else if(state[k]!==target[k]){
        state[k]=target[k];transitioning=true;
      }
    }
    const routeAnimation=!director&&!reduced&&trajectoryAge<routeEnd;
    const updateRoutes=routesDirty||routeAnimation;
    if(routeAnimation)trajectoryAge+=dt;
    const wasBefore=!momentChanged();
    if(!director)momentState=stepMoment(momentState,dt,mapMode);
    if(wasBefore&&momentChanged()){paintMoment(mapMode!=='unavailable');dirty=true;}
    const momentRunning=!momentChanged()&&!momentState.paused&&['three','flat'].includes(mapMode);
    if(!dirty&&!transitioning&&!routeAnimation)return momentRunning;
    const needsPlacement=dirty||transitioning;
    dirty=false;
    routesDirty=false;
    if(mapMode==='three'&&temp.w&&temp.h){
      if(needsPlacement){
        const look=elevation(state.x,state.z)*.36;
        world.fog.density=Math.min(.0017,.35/state.d);
        const orbit=state.d*Math.cos(state.tilt);
        camera.position.set(state.x+Math.sin(state.bearing)*orbit,look+state.d*Math.sin(state.tilt)+2,state.z+Math.cos(state.bearing)*orbit);
        camera.lookAt(state.x,look,state.z);
        camera.updateMatrixWorld();
      }
      if(updateRoutes)for(const r of routeObjects){
        const f=routeFrame(r.motion,trajectoryAge,reduced);
        const stride=36;
        const n=Math.min(r.drawTotal,Math.ceil(r.drawTotal*f.line/stride)*stride);
        r.stroke.geometry.setDrawRange(0,n);
        r.glow.geometry.setDrawRange(0,n===0?0:Math.min(r.drawTotal,n+stride*2));
        r.head.visible=r.ring.visible=f.head!==null;
        if(f.head!==null){
          r.curve.getPointAt(f.head,r.head.position);
          r.ring.position.copy(r.head.position);
          r.ring.scale.setScalar(1+(1-f.head)*1.3);
        }
      }
      renderer.render(world,camera);
    } else if(mapMode==='flat'&&temp.w&&temp.h) {
      if(needsPlacement){
        Object.assign(temp,projection.flatTransform(state,temp.w,temp.h,RASTER));
        $('flatSurface').style.transform='translate('+temp.tx+'px,'+temp.ty+'px) scale('+temp.fx+','+temp.fz+')';
      }
      if(updateRoutes)for(const r of routeObjects){
        const f=routeFrame(r.motion,trajectoryAge,reduced);
        r.item.style.strokeDashoffset=String(r.length*(1-f.line));
        r.head.setAttribute('visibility',f.head===null?'hidden':'visible');
        if(f.head!==null){
          const p=r.item.getPointAtLength(r.length*f.head);
          r.head.setAttribute('cx',p.x);
          r.head.setAttribute('cy',p.y);
        }
      }
    }
    if(needsPlacement){
      document.querySelector('.north').style.setProperty('--compass-angle',String(mapMode==='three'?state.bearing*180/Math.PI:0)+'deg');
      positionMarkers();
      if(film)director.project(filmProject);
      else director?.project?.(filmProject);
    }
    return transitioning||routeAnimation||momentRunning;
  }
  function markExploring(){
    if(!pointers.size)director?.pauseExplore();
    if(comparing)setComparison(false);
    if(cameraTween){cameraTween=null;target={...state};}
    if(theater){
      theater=false;
      $('theaterView').setAttribute('aria-pressed','false');
    }
    viewport.dataset.cameraScope='free';
    $('overview').setAttribute('aria-pressed','false');
    if(!exploring){exploring=true;updateFollowHUD();}
  }
  function changeZoom(factor) {markExploring();target.d=clamp(target.d*factor,30,Math.max(270,theaterDistance()));invalidate();}
  function handleWheel(e) {
    e.preventDefault();
    const delta=e.deltaY*(e.deltaMode===1?14:(e.deltaMode===2?220:1));
    changeZoom(Math.exp(clamp(delta,-200,200)*.0014));
  }
  function down(e) {
    if(e.target.closest('button')||!['three','flat'].includes(mapMode))return;
    if(e.button!==0&&e.button!==2)return;
    if(!pointers.size)director?.interrupt('explore',true);
    if(pointers.size===0)lastPinch=0;
    const mode=(e.shiftKey||e.button===2)&&mapMode==='three'?'rotate':'pan';
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===1)dragMode=mode;
    if(pointers.size===2){
      const [a,b]=Array.from(pointers.values());
      lastPinch=Math.hypot(a.x-b.x,a.y-b.y);
    }
    viewport.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if(!pointers.has(e.pointerId))return;
    const p=pointers.get(e.pointerId);
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size>1){
      const [a,b]=Array.from(pointers.values());const distance=Math.hypot(a.x-b.x,a.y-b.y);
      if(distance>15&&lastPinch>15)changeZoom(lastPinch/distance);
      lastPinch=distance;
      return;
    }
    if(Math.abs(dx)+Math.abs(dy)>1){viewport.classList.add('dragging');markExploring();}
    if(dragMode==='rotate'){
      target.bearing-=dx*.0065;
      target.tilt=clamp(target.tilt+dy*.006,.36,1.18);
    }else{
      const unit=target.d/Math.max(temp.h,180)*.88;
      const c=Math.cos(target.bearing),s=Math.sin(target.bearing);
      target.x=clamp(target.x+(-dx*c-dy*s)*unit,-WIDTH*.48,WIDTH*.48);
      target.z=clamp(target.z+(dx*s-dy*c)*unit,-DEPTH*.48,DEPTH*.48);
    }
    invalidate();
  }
  function up(e) {
    pointers.delete(e.pointerId);
    if(pointers.size<2) lastPinch=0;
    if(!pointers.size){
      viewport.classList.remove('dragging');
      director?.interrupt('explore',false);
    }
  }
  $('prevScene').addEventListener('click',()=>setScene(index-1));
  $('nextScene').addEventListener('click',()=>setScene(index+1));
  $('stopFollow').addEventListener('click',stopFollow);
  $('breakFollow').addEventListener('click',stopFollow);
  $('allPeople').addEventListener('click',()=>setPeopleLens(false));
  $('hongtaijiLens').addEventListener('click',()=>setPeopleLens(true));
  $('peopleSearch').addEventListener('input',renderPeople);
  $('zoomIn').addEventListener('click',()=>changeZoom(.78));
  $('zoomOut').addEventListener('click',()=>changeZoom(1.28));
  if(director)for(const id of ['resetView','overview','theaterView']){
    $(id).addEventListener('click',()=>director.pauseExplore());
  }
  $('resetView').addEventListener('click',()=>setCamera());
  $('replayMoment').addEventListener('click',()=>{
    const moment=scenes[index].moment;
    if(!moment||reduced||mapMode==='unavailable')return;
    const replay=momentChanged();
    momentState=toggleMoment(momentState,moment.changeAtMs,reduced);
    if(replay){paintMoment();invalidate();}
    else{paintMomentControl();frames.request();}
  });
  compareControl?.addEventListener('click',()=>{
    if(compareControl.hidden)return;
    // Deliberate, local detour: replay only the three city states, retaining the follow target.
    setCamera({overview:true,compare:true,snap:true});
    momentState=runtime.compareMoment(momentState,scenes[index].moment.changeAtMs,reduced);
    paintMoment();
  });
  $('overview').addEventListener('click',()=>setCamera({overview:true}));
  $('theaterView').addEventListener('click',()=>setCamera({wide:!theater}));
  function immersive(){
    const on=document.body.classList.toggle('immersive');
    $('presentMode').setAttribute('aria-pressed',String(on));
    invalidate();
  }
  $('presentMode').addEventListener('click',immersive);
  window.addEventListener('keydown',e=>{
    // Keys from the outer dialog controls must not advance or unfollow the atlas.
    if(film||roleplay?.isOpen())return;
    if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.defaultPrevented||
      (e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable]')))return;
    if(document.body.classList.contains('guiding')&&['ArrowLeft','ArrowRight','PageUp','PageDown'].includes(e.key))return;
    if(e.key==='ArrowRight'||e.key==='PageDown'){e.preventDefault();setScene(index+1);}
    else if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();setScene(index-1);}
    else if(e.key.toLowerCase()==='f'&&!e.repeat){e.preventDefault();immersive();}
    else if(e.key==='Escape'&&following){e.preventDefault();stopFollow();}
  });
  viewport.addEventListener('wheel',handleWheel,{passive:false});
  viewport.addEventListener('pointerdown',down);
  viewport.addEventListener('pointermove',move);
  for (const event of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(event,up);
  viewport.addEventListener('contextmenu',e=>e.preventDefault());

  motionPreference.addEventListener?.('change',event=>{
    reduced=event.matches;
    if(director){
      director.reduce(reduced);
      if(reduced)state={...target};
      invalidate();
      return;
    }
    if(reduced){
      cameraTween=null;
      state={...target};
      trajectoryAge=Infinity;
      routesDirty=true;
      momentState=createMoment(0,true);
      paintMoment();
    }
    // Turning animations back on must not rerun an already settled scene.
    paintMomentControl();
    invalidate();
  });
  document.fonts?.addEventListener('loadingdone',()=>{
    for(const m of markerEntries)m.width=0;
    invalidate();
  });
  const initialScene=!isPreview&&!requestedPreview?scenes.findIndex(s=>s.id===params.get('scene')):-1;
  setScene(initialScene<0?0:initialScene);
  if(isPreview) $('sceneIndex').title='此页只在当前标签页展示草稿，原故事未修改。';
  if(typeof ResizeObserver==='function') new ResizeObserver(invalidate).observe(viewport);
  else window.addEventListener('resize',invalidate);
  if(director)director.interrupt('renderer',true);
  setupMap().finally(()=>director?.interrupt('renderer',false));
})();
