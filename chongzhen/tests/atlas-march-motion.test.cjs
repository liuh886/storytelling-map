'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../atlas-march-motion.js');
const route = [[0, 0], [1, 0], [1, 0], [1, 9]];
const { sample } = create(route, { startMs: 100, durationMs: 200 });

test('clock boundaries, retained trail and deterministic rewind', () => {
  assert.deepEqual(sample(99), { phase: 'hidden', progress: 0, head: null, trail: [] });
  assert.deepEqual(sample(100).trail, [[0, 0]]);
  const first = sample(150);
  assert.equal(first.progress, 0.15625);
  assert.deepEqual(first.head, [1, 0.5625]);
  const half = sample(200);
  assert.deepEqual(half.trail, [[0, 0], [1, 0], [1, 4]]);
  assert.equal(half.head, half.trail.at(-1));
  assert.deepEqual(sample(300), { phase: 'hold', progress: 1, head: [1, 9],
    trail: [[0, 0], [1, 0], [1, 9]] });
  assert.deepEqual(sample(9000), sample(300));
  assert.deepEqual(sample(150), first);
});

test('reduced motion is static only once the cue begins', () => {
  const reduced = { reducedMotion: true };
  assert.deepEqual(sample(99, reduced), sample(99));
  assert.deepEqual(sample(100, reduced).trail, [[0, 0]]);
  assert.deepEqual(sample(150, reduced), sample(299.99, reduced));
  assert.deepEqual(sample(300, reduced), sample(300));
});

test('no repeated vertices at exact turns; source and frames are isolated', () => {
  const input = [[0, 0], [3, 4], [3, 9]];
  const motion = create(input, { durationMs: 10 });
  input[1][0] = 42;
  const mid = motion.sample(5);
  assert.deepEqual(mid.trail, [[0, 0], [3, 4]]);
  assert.throws(() => { mid.head[0] = 77; }, TypeError);
  assert.throws(() => mid.trail.pop(), TypeError);
});

test('reject invalid geometry and clock values', () => {
  for (const bad of [[], [[0, 0], [0, 0]], [[0, 0], [NaN, 1]], [[0, 0], [1, Infinity]]]) {
    assert.throws(() => create(bad, { durationMs: 1 }));
  }
  for (const durationMs of [0, -1, NaN, Infinity]) {
    assert.throws(() => create(route, { durationMs }), RangeError);
  }
  assert.throws(() => sample(NaN), TypeError);
});
