/* Campaign v1: optional fictional decisions over a manually navigable map.
   No timer and no claim/evidence capabilities. The director is authoritative:
   read view() once to resume, then select(sceneId,beatId) on its publications.
   Give incompatible revisions a new plan id. Never mount on an imported script. */
(function(host) {
  'use strict';
  const VERSION=1;
  function check(ok,why) { if(!ok) throw new TypeError('Campaign: '+why); }
  function fields(value,allowed) {
    check(value && typeof value==='object' && !Array.isArray(value) &&
      Object.keys(value).every(k=>allowed.includes(k)),'unexpected fields');
  }
  function list(value,min,max) {
    check(Array.isArray(value) && value.length>=min && value.length<=max,'invalid length');
    return value;
  }
  function id(value) {
    check(typeof value==='string' && /^[a-z][a-z0-9_-]{0,63}$/.test(value),'invalid id');
    return value;
  }
  function text(value) {
    check(typeof value==='string' && value.trim() && value.length<=1000,'invalid text');
    return value;
  }
  function freeze(value) {
    if(value && typeof value==='object' && !Object.isFrozen(value)) {
      for(const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  }
  function create(plan,{storage}={}) {
    fields(plan,['version','id','scenes','decisions']);
    check(plan.version===VERSION,'unsupported version');
    const story=id(plan.id), key='storymap:campaign:'+story+':v'+VERSION;
    const track=[], scenes=new Map(), decisions=new Map();
    for(const [sceneIndex,scene] of list(plan.scenes,1,50).entries()) {
      fields(scene,['id','beats']);
      const sceneId=id(scene.id), beats=new Map();
      check(!scenes.has(sceneId),'duplicate scene');
      scenes.set(sceneId,beats);
      for(const [beatIndex,beatId] of list(scene.beats,1,60).entries()) {
        check(!beats.has(id(beatId)),'duplicate beat');
        beats.set(beatId,track.length);
        track.push({sceneId,beatId,sceneIndex,beatIndex});
      }
    }
    function position(sceneId,beatId) {
      const n=scenes.get(sceneId)?.get(beatId);
      check(n!==undefined,'unknown scene or beat');
      return n;
    }
    for(const row of list(plan.decisions===undefined?[]:plan.decisions,0,120)) {
      fields(row,['id','sceneId','beatId','prompt','options']);
      const index=position(row.sceneId,row.beatId), decisionId=id(row.id);
      check(!track[index].decision && !decisions.has(decisionId),'duplicate decision');
      const options=new Map(), display=[];
      for(const opt of list(row.options,2,8)) {
        fields(opt,['id','label','feedback','callback']);
        check(!options.has(id(opt.id)),'duplicate option');
        const choice=freeze({id:opt.id,label:text(opt.label),feedback:text(opt.feedback)});
        const c=opt.callback;
        let callback=null;
        if(c!==undefined) {
          fields(c,['sceneId','beatId','text']);
          const target=position(c.sceneId,c.beatId);
          check(target>index,'callback must come later');
          callback={target,text:text(c.text)};
        }
        display.push({id:opt.id,label:choice.label});
        options.set(opt.id,{choice,callback});
      }
      decisions.set(decisionId,{index,options});
      track[index].decision=freeze({id:decisionId,prompt:text(row.prompt),options:display});
    }

    let restored=false;
    let cursor=0, selected=new Map(), exploring=false, finished=false, persistent=false, conflict=false, raw;
    // Persist only references; derive every journal line and consequence anew.
    function restore(data) {
      fields(data,['version','story','sceneId','beatId','choices','finished','review']);
      check(data.version===VERSION && data.story===story,'wrong campaign');
      const index=position(data.sceneId,data.beatId), entries=new Map();
      for(const pair of list(data.choices,0,decisions.size)) {
        const [d,o]=list(pair,2,2);
        check(!entries.has(d) && decisions.get(d)?.options.has(o),'invalid saved choice');
        entries.set(d,o);
      }
      check(typeof data.finished==='boolean' && (!data.finished || index===track.length-1),'invalid finish');
      let review=index;
      if(data.review!==undefined) {
        check(data.finished,'review requires completion');
        fields(data.review,['sceneId','beatId']);
        review=position(data.review.sceneId,data.review.beatId);
      }
      cursor=review;
      finished=data.finished;
      selected=entries;
      restored=true;
    }
    try {
      if(storage===undefined) storage=host.localStorage;
      raw=storage.getItem(key);
      persistent=true;
      if(raw && raw.length<=32768) restore(JSON.parse(raw));
    } catch { /* Bad data: start fresh. Blocked storage: play in memory. */ }
    function save() {
      if(!persistent) return;
      try {
        // Stale tabs must not silently replace a newer journey. This detects
        // interleaved edits; localStorage cannot guarantee atomic compare/swap.
        if(storage.getItem(key)!==raw) {
          conflict=true;
          persistent=false;
          return;
        }
        const last=track.length-1;
        const {sceneId,beatId}=track[finished?last:cursor];
        const record={version:VERSION,story,sceneId,beatId,finished,choices:[...selected]};
        if(finished && cursor!==last) {
          const {sceneId,beatId}=track[cursor];
          record.review={sceneId,beatId};
        }
        const next=JSON.stringify(record);
        storage.setItem(key,next);
        raw=next;
      } catch { persistent=false; }
    }
    function view() {
      const {sceneId,beatId,sceneIndex,beatIndex,decision=null}=track[cursor];
      const journal=[],callbacks=[];
      let choice=null;
      for(let i=0;i<=cursor;i++) {
        const cue=track[i], d=cue.decision;
        if(!d || !selected.has(d.id)) continue;
        const option=decisions.get(d.id).options.get(selected.get(d.id));
        if(i===cursor) choice=option.choice;
        if(option.callback?.target===cursor) callbacks.push({decisionId:d.id,text:option.callback.text});
        journal.push({sceneId:cue.sceneId,beatId:cue.beatId,decisionId:d.id,...option.choice});
      }
      return freeze({sceneId,beatId,sceneIndex,beatIndex,exploring,persistent,conflict,
        canNext:!exploring && cursor<track.length-1,canPrev:!exploring && cursor>0,
        finished,atEnding:cursor===track.length-1,canFinish:!exploring && !finished && cursor===track.length-1,
        decision,choice,callbacks,journal});
    }
    function move(n) {
      if(!exploring && n!==cursor && n>=0 && n<track.length) {cursor=n;save();}
      return view();
    }
    function choose(optionId) {
      if(exploring) return view();
      const d=track[cursor].decision;
      check(d && decisions.get(d.id).options.has(optionId),'choice not available here');
      if(selected.get(d.id)!==optionId) {
        // Revising the past creates a new branch, never a mixture of futures.
        for(const k of selected.keys()) if(decisions.get(k).index>cursor) selected.delete(k);
        selected.set(d.id,optionId);
        finished=false;
        save();
      }
      return view();
    }
    return Object.freeze({
      // Initial valid checkpoint, including beat zero and rewound journeys.
      restored,
      // A warning must cover filling a previously skipped choice, too. Never
      // expose future text (or even the option IDs) just to ask for consent.
      wouldDiscard(optionId) {
        const d=track[cursor].decision;
        check(d && decisions.get(d.id).options.has(optionId),'choice not available here');
        if(selected.get(d.id)===optionId)return 0;
        return [...selected.keys()].filter(k=>decisions.get(k).index>cursor).length;
      },
      view,choose,next:()=>move(cursor+1),previous:()=>move(cursor-1),
      select(sceneId,beatId=scenes.get(sceneId)?.keys().next().value) {
        return move(position(sceneId,beatId));
      },
      explore(active=true) {
        check(typeof active==='boolean','invalid exploration flag');
        exploring=active;
        return view();
      },
      finish() {
        if(!exploring && !finished && cursor===track.length-1) {finished=true;save();}
        return view();
      },
      restart() { cursor=0; exploring=false; finished=false; selected.clear(); save(); return view(); }
    });
  }
  const api=Object.freeze({create});
  if(typeof module==='object' && module.exports) module.exports=api;
  else host.AtlasCampaign=api;
})(globalThis);
