const assert=require('node:assert/strict');
const test=require('node:test');
const {create}=require('../atlas-film-timeline.js');
require('../atlas-film-score.js');
const {s19,s10}=globalThis.AtlasFilmScores;
test('film score: exact three-city change, no early outcome, visible change survives rewind',()=>{
 const t=create(s19);
 assert.equal(t.durationMs,330000);
 assert.equal(t.sample(19999).shot.beatId,'before');
 assert.equal(t.sample(20000).shot.beatId,'after');
 for(const cue of s19.cues.filter(c=>c.atMs<20000)){
   assert.doesNotMatch(cue.text,/北京易手|进入北京的是大顺/);
 }
 assert.equal(t.sample(20000).cue.text.slice(0,4),'北京易手');
 assert.equal(t.sample(30000).shot.kind,'closeup');
 assert.equal(t.sample(34000).shot.kind,'map');
 assert.equal(t.sample(121000).shot.kind,'chapter');
 assert.equal(t.sample(t.durationMs).cue,null);
 assert.equal(t.sample(t.durationMs).shot.beatId,'after');
 assert.equal(t.sample(9999).shot.beatId,'before');
 assert.equal(s19.shots.filter(s=>s.kind==='map').length>=20,true);
});
test('S10 movement is an explicitly labelled direction in the single hostage window',()=>{
 const t=create(s10);
 const shots=s10.shots.filter(s=>s.march);
 assert.equal(shots.length,1);
 const [shot]=shots;
 assert.equal(shot.sceneId,'s10');
 assert.equal(shot.beatId,'hostage');
 assert.match(shot.march.label,/概示/);
 assert.ok(!t.sample(shot.atMs-1).shot.march);
 assert.equal(t.sample(shot.march.endMs).shot.id,shot.id);
});
