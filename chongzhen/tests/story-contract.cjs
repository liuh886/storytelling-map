const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "evidence/generated-scenes.js"), "utf8"), sandbox);
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'story-data.js'),'utf8'), sandbox, {filename:'story-data.js'});
const { scenes, people, protagonist, lenses } = sandbox.window.CHONGZHEN_STORY;
const programs=sandbox.window.STORYMAP_EVIDENCE;
assert.deepEqual(Object.keys(programs).sort(),['s07','s10','s14','s19']);
for(const program of Object.values(programs)){
  const scene=scenes.find(s=>s.id===program.sceneId);
  assert.equal(scene?.year,program.year,'evidence pack and authored scene must agree');
  assert.equal(scene.evidenceCards.length,program.cards.length);
  for(const [subject,beat] of Object.entries(program.beats)){
    assert.equal(people.find(p=>p.id===subject)?.beats.find(b=>b.sceneId===program.sceneId)?.claimId,beat.claimId);
  }
  for(const card of program.cards){
    if(card.lon!=null)assert.ok(scene.places.some(p=>p.claimId===card.claimId)||scene.realms.some(p=>p.claimId===card.claimId),card.claimId);
  }
}
assert.equal((scenes.find(s=>s.id==='s07').routes??[]).length,0,'do not turn two seas into a route');
const ending=scenes.find(s=>s.id==='s19');
assert.ok(ending.realms.every(r=>r.kind==='city'),'terminal states are point markers, not territorial control');
assert.deepEqual(Array.from(ending.realms,r=>[r.claimId,r.side]),[['beijing-shun','shun'],['xian-founded','shun'],['nanjing-ming','ming']]);
const validPoint = p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Math.abs(p[0]) <= 180 && Number.isFinite(p[1]) && Math.abs(p[1]) <= 90;
assert.ok(scenes.length >= 8, 'full narrative needs intermediate scenes');
assert.equal(Number(scenes[0].year),1627);
assert.equal(Number(scenes.at(-1).year),1644);
assert.match([scenes[0].title,scenes[0].summary,scenes[0].narration].join(' '),/登基|即位|继位|接班/);
assert.match([scenes.at(-1).title,scenes.at(-1).summary,scenes.at(-1).narration].join(' '),/自缢|崇祯.{0,10}死亡|崇祯之死|崇祯.{0,12}身亡|崇祯.{0,10}死于/);
assert.equal(new Set(scenes.map(s=>s.id)).size,scenes.length);
const order = new Map(scenes.map((s,i)=>[s.id,i]));
scenes.forEach((s,i) => {
  if(i) assert.ok(Number(s.year) >= Number(scenes[i-1].year),s.id);
  for(const key of ['id','title','summary','narration']) assert.ok(typeof s[key]==='string' && s[key].trim(),s.id+': '+key);
  assert.ok(validPoint(s.center),s.id+': center');
  for(const p of s.places ?? []) assert.ok(validPoint([p.lon,p.lat]),s.id+': '+p.name);
  for(const r of s.routes ?? []) assert.ok(r.points.length>=2 && r.points.every(validPoint),s.id+': '+r.label);
  assert.ok(s.sources?.length,s.id+': missing source references');
  for(const source of s.sources) assert.match(source.url,/^https:\/\//,s.id+': source URL');
});
assert.equal(people.length,45);
assert.equal(new Set(people.map(p=>p.id)).size,45);
assert.equal(new Set(people.map(p=>p.name)).size,45);
assert.ok(protagonist?.id && /^崇祯/.test(protagonist.name));
assert.ok(!people.some(p=>p.id===protagonist.id),'protagonist is separate from 45 supporting roles');
const lens=lenses.hongtaiji;
const byId=new Map(people.map(p=>[p.id,p]));
assert.equal(lens.focusId,'hongtaiji');
assert.equal(people.filter(p=>p.name==='皇太极').length,1);
assert.equal(lens.addedIds.length,15);
assert.equal(new Set(lens.addedIds).size,15);
assert.ok(!lens.addedIds.includes(lens.focusId));
assert.equal(new Set(lens.memberIds).size,lens.memberIds.length);
for(const id of lens.memberIds) assert.ok(byId.has(id),'unknown lens member: '+id);
for(const id of lens.addedIds) {
  assert.ok(lens.memberIds.includes(id),'new profile missing from lens: '+id);
  assert.ok(byId.get(id).sources?.length,'new profile missing sources: '+id);
}

for(const p of [...people,protagonist]){
  assert.ok(p.name?.trim() && p.role?.trim(),p.id);
  assert.ok(p.beats?.length >= 2 || (p.beats?.length === 1 && p.beats[0].closed),p.name+': missing complete narrative beats');
  let previous = -1;
  for(const beat of p.beats) {
    const n=order.get(beat.sceneId);
    assert.ok(Number.isInteger(n) && n>=previous,p.name+': invalid or out-of-order scene reference');
    assert.ok(beat.text?.trim(),p.name+': empty beat');
    if(beat.lon != null || beat.lat != null) assert.ok(validPoint([beat.lon,beat.lat]),p.name+': invalid point');
    previous=n;
  }
  if(p.postscript){
    assert.ok(p.postscript.text?.trim()&&p.postscript.sources?.length,p.name+': missing note or source');
  }
}
console.log(`PASS: ${scenes.length} ordered scenes, ${people.length} distinct characters, ${people.reduce((n,p)=>n+p.beats.length,0)} linked beats.`);
