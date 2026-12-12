/* One requested frame at a time. Client returns true only while animating. */
(function (host) {
  'use strict';
  function createFrameScheduler(requestFrame, render) {
    let pending=false, previous=null;
    function request(){
      if(pending) return;
      pending=true;
      requestFrame(time=>{
        pending=false;
        const elapsed=previous===null?16:Math.max(1,Math.min(64,time-previous));
        previous=time;
        if(render(elapsed)) request();
        else if(!pending) previous=null;
      });
    }
    return {request};
  }
  function ease(f,name) {
    if(name==='ease-out')return 1-(1-f)**3;
    if(name==='ease-in-out')return f<.5?4*f**3:1-(-2*f+2)**3/2;
    return f;
  }
  function routeFrame(motion,age,reduced){
    const {effect,delayMs,durationMs,easing}=motion;
    if(reduced)return {line:1,head:null,active:false};
    if(age<delayMs)return {line:0,head:null,active:true};
    const f=durationMs?Math.min(1,(age-delayMs)/durationMs):1;
    const progress=ease(f,easing);
    return {line:effect==='draw'?progress:1,head:effect==='static'||(effect==='travel'&&f===1)||f===0?null:progress,
      active:f<1};
  }
  function createMoment(changeAtMs,reduced) {
    return {remaining:changeAtMs&&!reduced?changeAtMs:0,paused:false};
  }
  function toggleMoment(state,changeAtMs,reduced) {
    if(reduced)return state;
    return state.remaining===0?createMoment(changeAtMs,false):{...state,paused:!state.paused};
  }
  function stepMoment(state,dt,surface) {
    if(state.remaining===0)return state;
    if(surface==='unavailable')return createMoment(0,true);
    if(state.paused||(surface!=='three'&&surface!=='flat'))return state;
    return {...state,remaining:Math.max(0,state.remaining-dt)};
  }
  // Both renderers use the same normalized raster, world extents and scale bands.
  // Distances are in world units. The current camera, not the last button, chooses detail.
  function createProjection({west,east,south,north}){
    const width=(east-west)*292/36, depth=(north-south)*10;
    const fov=43, halfFov=Math.tan(fov*Math.PI/360), flatUnit=.82;
    const contains=(lon,lat)=>Number.isFinite(lon)&&Number.isFinite(lat)&&lon>=west&&lon<=east&&lat>=south&&lat<=north;
    const coords=(lon,lat)=>[(lon-west)/(east-west),(north-lat)/(north-south)];
    const xz=(lon,lat)=>{
      const [u,v]=coords(lon,lat);
      return [(u-.5)*width,(v-.5)*depth];
    };
    function atlasDistance(w,h,mode){
      const fit=Math.max(width*Math.max(1,h)/Math.max(1,w),depth);
      return mode==='flat'?fit/(flatUnit*.95):fit/(2*halfFov*.95)+10;
    }
    function flatTransform({x,z,d},w,h,raster){
      const f=h/(d*flatUnit);
      return {fx:width*f/raster,fz:depth*f/raster,tx:w/2-(x+width/2)*f,ty:h/2-(z+depth/2)*f};
    }
    return Object.freeze({width,depth,fov,halfFov,contains,coords,xz,atlasDistance,flatTransform});
  }
  function mapScale(distance,atlasDistance,previous){
    return distance>=atlasDistance*(previous==='atlas'?.56:.68)?'atlas':'scene';
  }
  function layerVisible(type,scale,followed,comparing=false){
    if(comparing)return type==='hub';
    if(type==='region')return scale==='atlas';
    return scale==='scene'||type==='hub'||(type==='person'&&followed);
  }

  // Index once per story; sorting the cast never scans its historical records.
  // "Latest" is strictly reading context; only exact beats may supply a map position.
  function createBeatIndex(scenes,cast){
    const order=new Map(scenes.map((s,i)=>[s.id,i]));
    const byPerson=new Map();
    for(const p of cast){
      const exact=[],latest=[];
      for(const b of p.beats||[]){
        const i=order.get(b.sceneId);
        if(i===undefined)continue;
        exact[i]??=b;
        latest[i]=b;
      }
      for(let i=1;i<scenes.length;i++)latest[i]??=latest[i-1];
      byPerson.set(p,{exact,latest});
    }
    return Object.freeze({
      exact:(person,i)=>byPerson.get(person)?.exact[i]??null,
      latest:(person,i)=>byPerson.get(person)?.latest[i]??null,
      sceneIndex:id=>order.get(id)
    });
  }
  function compareMoment(state,changeAtMs,reduced){
    const replay=createMoment(changeAtMs,reduced);
    return {...replay,paused:replay.remaining>0&&state.paused};
  }
  const api=Object.freeze({createFrameScheduler,ease,routeFrame,createMoment,stepMoment,toggleMoment,
    createProjection,mapScale,layerVisible,createBeatIndex,compareMoment});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else host.StoryMapStage=api;
})(globalThis);
