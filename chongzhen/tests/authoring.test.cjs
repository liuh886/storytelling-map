const assert = require("node:assert/strict");
require("../authoring.js");
const {parseScript,buildCatalog,identify,createPreview} = globalThis.CHONGZHEN_AUTHORING;
const fixture={
  scenes:[
    {id:"first",year:1627,date:"1627年",title:"登基",center:[116.4,39.9],places:[{name:"北京",lon:116.4,lat:39.9}],routes:[]},
    {id:"later",year:1644,date:"1644年",title:"末幕",center:[116.4,39.9],places:[{name:"北京",lon:116.4,lat:39.9}],routes:[{label:"不可提前显示",side:"other",points:[[114,38],[116.4,39.9]]}]},
  ],
  people:[
    {id:"chongzhen",name:"崇祯",role:"皇帝",side:"ming",postscript:{text:"原作后记"},sources:[{title:"跨幕资料"}],projectOnly:true,beats:[
      {sceneId:"first",lon:116.4,lat:39.9,place:"北京",text:"登基",sources:[{title:"登基史料",url:"https://example.com/accession"}]},
      {sceneId:"later",lon:116.4,lat:39.9,place:"北京",text:"末日"}]},
  ],
};
const draft = parseScript("## 1627年｜首幕\n背景提到北京和崇祯。\n\n不拆幕。\n## 1630年｜回顾\n未知地名。");
assert.equal(draft.length,2);
assert.equal(draft[0].narration,"背景提到北京和崇祯。\n\n不拆幕。");
assert.equal(parseScript("一段\n\n二段").length,2);
assert.equal(parseScript("1181627年").at(0).year,null);
assert.equal(parseScript("1627年到1644年").at(0).year,null);
const identified = identify(draft[0].narration,buildCatalog(fixture));
assert.equal(identified.people[0].id,"chongzhen");
assert.equal(identified.places[0].name,"北京");
const initial=createPreview("草稿",draft,fixture);
assert.equal(initial.story.people.length,0);
assert.equal(initial.warnings.length,1);
assert.deepEqual(initial.story.scenes[0].center,[116.4,39.9]);
draft[0].referenceId="first";
const preview=createPreview("草稿",draft,fixture);
assert.equal(preview.story.people[0].beats[0].text,"登基");
assert.equal(preview.story.people[0].beats[1].lon,null);
assert.equal(preview.story.scenes[0].routes.length,0);
assert.ok(!JSON.stringify(preview).includes("末日"));
const rehearsal=createPreview("只试讲登基",[draft[0]],fixture);
const participant=rehearsal.story.people[0];
assert.deepEqual(Object.keys(participant).sort(),["beats","id","name","role","side"]);
assert.equal(participant.beats[0].sources[0].title,"登基史料");
assert.ok(!JSON.stringify(rehearsal).includes("原作后记"));
assert.ok(!JSON.stringify(rehearsal).includes("跨幕资料"));
assert.equal(fixture.people[0].postscript.text,"原作后记");
draft[0].referenceId="later";
assert.throws(()=>createPreview("草稿",draft,fixture),/年份与参考场景不一致/);
console.log("authoring test assertions passed");
