/* Editorial evidence → static map inputs. No network, browser inference or package deps. */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const catalog=require('./catalog.json');
const terrain=require('../assets/terrain.json');
const programDir=path.join(__dirname,'../programs');

function compile(catalog,program,{bounds}) {
  assert.equal(catalog.schemaVersion,1);
  assert.equal(program.schemaVersion,1);
  assert.match(program.sceneId,/^s\d{2}[a-z]?$/);
  assert.ok(Number.isInteger(program.year));
  const beats=Object.create(null), places=Object.create(null), allSources=new Map(), cards=[], hubs=[];
  const validDay=t=>/^\d{4}-\d\d-\d\d$/.test(t);
  for(const id of program.contextPlaces){
    assert.ok(Object.hasOwn(catalog.places,id)&&!Object.hasOwn(places,id),'unknown or duplicate context place');
    const {label,lon,lat,precision,limit}=catalog.places[id];
    assert.ok(['area','city','site'].includes(precision)&&limit&&label,'missing geographic precision');
    assert.ok(Number.isFinite(lon)&&lon>=bounds.west&&lon<=bounds.east&&Number.isFinite(lat)&&lat>=bounds.south&&lat<=bounds.north,'point outside stage');
    places[id]={name:label,lon,lat};
  }
  const seen=new Set();
  for(const binding of program.beats){
    assert.match(binding.claim,/^[a-z][a-z0-9_-]*$/);
    assert.ok(Object.hasOwn(catalog.claims,binding.claim)&&!seen.has(binding.claim),'unknown or duplicate claim '+binding.claim);
    seen.add(binding.claim);
    const claim=catalog.claims[binding.claim];
    assert.equal(claim.status,'approved','claim not approved: '+binding.claim);
    assert.equal(claim.year,program.year,'claim does not match scene year');
    assert.ok(claim.review?.by&&validDay(claim.review.on)&&claim.review.finding,'missing editorial review');
    assert.ok(claim.time?.calendar&&claim.time?.label&&claim.text&&binding.phase,'missing time/claim/phase');
    assert.match(claim.subject,/^[a-z][a-z0-9_-]*$/);
    const view=binding.view??'person';
    assert.ok(['person','card','hub'].includes(view),'unknown visual type');
    assert.ok(claim.evidence?.length,'claim has no evidence');
    const sources=claim.evidence.map(({source,supports})=>{
      assert.ok(Object.hasOwn(catalog.sources,source)&&supports,'missing source or support note');
      const doc=catalog.sources[source];
      assert.ok(doc.title&&doc.kind&&doc.locator&&doc.workGroup&&validDay(doc.checkedOn));
      assert.equal(new URL(doc.url).protocol,'https:');
      const link={title:doc.title,url:doc.url,locator:doc.locator};
      allSources.set(source,link);
      return {...link,supports};
    });
    let lon=null, lat=null, place='', certainty='未核定位置';
    if(claim.place!==null){
      assert.ok(Object.hasOwn(places,claim.place),'claim references an undeclared place');
      ({lon,lat,label:place,limit:certainty}=catalog.places[claim.place]);
    }
    const record={sceneId:program.sceneId,lon,lat,place,text:claim.text,phase:binding.phase,
      certainty:binding.phase+' · '+certainty,sources,claimId:binding.claim,evidenceTime:claim.time.label};
    cards.push({...record,title:claim.title||place||binding.claim,limit:certainty});
    if(view==='person'){
      assert.ok(!Object.hasOwn(beats,claim.subject),'duplicate subject in this program');
      assert.ok(!binding.side||['ming','jin','qing','shun','joseon'].includes(binding.side),'unknown side');
      beats[claim.subject]=binding.side?{...record,side:binding.side}:record;
    }else if(view==='hub'){
      assert.equal(catalog.places[claim.place]?.precision,'city','a political hub needs a city, not a boundary');
      assert.ok(['ming','jin','qing','shun','joseon'].includes(binding.side)&&binding.label,'missing hub side or label');
      hubs.push({kind:'city',name:binding.label,side:binding.side,lon,lat,claimId:binding.claim});
    }
  }
  let moment;
  if(program.moment!==undefined){
    const {claim,changeAtMs,before,after}=program.moment;
    const hub=hubs.find(h=>h.claimId===claim);
    assert.ok(hub,'moment must cite a reviewed city marker in this scene');
    assert.ok(Number.isInteger(changeAtMs)&&changeAtMs>=500&&changeAtMs<=4000,'invalid moment timing');
    assert.ok(['ming','jin','qing','shun','joseon'].includes(before?.side)&&before.side!==hub.side,'invalid prior city state');
    const short=value=>typeof value==='string'&&value.trim()&&value.length<=36;
    assert.ok(short(before.label)&&short(before.caption)&&short(after?.caption)&&
      typeof before.summary==='string'&&before.summary.trim()&&before.summary.length<=150,'invalid moment captions or summary');
    moment={claimId:claim,changeAtMs,before,after:{side:hub.side,label:hub.name,caption:after.caption}};
  }
  return {sceneId:program.sceneId,year:program.year,places,beats,cards,hubs,sources:[...allSources.values()],...(moment?{moment}:{})};
}

function compileAll(catalog,programs,terrain){
  const byScene=Object.create(null);
  for(const program of programs){
    assert.ok(!Object.hasOwn(byScene,program.sceneId),'duplicate scene program');
    byScene[program.sceneId]=compile(catalog,program,terrain);
  }
  return byScene;
}

if(require.main===module){
  const programs=fs.readdirSync(programDir).filter(f=>f.endsWith('.json')).sort()
    .map(f=>JSON.parse(fs.readFileSync(path.join(programDir,f),'utf8')));
  const out=path.join(__dirname,'generated-scenes.js');
  const compiled='/* Generated by node chongzhen/evidence/compile.cjs. Edit source data, not this file. */\nwindow.STORYMAP_EVIDENCE = '+JSON.stringify(compileAll(catalog,programs,terrain),null,2)+';\n';
  if(process.argv.includes('--check'))assert.equal(fs.readFileSync(out,'utf8'),compiled,'compiled map output is stale');
  else fs.writeFileSync(out,compiled);
}
module.exports={compile,compileAll};
