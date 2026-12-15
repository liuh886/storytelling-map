const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../atlas-film-timeline.js');
const shots = [
  { id: 'a', atMs: 0, kind: 'chapter' },
  { id: 'b', atMs: 1500, kind: 'map' },
  { id: 'c', atMs: 300000, kind: 'closeup' }
];
const cues = [
  { id: 'one', atMs: 500, endMs: 1600 },
  { id: 'two', atMs: 1600, endMs: 2400 },
  { id: 'three', atMs: 300000, endMs: 320000 }
];
const act = { durationMs: 320000, shots, cues };
test('exact cuts, independent subtitle windows, silence and terminal hold', () => {
  const { sample } = create(act);
  assert.deepEqual(sample(-1), sample(0));
  assert.equal(sample(499.99).cue, null);
  assert.equal(sample(500).cue.id, 'one');
  assert.equal(sample(1499.999).shot.id, 'a');
  assert.equal(sample(1500).shot.id, 'b');
  assert.equal(sample(1500).progress, 0);
  assert.equal(sample(1500).cue.id, 'one');
  assert.equal(sample(1600).cue.id, 'two');
  assert.equal(sample(2400).cue, null);
  assert.equal(sample(300000).shot.id, 'c');
  assert.equal(sample(310000).progress, .5);
  assert.equal(sample(319999.999).ended, false);
  const last = sample(320000);
  assert.deepEqual(last, sample(400000));
  assert.equal(last.shot.id, 'c');
  assert.equal(last.progress, 1);
  assert.equal(last.ended, true);
  assert.equal(last.cue, null);
});
test('seeking has no history; input and samples are isolated', () => {
  const path = [[1,2]];
  const { sample } = create({ durationMs: 2, shots: [{ ...shots[0], path }] });
  const first = sample(.25);
  path[0][0] = 9;
  assert.equal(first.shot.path[0][0], 1);
  assert.ok(Object.isFrozen(first.shot.path[0]));
  sample(2);
  assert.deepEqual(sample(.25), first);
  assert.equal(first.cue, null);
  for (const bad of [NaN, Infinity, '1', null]) assert.throws(() => sample(bad));
});
test('invalid tracks fail before playback', () => {
  for (const overrides of [
    { durationMs: Infinity }, { durationMs: 0 }, { shots: [] },
    { shots: shots.slice(1) }, { shots: [shots[0], shots[2], shots[1]] },
    { shots: [{ ...shots[0], endMs: 1 }] }, { shots: [{ ...shots[0], kind: 'other' }] },
    { shots: [shots[0], { ...shots[1], atMs: 0 }] },
    { shots: [shots[0], { ...shots[1], id: 'a' }] },
    { cues: [{ ...cues[0], endMs: 500 }] }, { cues: [{ ...cues[0], atMs: NaN }] },
    { cues: [{ ...cues[0], endMs: 320001 }] }, { cues: [cues[0], { ...cues[1], atMs: 1599 }] }
  ]) assert.throws(() => create({ ...act, ...overrides }));
});
