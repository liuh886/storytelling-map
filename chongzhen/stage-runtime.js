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
  if(typeof module==='object'&&module.exports)module.exports={createFrameScheduler,ease,routeFrame,createMoment,stepMoment,toggleMoment};
  else host.StoryMapStage={createFrameScheduler,ease,routeFrame,createMoment,stepMoment,toggleMoment};
})(globalThis);
