'use strict';
// Exercise the same classic-script globals as the page, not a second model of the rules.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({});
for (const file of ['palace-runtime.js', 'palace-story.js']) {
  vm.runInContext(fs.readFileSync(require.resolve('../' + file), 'utf8'), ctx, {filename:file});
}
const { PalaceRuntime, PalaceStory } = ctx;
const seals = new Set();
for (const node of Object.values(PalaceStory.nodes)) {
  assert.ok(['lantern','dawn','after'].includes(node.art), 'scene art must be known');
  if (node.ending) {
    assert.equal(node.art,'after');
    assert.match(node.seal,/^\p{Script=Han}{4}$/u);
    assert.ok(!seals.has(node.seal),'each ending gets a distinct seal');
    seals.add(node.seal);
  }
  const state = PalaceStory.map.states[node.mapState];
  assert.ok(state?.north && state?.south, 'both cities need a scenario note: '+node.title);
}
const game = PalaceRuntime.create(PalaceStory);
const reached = new Set(), possible = new Set(), outcomes = new Map(), variants = new Set();
let complete = 0;
function walk(path) {
  // Start each branch cleanly, including dialogue budgets and persistent flags.
  let view = game.restart();
  for (const [action, id] of path) view = game[action](id);
  const id = view.node.id;
  reached.add(id);
  if (view.ending) {
    assert.equal(view.history.length, 2);
    assert.equal(view.choices.length + view.talks.length, 0);
    outcomes.set(id, (outcomes.get(id) || 0) + 1);
    variants.add(view.node.text);
    complete++;
    return;
  }
  assert.ok(view.talked.length <= view.node.talkLimit);
  const actions = [];
  for (const talk of view.talks) {
    if (talk.heard) {
      assert.deepEqual(game.talk(talk.id), view);
    } else if (talk.enabled) {
      actions.push(['talk', talk.id]);
    } else {
      assert.throws(() => game.talk(talk.id), /unavailable/);
    }
  }
  for (const choice of view.choices) {
    if (choice.enabled) {
      possible.add(id + ':' + choice.id);
      actions.push(['choose', choice.id]);
    } else {
      assert.ok(choice.locked);
      assert.throws(() => game.choose(choice.id), /unavailable/);
    }
  }
  assert.deepEqual(game.view(), view);
  assert.ok(actions.length > 0, 'dead end: ' + JSON.stringify(path));
  for (const next of actions) walk(path.concat([next]));
}
walk([]);
assert.equal(reached.size, Object.keys(PalaceStory.nodes).length);
assert.equal(possible.size, Object.values(PalaceStory.nodes).reduce((n, node) => n + (node.choices || []).length, 0));
assert.equal(outcomes.size, 4);
assert.ok(variants.size > outcomes.size, 'earlier actions should change the same ending');
console.log('PASS: ' + complete + ' complete ordered plays; ' + possible.size +
  ' decisions, ' + outcomes.size + ' outcomes, ' + variants.size + ' final texts.', Object.fromEntries(outcomes));
