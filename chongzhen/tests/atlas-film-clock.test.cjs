const test = require('node:test');
const assert = require('node:assert/strict');
const clock = require('../atlas-film-clock.js');
const timeline = require('../atlas-film-timeline.js').create({
  durationMs: 300000, shots: [{id:'a',kind:'map',atMs:0},{id:'b',kind:'closeup',atMs:2000}]
});
class Media extends EventTarget {
  paused = true; ended = false; currentTime = 0; duration = 300;
  emit(name) { this.dispatchEvent(new Event(name)); }
  async play() { this.paused = false; this.emit('playing'); }
  pause() { this.paused = true; this.emit('pause'); }
}
function setup(audio) {
  const queue = new Map(), frames = [], states = [];
  let t = 10000, i = 0;
  const api = clock.create({durationMs:timeline.durationMs, audio, now:()=>t,
    request(fn){queue.set(++i,fn);return i;},cancel(id){queue.delete(id);},
    onFrame(ms,opts){const f = [timeline.sample(ms),opts];frames.push(f);return f;},
    onState(active,state){states.push([active,state.status]);}
  });
  function advance(dt) {t+=dt; for (const [key,f] of [...queue]) {queue.delete(key); f(t);}}
  return {api,queue,frames,states,advance};
}
test('only absolute media time drives frames; waiting and pause go idle', async()=>{
  const audio = new Media(), {api,queue,frames,advance} = setup(audio);
  await api.play(); advance(77777); assert.equal(api.getState().ms,0);
  audio.currentTime = 2; advance(1);
  assert.equal(frames.at(-1)[0].shot.id,'b');
  audio.emit('waiting'); assert.equal(queue.size,0);
  audio.emit('playing'); audio.emit('playing'); assert.equal(queue.size,1);
  audio.currentTime = 2.5; api.pause(); assert.equal(api.getState().ms,2500);
  api.seek(125); assert.equal(audio.currentTime,0.125);
  assert.equal(queue.size,0); assert.equal(frames.at(-1)[0].shot.id,'a');
  api.destroy(); audio.emit('playing'); assert.equal(queue.size,0);
});
test('silent preview uses monotonic anchors, not number of ticks; hold end and replay',async()=>{
  const {api,advance,queue} = setup();
  assert.equal(api.getState().silent,true);
  await api.play(); advance(3500); api.pause(); advance(600);
  assert.equal(api.getState().ms,3500);
  await api.play(); api.seek(299000); advance(1010);
  assert.equal(api.getState().status,'ended'); assert.equal(queue.size,0);
  await api.play(); advance(17); assert.equal(api.getState().ms,17);
});
test('offline random access equals playback without altering playhead, including reduced mode',async()=>{
  const {api,frames} = setup();
  api.seek(2000); const live = frames.at(-1); api.seek(1000);
  assert.deepEqual(api.drawFrame(48,24),live); assert.equal(api.getState().ms,1000);
  api.setReducedMotion(true); assert.equal(api.drawFrame(48,24)[1].reducedMotion,true);
  assert.equal(clock.frameTime(8999,30,300000),8999000/30);
  assert.throws(()=>api.drawFrame(9000,30)); assert.throws(()=>api.seek(NaN));
  await api.play(); assert.throws(()=>api.drawFrame(0,30));
});
test('blocked or shortened source never fabricates completed playback',async()=>{
  const audio = new Media(), {api,queue} = setup(audio);
  audio.play=async()=>{throw Object.assign(new Error(),{name:'NotAllowedError'});};
  assert.equal(await api.play(),false); assert.equal(api.getState().status,'blocked');
  delete audio.play; await api.play(); audio.ended=true; audio.currentTime=21; audio.emit('ended');
  assert.equal(api.getState().status,'partial'); assert.equal(api.getState().ms,21000);
  assert.equal(queue.size,0);
});
test('late play promises cannot restart a paused or destroyed clock',async()=>{
  const audio = new Media(), {api,queue} = setup(audio);
  let resolve; audio.play=()=>new Promise(r=>resolve=r);
  const p=api.play(); api.pause(); resolve(); assert.equal(await p,false);
  const q=api.play(); api.destroy(); resolve(); assert.equal(await q,false); assert.equal(queue.size,0);
});
