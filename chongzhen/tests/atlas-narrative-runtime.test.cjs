'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const runtime = require('../atlas-narrative-runtime.js');

// Inject the scheduler, not a browser or the wall clock. A captured callback
// can still be invoked after clearTimeout to model an already queued task.
function fixture() {
  let now = 0, nextId = 0;
  const timers = new Map();
  const clock = {
    now: () => now,
    setTimeout(fn, delay) {
      const id = nextId++;
      timers.set(id, {fn, at:now + delay});
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    pending: () => timers.size,
    queued: () => timers.values().next().value.fn,
    elapseWithoutRunningTasks(ms) { now += ms; },
    fireEarly() {
      const [id,task] = timers.entries().next().value;
      timers.delete(id);
      task.fn();
    },
    tick(ms) {
      const end = now + ms;
      for (;;) {
        const task = Array.from(timers.entries()).find(([,t]) => t.at <= end);
        if (!task) break;
        timers.delete(task[0]);
        now = task[1].at;
        task[1].fn();
        assert.ok(timers.size <= 1, 'only one next cue may be armed');
      }
      now = end;
    }
  };
  return clock;
}
const script = () => [
  {id:'a', durationMs:700, caption:'opening', changes:[]},
  {id:'b', atMs:900, durationMs:1000, caption:'middle', changes:[{id:'marker'}]},
  {id:'c', atMs:1900, caption:'sealed', changes:[{id:'end'}]}
];

test('one timer, exact pause remainder, holds the last beat until a presenter acts', () => {
  const clock = fixture(), log = [];
  const r = runtime.create({clock, onChange:v => log.push([v.index,v.playing])});
  assert.equal(r.view().index, -1);
  assert.equal(r.load('scene',script()).playing, false);
  assert.equal(clock.pending(), 0);
  r.play();
  r.play();
  assert.equal(clock.pending(), 1);
  clock.tick(285);
  const stale = clock.queued();
  r.pause();
  assert.equal(clock.pending(), 0);
  clock.tick(3000);
  assert.equal(r.elapsedMs(),285);
  r.play();
  stale();
  clock.tick(614);
  assert.equal(r.view().index,0);
  assert.equal(r.elapsedMs(),899);
  clock.tick(1);
  assert.equal(r.view().beat.caption,'middle');
  assert.equal(r.elapsedMs(),900);
  clock.tick(100000);
  assert.equal(r.view().sceneId, 'scene');
  assert.equal(r.view().ended, true);
  assert.equal(r.elapsedMs(),1900);
  r.play();
  r.step();
  assert.equal(clock.pending(),0);
  assert.deepEqual(log,[[0,false],[0,true],[0,false],[0,true],[1,true],[2,false]]);
  assert.equal(r.replay().index,0);
  assert.equal(clock.pending(), 1);
});

test('manual step and seek pause; rewinding erases future changes from the published projection', () => {
  const clock = fixture(), r = runtime.create({clock});
  const beats = script();
  const first = r.load('theatre',beats,{autoplay:true});
  assert.deepEqual(first.played,[beats[0]]);
  assert.ok(!JSON.stringify(first).includes('sealed'));
  const entered = r.step();
  assert.equal(entered.playing, false);
  assert.equal(entered.index,1);
  assert.equal(clock.pending(),0);
  beats[1].changes[0].id = 'external edit';
  assert.equal(entered.beat.changes[0].id,'marker');
  assert.throws(()=>{entered.beat.changes[0].id = 'injection';},TypeError);
  assert.throws(()=>entered.played.push({}),TypeError);
  assert.equal(r.seek(2).ended, true);
  assert.ok(!JSON.stringify(r.step(-1)).includes('sealed'));
  assert.deepEqual(r.step(-10).played,first.played);
  assert.equal(r.elapsedMs(),0);
  r.play();
  assert.equal(r.seek(1).playing, false);
  clock.tick(5000);
  assert.equal(r.view().index,1);
  assert.equal(r.elapsedMs(),900);
});

test('old queued cue cannot change the new scene, paused replacement, or a destroyed clock', () => {
  const clock = fixture(), r = runtime.create({clock});
  r.load('first',script(),{autoplay:true});
  const previous = clock.queued();
  r.load('second',[{id:'x'},{id:'y'}],{autoplay:true});
  previous();
  assert.equal(r.view().index,0);
  assert.equal(clock.pending(),1);
  clock.tick(2999);
  assert.equal(r.view().beat.id, 'x');
  clock.tick(1);
  assert.equal(r.view().beat.id, 'y');
  r.replay();
  const queued = clock.queued();
  r.load('still',[{id:'stop'}],{autoplay:true});
  queued();
  assert.equal(r.view().sceneId,'still');
  assert.equal(r.view().playing,false);
  assert.equal(clock.pending(),0);
  r.load('closing',script(),{autoplay:true});
  const after = clock.queued();
  r.destroy();
  after();
  assert.equal(clock.pending(),0);
  assert.deepEqual(r.view().played,[]);
  assert.throws(()=>r.load('orphan',script()),/destroyed/);
});

test('reduced motion blocks autoplay and pauses in place, never fast-forwarding or auto-resuming', () => {
  const clock = fixture(), r = runtime.create({clock,reducedMotion:true});
  assert.equal(r.load('quiet',script(),{autoplay:true}).playing,false);
  r.play();
  r.replay();
  clock.tick(5000);
  assert.equal(r.view().beat.id,'a');
  assert.equal(r.step().beat.id,'b');
  assert.equal(r.setReducedMotion(false).playing,false);
  r.play();
  clock.tick(180);
  const pending = clock.queued();
  r.setReducedMotion(true);
  pending();
  assert.equal(r.elapsedMs(),1080);
  assert.equal(clock.pending(),0);
  assert.equal(r.setReducedMotion(false).playing,false);
  r.play();
  clock.tick(819);
  assert.equal(r.view().beat.id,'b');
  clock.tick(1);
  assert.equal(r.view().beat.id,'c');
});

test('invalid offsets, malformed beats and invalid seeks do not partially replace valid state', () => {
  const clock = fixture(), r = runtime.create({clock});
  r.load('kept',script(),{autoplay:true});
  for (const bad of [[],[null],[{atMs:1}],[{durationMs:-1}],[{}, {atMs:Infinity}],
    [{}, {atMs:2}, {atMs:2}],[{}, {atMs:2147483648}],Array(2)]) {
    assert.throws(()=>r.load('broken',bad));
  }
  assert.throws(()=>r.seek(3));
  assert.throws(()=>r.step(1.5));
  assert.deepEqual([r.view().sceneId,clock.pending()],['kept',1]);
  clock.tick(900);
  assert.equal(r.view().index,1);
});

test('an adapter may synchronously pause in onChange without leaking a timer', () => {
  const clock = fixture();
  const r = runtime.create({clock,onChange:view=>{
    if (view.index===1 && view.playing) r.pause();
  }});
  r.load('interrupt',[{durationMs:2},{durationMs:3},{}],{autoplay:true});
  clock.tick(20);
  assert.equal(r.view().playing,false);
  assert.equal(r.view().index,1);
  assert.equal(clock.pending(),0);
});

test('early wake-ups re-arm, exact-deadline pause leaves no jump until explicit resume', () => {
  const clock = fixture(), log = [];
  const r = runtime.create({clock,onChange:v=>log.push(v.index)});
  r.load('timing',script(),{autoplay:true});
  clock.elapseWithoutRunningTasks(899);
  clock.fireEarly();
  assert.equal(clock.pending(),1);
  assert.deepEqual(log,[0]);
  clock.elapseWithoutRunningTasks(1);
  const stale = clock.queued();
  r.pause();
  assert.equal(r.elapsedMs(),900);
  assert.equal(r.view().index,0);
  stale();
  assert.equal(r.view().index,0);
  r.play();
  assert.equal(clock.pending(),1);
  clock.tick(0);
  assert.equal(r.view().index,1);
  assert.equal(r.elapsedMs(),900);
  assert.equal(clock.pending(),1);
  const after = clock.queued();
  clock.elapseWithoutRunningTasks(5000);
  clock.fireEarly();
  after();
  assert.equal(r.view().index,2);
  assert.equal(clock.pending(),0);
});
