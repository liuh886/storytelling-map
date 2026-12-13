'use strict';
const assert = require('node:assert/strict');
const { create, validate } = require('../palace-runtime.js');

const sample = { start: 'gate', nodes: {
  gate: {
    title: '问', text: '问谁？', talkLimit: 1,
    talks: [
      { id: 'a', name: '甲', line: '先听甲', set: ['heard'], excludes: ['heard'],
        variants: [{ requires: ['heard'], line: '不应在重读时出现' }] },
      { id: 'b', name: '乙', line: '先听乙', set: ['other'] }
    ],
    choices: [
      { id: 'pledge', label: '准', requires: ['heard'], set: ['promise'], effect: '答应', next: 'return',
        variants: [{ requires: ['heard'], effect: '兑现所请' }] },
      { id: 'pass', label: '不准', effect: '搁置', next: 'return' }
    ]
  },
  return: {
    title: '答', text: '仍待答复', variants: [{ requires: ['promise'], text: '记得否？' }, { requires: ['heard'], text: '记着' }],
    talks: [{ id: 'a', name: '甲', line: '再问', variants: [{ requires: ['promise'], line: '上次您应过的' }] }],
    choices: [
      { id: 'hold', label: '缓', effect: '候', excludes: ['promise'], next: 'end' },
      { id: 'agree', label: '准', effect: '诺', next: 'end' }
    ]
  },
  end: { title: '终', text: '罢', ending: true }
} };
const story = structuredClone(sample);
const game = create(story), first = game.view();
story.nodes.gate.talks.length = 0;
assert.deepEqual(game.view(), first, 'isolate caller-owned story');
assert.throws(() => game.choose('pledge'), /unavailable/);
assert.throws(() => game.talk('x'), /unavailable/);
assert.deepEqual(game.view(), first, 'rejected actions cannot advance time');
const heard = game.talk('a');
assert.equal(heard.choices[0].enabled, true);
assert.equal(heard.talks[1].enabled, false);
assert.equal(heard.talks[0].heard, true);
assert.equal(heard.talks[0].line, '先听甲');
assert.deepEqual(game.talk('a'), heard, 'reread is free and line remains fixed');
assert.throws(() => game.talk('b'), /unavailable/);
const response = game.choose('pledge');
assert.deepEqual(response.history, [{node:'gate', id:'pledge', label:'准', effect:'兑现所请', talked:['a']}]);
assert.equal(response.node.text, '记得否？');
assert.equal(response.talks[0].line, '上次您应过的');
assert.deepEqual(response.talked, []);
assert.equal(response.talks[0].heard, false, 'talk IDs scoped to a node');
response.history[0].talked.push('b');
response.flags.pop();
response.choices[0].enabled = true;
assert.throws(() => game.choose('hold'), /unavailable/);
assert.deepEqual(game.view().history[0].talked, ['a'], 'mutating a snapshot cannot change the session');
assert.equal(game.choose('agree').ending, true);
assert.throws(() => game.choose('agree'), /unavailable/);
assert.deepEqual(game.restart(), first);
game.talk('b');
assert.throws(() => game.choose('pledge'), /unavailable/);
assert.equal(game.choose('pass').node.text, '仍待答复');
assert.equal(game.choose('hold').ending, true);
assert.deepEqual(create(sample).view(), first, 'sessions do not share decisions');
for (const invalidate of [
  data => { data.start = 'constructor'; },
  data => { data.nodes.gate.choices[0].next = 'unknown'; },
  data => { data.nodes.gate.talks[1].id = 'a'; },
  data => { data.nodes.gate.talkLimit = -1; },
  data => { data.nodes.gate.choices[0].requires = 'not-list'; },
  data => { data.nodes.gate.choices[0].excludes = ['heard']; },
  data => { data.nodes.return.variants[0].next = 'end'; },
  data => { data.nodes.end.ending = false; },
  data => { data.nodes.gate.ending = true; },
  data => { data.nodes.return.choices[0].next = 'gate'; },
  data => { data.nodes.lost = { ...data.nodes.end }; }
]) {
  const data = structuredClone(sample);
  invalidate(data);
  assert.throws(() => validate(data), /PalaceStory/);
}
console.log('PASS: palace conversations, limits, gated decisions, memory, replay, isolation and invalid stories.');
