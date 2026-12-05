const assert=require('node:assert/strict');
const {compile}=require('../evidence/compile.cjs');
const catalog=require('../evidence/catalog.json');
const program=require('../programs/korea.json');
const terrain=require('../assets/terrain.json');
const result=compile(catalog,program,terrain);
assert.equal(result.beats.hongtaiji.claimId,'hongtaiji-meeting');
assert.ok(result.beats.hongtaiji.sources.some(s=>s.title.includes('清太宗')));
assert.notEqual(result.beats.hongtaiji.lon,result.beats.injo.lon);
assert.match(result.beats.sohyeon.evidenceTime,/不是到达日/);
function assertRejected(change,message){
 const data=structuredClone(catalog);change(data);
 assert.throws(()=>compile(data,program,terrain),message);
}
assertRejected(d=>{d.claims['hongtaiji-meeting'].status='pending'},/not approved/);
assertRejected(d=>{d.claims['hongtaiji-meeting'].year=1644},/does not match/);
assertRejected(d=>{d.claims['hongtaiji-meeting'].evidence=[]},/no evidence/);
assertRejected(d=>{d.places.samjeondo.lon=0},/outside stage/);
const unknown=structuredClone(catalog);
unknown.claims['hongtaiji-meeting'].place=null;
const safe=compile(unknown,program,terrain);
assert.equal(safe.beats.hongtaiji.lon,null);
assert.ok(safe.places.samjeondo,'context place can exist without a person marker');
console.log('evidence compilation assertions passed');
