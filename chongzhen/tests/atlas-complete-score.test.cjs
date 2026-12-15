const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const C=require('../atlas-narrative-compiler.js');
const Director=require('../atlas-director-session.js');
const env={window:{}};
for (const file of ['../evidence/generated-scenes.js','../story-data.js'])
  vm.runInNewContext(readFileSync(require.resolve(file),'utf8'),env);
const story=structuredClone(env.window.CHONGZHEN_STORY);
const evidence=structuredClone(env.window.STORYMAP_EVIDENCE);

test('all 20 native scenes have deliberate beats, with 16 candidate tracks granting no evidence',async()=>{
  const {score,windows,editorialNotes}=await import('../atlas-director-score.js');
  const {scenes}=C.compile(story,{evidence,score});
  const director=Director.create({version:2,scenes},{rawScenes:story.scenes,evidence,windows,reducedMotion:true});
  const editorial=[],claimIds=new Set();
  for(const s of scenes){
    assert.equal(s.authorship,'authored',s.id);
    assert.ok(s.beats.length>=2,s.id);
    assert.equal(new Set(s.beats.map(b=>b.caption)).size,s.beats.length,s.id+' must say something new at each beat');
    const isEditorial=s.support==='scene';
    if(isEditorial){
      editorial.push(s.id);
      const note=editorialNotes[s.id];
      assert.ok(note?.question?.trim() && note?.notInfer?.trim(),s.id+' needs a readback question and a negative control');
      assert.ok(note.sources?.length && note.sources.every(r=>r.title && /^https:\/\//.test(r.url)),s.id+' needs source pointers');
    }
    const first=director.select(s.id);
    for(const [i,b] of s.beats.entries()){
      const result=director.seek(i);
      const editorialBeat=isEditorial||b.captionSource==='editorial-interlude';
      assert.equal(result.render.isEditorial,editorialBeat,s.id+'/'+b.id);
      assert.equal(result.render.beatId,b.id);
      assert.ok(result.render.caption.length>0);
      assert.ok(result.render.places.length+result.render.cities.length>0,s.id+'/'+b.id+' has no marker');
      if(editorialBeat){
        assert.deepEqual(result.visibleCards,[]);
        assert.deepEqual(result.render.cities,[]);
        assert.deepEqual(result.render.routes,[]);
        assert.ok(result.render.places.length<=3,s.id+'/'+b.id+' exceeds narrow scene density budget');
      }
      for(const card of result.visibleCards) claimIds.add(card.claimId);
    }
    assert.deepEqual(director.seek(0),first,s.id+' must rewind without retained cues');
  }
  director.destroy();
  assert.equal(scenes.length,20);
  assert.deepEqual(Object.keys(editorialNotes).sort(),editorial.sort());
  assert.equal(editorial.length,16);
  assert.equal(claimIds.size,12);
});
