/* Opt-in director adapter. Renderers consume its publication, not story-data.
   Browser event handlers must explicitly interrupt/resume this one playhead. */
(function(host) {
  'use strict';
  const node=typeof module==='object' && module.exports;
  const Runtime=node?require('./atlas-narrative-runtime.js'):host.AtlasNarrativeRuntime;
  const Evidence=node?require('./atlas-director-evidence.js'):host.AtlasDirectorEvidence;
  const View=node?require('./atlas-director-view.js'):host.AtlasDirectorView;
  const REASONS=new Set(['explore','hidden','overlay','roleplay','renderer']);
  const own=(obj,key)=>Object.hasOwn(obj,key)?obj[key]:undefined;
  function create(compiled,{onChange=()=>{},rawScenes=[],evidence={},windows={},reducedMotion=false,clock}={}) {
    if(compiled?.version!==2 || !Array.isArray(compiled.scenes)) throw new TypeError('Expected compiled direction v2');
    const scenes=new Map(compiled.scenes.map(scene=>[scene.id,scene]));
    if(scenes.size!==compiled.scenes.length) throw new Error('Duplicate director scene');
    // For imported v1, pass normalized StoryMapProgram.compile(input).scenes.
    const raw=new Map(rawScenes.map(scene=>[scene.id,scene]));
    for(const id of scenes.keys()) if(!raw.has(id)) throw new Error('Missing normalized geometry scene: '+id);
    const policies=new Map(compiled.scenes.map(scene=>[scene.id,
      Evidence.create(scene,own(evidence,scene.id),own(windows,scene.id)??[])]));
    const blockers=new Set();
    let current=null,revision=0,disposed=false;
    const runtime=Runtime.create({reducedMotion,clock,onChange:publish});
    function publish(view=runtime.view()) {
      if(disposed || !view.sceneId) return;
      const visibleCards=policies.get(view.sceneId).visible(view);
      const projection=View.project(view,raw.get(view.sceneId),{visibleCards});
      const scene=scenes.get(view.sceneId);
      // Whole-scene summaries may disclose later outcomes even in authored tracks.
      // External drafts retain their captions, but the renderer must label them.
      const isDraft=scene.support==='draft';
      const compatibilityOnly=scene.authorship==='migrated' && !isDraft;
      const cannotUseSummary=!isDraft && (compatibilityOnly || view.count>1) &&
        view.beat.captionSource==='summary';
      const projected=Object.freeze({...projection,compatibilityOnly,isDraft,isEditorial:['editorial','editorial-interlude'].includes(view.beat.captionSource),...(cannotUseSummary?
        {caption:'',captionWithheld:true}:{})});
      const controls=blockers.size ? Object.freeze({...projected.controls,canPrev:false,canNext:false,
        canPlay:false,canPause:false,canReplay:false}) : projected.controls;
      const render=controls===projected.controls?projected:Object.freeze({...projected,controls});
      current=Object.freeze({render,visibleCards,controls,interruptedBy:Object.freeze([...blockers])});
      revision++;
      onChange(current);
    }
    function available(){return !disposed&&!blockers.size;}
    function select(id){
      if(!scenes.has(id)) throw new RangeError('Unknown director scene: '+id);
      if(available()) runtime.load(id,scenes.get(id).beats);
      return current;
    }
    function setInterrupted(reason, active=true) {
      if(!REASONS.has(reason)) throw new RangeError('Unknown interruption: '+reason);
      if(disposed || blockers.has(reason)===!!active) return current;
      if(active) blockers.add(reason); else blockers.delete(reason);
      const before=revision;
      if(active) runtime.pause();
      if(revision===before) publish();
      return current;
    }
    function action(name) {
      return (...args)=>{if(available()) runtime[name](...args);return current;};
    }
    return Object.freeze({
      select, setInterrupted, view:()=>current,
      play:action('play'), pause:action('pause'), step:action('step'), seek:action('seek'),
      replay:action('replay'), setReducedMotion:value=>{if(!disposed) runtime.setReducedMotion(value);return current;},
      elapsedMs:()=>runtime.elapsedMs(),
      destroy(){if(!disposed){disposed=true;runtime.destroy();current=null;}}
    });
  }
  const api=Object.freeze({create});
  if(node)module.exports=api;else host.AtlasDirectorSession=api;
})(globalThis);
