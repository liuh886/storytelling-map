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
  if(typeof module==='object'&&module.exports)module.exports={createFrameScheduler};
  else host.StoryMapStage={createFrameScheduler};
})(globalThis);
