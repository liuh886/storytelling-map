'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
function component(name){
 const listeners={};
 return {name,hidden:true,open:false,contentWindow:{},focused:false,
   addEventListener(type,fn){listeners[type]=fn},
   fire(type,props={}){return listeners[type]?.(props)},
   showModal(){this.open=true},
   close(){this.open=false;this.fire('close')},
   removeAttribute(key){delete this[key]},
   focus(){this.focused=true}};
}
const ids=['roleplayDialog','roleplayFrame','roleplayCallout','openRoleplay','openSceneRoleplay','closeRoleplay'];
const nodes=Object.fromEntries(ids.map(id=>[id,component(id)]));
const window=component('window'), classes=new Set();
window.location={protocol:'https:',origin:'https://example.com',href:'https://example.com/chongzhen/index.html'};
window.document={getElementById:id=>nodes[id],body:{classList:{add:key=>classes.add(key),remove:key=>classes.delete(key)}}};
vm.runInNewContext(fs.readFileSync(require.resolve('../roleplay-bridge.js'),'utf8'),{window,URL,URLSearchParams});
let resumes=0, intercepted=0;
const bridge=window.StoryMapRoleplay.mount(()=>{resumes++});
const {openRoleplay:top,openSceneRoleplay:link,roleplayFrame:frame,roleplayCallout:callout}=nodes;
link.hidden=false;
bridge.sync(true,'s01');
assert.equal(top.hidden,false);
assert.equal(callout.hidden,true);
bridge.sync(true,'s18','twoCapitals');
assert.equal(callout.hidden,false);
assert.equal(link.href,'roleplay.html?return=s18');
const click={button:0,currentTarget:link,preventDefault(){intercepted++}};
link.fire('click',{...click,altKey:true});
assert.equal(intercepted,0);
link.fire('click',click);
assert.equal(intercepted,1);
assert.equal(frame.src,'https://example.com/chongzhen/roleplay.html?return=s18&embedded=1');
assert.ok(classes.has('roleplay-open')&&bridge.isOpen());
const good={origin:window.location.origin,source:frame.contentWindow,data:'storymap-roleplay-close'};
window.fire('message',{...good,source:{}});
window.fire('message',{...good,origin:'https://different.example'});
assert.ok(bridge.isOpen());
window.fire('message',good);
assert.equal(bridge.isOpen(),false);
assert.equal(frame.src,undefined);
assert.equal(resumes,1);
assert.equal(link.focused,true);
assert.ok(!classes.has('roleplay-open'));
bridge.sync(false,'s18','twoCapitals');
assert.ok(top.hidden&&callout.hidden);
console.log('PASS: contextual bridge, bounded same-origin return, focus restoration and preview exclusion.');
