/* Player boundary QA, not a browser or visual test. Exercise the script-tag
   exports, real story and real projection math without requiring a DOM/GPU. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({});
ctx.window = ctx;
for (const file of ['program-contract','stage-runtime','evidence/generated-scenes','story-data',
  'atlas-narrative-compiler','atlas-narrative-runtime','atlas-director-evidence',
  'atlas-director-view','atlas-director-session']) {
  const src = fs.readFileSync(require.resolve('../chongzhen/' + file + '.js'), 'utf8');
  vm.runInContext(src, ctx, {filename:file, timeout:4000});
}
const {CHONGZHEN_STORY:story, STORYMAP_EVIDENCE:evidence, AtlasNarrativeCompiler:compiler,
  AtlasDirectorSession:session, StoryMapProgram, StoryMapStage} = ctx;
const projection = StoryMapStage.createProjection(StoryMapProgram.BOUNDS);
const sizes = [[320,568],[390,844],[1440,900]];
const copy = value => JSON.parse(JSON.stringify(value));
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-7, a + ' != ' + b);
const raster = 920;
function checkFrame(frame) {
  const points = [frame.camera.center, ...[...frame.places,...frame.cities].map(p => [p.lon,p.lat]),
    ...frame.routes.flatMap(r => r.points)];
  for (const point of points) {
    assert.ok(projection.contains(...point), frame.sceneId + ': ' + point);
    const [u,v] = projection.coords(...point);
    const [x,z] = projection.xz(...point);
    near(x/projection.width + .5, u);
    near(z/projection.depth + .5, v);
  }
  const [x,z] = projection.xz(...frame.camera.center);
  const [u,v] = projection.coords(...frame.camera.center);
  for (const [w,h] of sizes) {
    const d = projection.atlasDistance(w,h,'flat');
    const t = projection.flatTransform({x,z,d},w,h,raster);
    near(t.tx + u*raster*t.fx, w/2);
    near(t.ty + v*raster*t.fz, h/2);
    // Ideal top-down frustum only. This cannot prove visibility on terrain.
    const span = 2 * projection.halfFov * projection.atlasDistance(w,h,'three');
    assert.ok(Number.isFinite(span) && span >= projection.depth && span*w/h >= projection.width);
  }
}
const baseline = compiler.compile(story,{evidence});
assert.equal(baseline.scenes.length,20);
// In-memory stress cues only: not historical direction, never saved or packaged.
const score = {version:2,scenes:story.scenes.map(s => ({
  id:s.id, beats:['open','close'].map((id,i) => {
    const place = s.places[i].name;
    return {id,durationMs:900,camera:{mode:'focus',place},
      caption:{source:s.moment ? (i ? 'after' : 'before') : 'summary'},
      changes:s.moment && i ? [s.moment.claimId] : [],
      emphasis:{places:[place],routeIndices:i ? (s.routes||[]).map((_,n)=>n) : []}};
  })
}))};
const stress = compiler.compile(story,{evidence,score});
const sentinel = 'NEVER_PASS_TO_RENDERER';
const tainted = copy(story.scenes);
for (const s of tainted) {
  for (const key of ['summary','narration','realms','moment','evidenceCards','sources','title'])
    s[key] = sentinel;
  s.places.push({name:sentinel, lon:120, lat:40});
  s.routes = [...(s.routes||[]),{points:[[120,40],[121,41]],certainty:sentinel}];
}
function inspect(compiled, synthetic) {
  const create = rawScenes => session.create(compiled,{rawScenes,evidence,reducedMotion:true});
  const clean = create(story.scenes), noisy = create(tainted);
  const frames = new Map();
  let routes = 0;
  for (const [n,s] of compiled.scenes.entries()) {
    const raw = story.scenes[n];
    assert.equal(s.id,raw.id);
    clean.select(s.id);
    noisy.select(s.id);
    for (const [i,b] of s.beats.entries()) {
      const result = clean.seek(i);
      assert.deepEqual(copy(noisy.seek(i)),copy(result),'whole-scene data leaked: ' + s.id);
      const f = result.render;
      assert.equal(f.beatId,b.id);
      assert.equal(f.sceneId,s.id);
      const withheld = s.id!=='s19';
      assert.equal(f.compatibilityOnly,!synthetic);
      assert.equal(f.isDraft,false);
      assert.equal(f.captionWithheld,withheld);
      assert.equal(f.caption,withheld ? '' : b.caption);
      if (s.id==='s14') {
        assert.match(b.caption,/祖大寿最终降清/);
        assert.doesNotMatch(JSON.stringify(result),/祖大寿最终降清|洪承畴被俘/);
      }
      assert.ok(!result.visibleCards.length && !f.claimIds.length);
      checkFrame(f);
      if (synthetic) {
        const p = raw.places[i];
        assert.deepEqual(copy(f.camera.center),[p.lon,p.lat]);
        const labels = [...f.places,...f.cities].filter(a => a.lon===p.lon && a.lat===p.lat);
        assert.equal(labels.length,1,'missing or doubled anchor: ' + s.id);
        const expected = i ? raw.routes || [] : [];
        assert.equal(f.routes.length,expected.length);
        for (const [k,r] of f.routes.entries()) {
          assert.deepEqual(copy(r.points),copy(expected[k].points));
          assert.equal(r.certainty,expected[k].certainty);
          routes++;
        }
      }
      if (s.id==='s19') {
        const labels = copy(f.cities.map(c=>c.label)).sort();
        assert.deepEqual(labels,[i?'大顺·北京':'明·北京','大顺·西安','明·南京留都'].sort());
        if (!i) assert.doesNotMatch(JSON.stringify(result),/北京失守|自缢|北京易手|大顺·北京|beijing-shun/);
      }
      frames.set(s.id+':'+i,copy(result));
    }
    assert.equal(clean.step().render.sceneId,s.id);
    assert.deepEqual(copy(clean.replay()),frames.get(s.id+':0'));
  }
  for (const s of [...compiled.scenes].reverse()) {
    clean.select(s.id);
    for (let i=s.beats.length-1; i>=0; --i) {
      assert.deepEqual(copy(clean.seek(i)),frames.get(s.id+':'+i),'stale state: '+s.id);
    }
  }
  clean.destroy();
  noisy.destroy();
  return {frames:frames.size,routes};
}
const legacy = inspect(baseline,false), fixture = inspect(stress,true);
assert.equal(legacy.frames,21);
assert.equal(fixture.frames,40);
assert.equal(fixture.routes,3);
console.log(JSON.stringify({scope:'semantic + projection math only',scenes:baseline.scenes.length,
  legacy,syntheticOnly:fixture,sizes,browserTested:false},null,2));
