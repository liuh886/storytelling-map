/* Story atlas narrative v2: an immutable direction track over existing map content.
   options.evidence is the trusted output of evidence/compile.cjs, NEVER user JSON.
   Only compileProgram() accepts external v1 input; that lane cannot acquire evidence.
   A migrated cue is a compatibility placeholder, not an authored or approved shot. */
(function (host) {
  'use strict';
  const v1 = typeof module === 'object' && module.exports
    ? require('./program-contract.js') : host.StoryMapProgram;
  const own = (x,k) => Object.prototype.hasOwnProperty.call(x,k);
  const text = x => typeof x === 'string' && !!x.trim();
  const validId = x => typeof x === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(x);
  function check(ok,path,code) {
    if (!ok) throw Object.assign(new Error(path+': '+code), {path,code});
  }
  function object(x,path,keys) {
    check(x && typeof x === 'object' && !Array.isArray(x),path,'expected-object');
    if (keys) for (const k of Object.keys(x)) check(keys.includes(k),path+'.'+k,'unknown-field');
    return x;
  }
  function list(x,path,min=0,max=120) {
    check(Array.isArray(x) && x.length>=min && x.length<=max,path,'invalid-list');
    return x;
  }
  function unique(xs,path) {
    check(new Set(xs).size===xs.length,path,'duplicate-reference');
    return xs;
  }
  function freeze(x) {
    if (x && typeof x === 'object') {
      for (const y of Object.values(x)) freeze(y);
      Object.freeze(x);
    }
    return x;
  }
  function point(x,y,path) {
    const b=v1.BOUNDS;
    check(Number.isFinite(x) && x>=b.west && x<=b.east &&
      Number.isFinite(y) && y>=b.south && y<=b.north,path,'outside-atlas');
    return [x,y];
  }
  function equalPoint(a,b) { return a.lon===b.lon && a.lat===b.lat; }

  // Validate the join, not a badge supplied in the score. A card supports one
  // bounded statement, never a route, border, or an entire scene's narration.
  function permissions(scene,record,path) {
    const cards=new Map(), cities=[];
    const moment=record?.moment;
    if (!record) {
      check(scene.moment===undefined,path+'.moment','missing-reviewed-program');
      return {cards,cities};
    }
    check(record.sceneId===scene.id && Number.isInteger(record.year) &&
      record.year===scene.year,path,'wrong-evidence-scene');
    for (const card of list(record.cards,path+'.cards',1)) {
      check(card?.sceneId===scene.id && validId(card.claimId) && text(card.text) &&
        text(card.limit) && text(card.evidenceTime) && text(card.phase),path,'invalid-claim');
      check(!cards.has(card.claimId),path,'duplicate-claim');
      for (const ref of list(card.sources,path+'.sources',1)) {
        check(text(ref?.title) && text(ref.url) && ref.url.startsWith('https://') &&
          text(ref.locator) && text(ref.supports),path,'missing-support');
      }
      if (card.lon!==null || card.lat!==null) {
        point(card.lon,card.lat,path);
        check(scene.places.some(p=>p.claimId===card.claimId && p.name===card.place && equalPoint(p,card)),
          path,'unbound-claim-place');
      }
      cards.set(card.claimId,card);
    }
    for (const hub of list(record.hubs,path+'.hubs')) {
      const card=cards.get(hub?.claimId);
      check(card && hub.kind==='city' && equalPoint(card,hub) && Number.isFinite(hub.lon)
        && text(hub.name) && text(hub.side),path,'unbound-city');
      check(!cities.some(c=>c.claimId===hub.claimId || equalPoint(c,hub)),path,'duplicate-city');
      const {kind,claimId,lon,lat,side,name}=hub;
      cities.push({kind,claimId,lon,lat,side,label:name});
    }
    check(!!moment===!!scene.moment,path,'moment-mismatch');
    if (moment) {
      const city=cities.find(c=>c.claimId===moment.claimId);
      check(city && moment.after?.side===city.side && moment.after.label===city.label &&
        text(moment.before?.side) && moment.before.side!==city.side && text(moment.before.label) &&
        text(moment.before.summary) && text(moment.before.caption) && text(moment.after.caption) &&
        Number.isInteger(moment.changeAtMs) && moment.changeAtMs>0,path,'unbound-moment');
      const m=scene.moment;
      check(m.claimId===moment.claimId && m.changeAtMs===moment.changeAtMs &&
        ['before','after'].every(key=>['side','label','caption','summary'].every(k=>m[key]?.[k]===moment[key][k])),
        path,'moment-mismatch');
    }
    return {cards,cities,moment};
  }

  // Timing is presentation time, not a conversion of the recorded historical dates.
  function migrate(scene,moment) {
    const defaults={camera:{mode:scene.cameraMode || 'focus'},emphasis:{places:[],routeIndices:[]}};
    if (!moment) return [{...defaults,id:'legacy',durationMs:3000,caption:{source:'summary'}}];
    return [
      {...defaults,id:'before',durationMs:moment.changeAtMs,caption:{source:'before'}},
      {...defaults,id:'after',durationMs:3000,caption:{source:'after'},changes:[moment.claimId]}
    ];
  }
  function compileScene(scene,score,record,draft,path,diagnostics) {
    check(text(scene.title) && text(scene.date) && text(scene.summary),path,'missing-scene-copy');
    list(scene.center,path+'.center',2,2);
    point(...scene.center,path+'.center');
    for (const p of list(scene.places,path+'.places')) {
      check(text(p?.name),path,'unnamed-place');
      point(p.lon,p.lat,path+'.places');
    }
    function findPlace(name,where) {
      const matches=scene.places.filter(p=>p.name===name);
      check(matches.length===1,where,'unknown-or-ambiguous-place');
      return matches[0];
    }
    const {cards,cities,moment}=permissions(scene,record,path);
    const support=draft?'draft':cards.size?'claim':'scene';
    const authorship=score?'authored':'migrated';
    const note=code=>diagnostics.push({sceneId:scene.id,code});
    if (!score) note('needs-direction');
    if (draft) note('unreviewed-draft');
    else if (!cards.size) note('needs-claim-review');
    if (!scene.sources?.length && !cards.size) note('no-scene-sources');
    const source=score ? list(score.beats,path+'.beats',1,60) : migrate(scene,moment);
    const used=new Set();
    let elapsed=0,changed=false;
    const beats=source.map((beat,i)=>{
      const k=path+'.beats['+i+']';
      object(beat,k,['id','durationMs','caption','camera','emphasis','claimIds','changes']);
      check(validId(beat.id) && !used.has(beat.id),k+'.id','invalid-or-duplicate-id');
      used.add(beat.id);
      check(Number.isInteger(beat.durationMs) && beat.durationMs>0 && beat.durationMs<=120000,
        k+'.durationMs','invalid-duration');
      const atMs=elapsed;
      elapsed+=beat.durationMs;
      const changes=list(beat.changes===undefined?[]:beat.changes,k+'.changes',0,1);
      if (changes.length) {
        check(i>0 && !changed && moment && changes[0]===moment.claimId,k+'.changes','unapproved-change');
        changed=true;
      }
      // Never borrow a future label, summary, or evidence card for the old state.
      const before=!!moment && !changed;
      const refs=unique(list(beat.claimIds===undefined?[]:beat.claimIds,k+'.claimIds'),k+'.claimIds');
      for (const id of refs) check(cards.has(id) && !before,k+'.claimIds','unavailable-claim');
      const isInterlude=beat.caption?.source==='editorial-interlude';
      const isEditorial=isInterlude||beat.caption?.source==='editorial';
      const cp=object(beat.caption,k+'.caption',isEditorial?['source','text']:['source','claimId','excerpt']);
      check(!before || cp.source==='before',k+'.caption','premature-disclosure');
      let original;
      if (isEditorial) {
        // A separate editorial cut may follow claim-bound shots, but cannot
        // open a new evidence window, reuse a city state, or precede a reveal.
        const legitimateLane=isInterlude
          ? cards.size>0 && !cities.length && i>0 && source.slice(0,i).some(b=>b.caption?.source==='claim')
          : !cards.size;
        check(!draft && score && legitimateLane && !moment && !refs.length && !changes.length,
          k+'.caption','editorial-cannot-claim-evidence');
        check(text(cp.text) && cp.text.length<=100 && cp.text===cp.text.trim(),
          k+'.caption.text','invalid-editorial-caption');
        original=cp.text;
      } else if (cp.source==='claim') {
        check(refs.includes(cp.claimId),k+'.caption','missing-claim-ref');
        original=cards.get(cp.claimId).text;
      } else {
        check(!own(cp,'claimId'),k+'.caption','unused-claim-ref');
        if (cp.source==='before' && before) original=moment.before.summary;
        else if (cp.source==='after' && changed) original=moment.after.caption;
        else if (['title','summary','narration'].includes(cp.source)) original=scene[cp.source];
      }
      const caption=own(cp,'excerpt')?cp.excerpt:original;
      check(text(original) && text(caption) && original.includes(caption),k+'.caption','unsupported-caption');
      const camera=object(beat.camera,k+'.camera',['mode','place','zoom']);
      check(['focus','overview','theater'].includes(camera.mode),k+'.camera','unknown-camera-mode');
      const place=own(camera,'place')?findPlace(camera.place,k+'.camera.place'):null;
      const zoom=own(camera,'zoom')?camera.zoom:scene.zoom;
      check(Number.isInteger(zoom) && zoom>=1 && zoom<=8,k+'.camera.zoom','invalid-zoom');
      const emphasis=object(beat.emphasis,k+'.emphasis',['places','routeIndices']);
      const places=unique(list(emphasis.places,k+'.emphasis.places'),k+'.emphasis.places');
      for (const name of places) findPlace(name,k+'.emphasis.places');
      const routeIndices=unique(list(own(emphasis,'routeIndices')?emphasis.routeIndices:[],k+'.routes',0,8),k+'.routes');
      if(isEditorial) check(places.length>0 && routeIndices.length===0,
        k+'.emphasis','editorial-requires-anchors-and-no-routes');
      for (const n of routeIndices) {
        const route=scene.routes?.[n];
        check(Number.isInteger(n) && n>=0 && route && text(route.certainty),k+'.routes','unknown-route');
        for (const xy of list(route.points,k+'.routes',2,24)) point(...list(xy,k+'.routes',2,2),k+'.routes');
      }
      // changes is an edge for transition effects. cities is an absolute state
      // for seeking or drawing after dropped frames; retain no cumulative mutable log.
      const snapshot=cities.map(c=>before && c.claimId===moment.claimId
        ? {...c,side:moment.before.side,label:moment.before.label} : {...c});
      return {id:beat.id,atMs,durationMs:beat.durationMs,caption,captionSource:cp.source,
        captionClaimId:cp.claimId || (cp.source==='after'?moment.claimId:null),
        camera:{mode:camera.mode,center:place?[place.lon,place.lat]:[...scene.center],zoom},
        emphasis:{places:[...places],routeIndices:[...routeIndices]},
        claimIds:[...new Set([...refs,...changes])],
        changes:changes.map(id=>({...cities.find(c=>c.claimId===id)})),cities:snapshot};
    });
    check(!moment || changed,path,'missing-required-change');
    return {id:scene.id,title:scene.title,date:scene.date,authorship,support,
      claimCount:cards.size,durationMs:elapsed,beats};
  }

  function compile(story,options={}) {
    check(v1?.BOUNDS,'program-contract.js','missing-v1-contract');
    object(story,'story');
    object(options,'options',['evidence','score']);
    const draft=story.authoringDraft===true;
    const evidence=draft?{}:object(options.evidence===undefined?{}:options.evidence,'evidence');
    const directions=new Map(), ids=new Set(), diagnostics=[];
    if (options.score!==undefined) {
      const score=object(options.score,'score',['version','scenes']);
      check(score.version===2,'score.version','unsupported-version');
      for (const row of list(score.scenes,'score.scenes',0,50)) {
        object(row,'score.scenes',['id','beats']);
        check(validId(row.id) && !directions.has(row.id),'score.scenes','invalid-or-duplicate-id');
        directions.set(row.id,row);
      }
    }
    const scenes=list(story.scenes,'story.scenes',1,50).map((scene,i)=>{
      const path='story.scenes['+i+']';
      check(validId(scene?.id) && !ids.has(scene.id),path,'invalid-or-duplicate-id');
      ids.add(scene.id);
      const record=own(evidence,scene.id)?evidence[scene.id]:undefined;
      return compileScene(scene,directions.get(scene.id),record,draft,path,diagnostics);
    });
    for (const id of directions.keys()) check(ids.has(id),'score.scenes.'+id,'unknown-scene');
    return freeze({version:2,scenes,diagnostics});
  }
  function compileProgram(input,score) {
    return compile(v1.compile(input),{score});
  }
  const api=Object.freeze({compile,compileProgram});
  if (typeof module==='object' && module.exports) module.exports=api;
  else host.AtlasNarrativeCompiler=api;
})(globalThis);
