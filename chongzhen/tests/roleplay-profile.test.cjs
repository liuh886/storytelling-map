'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const profile = require('../roleplay-profile.js');
const runtime = require('../palace-runtime.js');
require('../palace-story.js');
const story = globalThis.PalaceStory;
function memory() {
  const items = new Map();
  return {
    getItem(key) { return items.get(key) ?? null; },
    setItem(key, value) { items.set(key, value); },
    raw() { return items.values().next().value; },
    replace(value) { items.set(items.keys().next().value, value); }
  };
}

test('first visit, settings, re-heard voice, script-derived transcript and restart', () => {
  const storage = memory();
  const first = profile.create(story, storage);
  assert.equal(first.hasSave, false);
  assert.deepEqual(first.prefs, {sound:false, staticMode:false});
  first.setPrefs({staticMode:true});
  first.setPrefs({sound:true, unrelated:'never save'});
  const {game} = first.restore();
  game.talk('memorial');
  game.talk('son');
  const view = game.talk('memorial');
  first.save(view, view.talks.find(t => t.id === 'memorial'));
  const second = profile.create(story, storage);
  assert.deepEqual(second.prefs, {sound:true, staticMode:true});
  assert.equal(second.hasSave, true);
  const resumed = second.restore();
  assert.equal(resumed.speaking.name, '李邦华');
  assert.deepEqual(resumed.transcript[0].lines.map(t => t.id), ['memorial','son']);
  second.save(resumed.game.choose('listen'));
  const draft = profile.create(story, storage).restore();
  assert.equal(draft.speaking, null);
  assert.equal(draft.transcript.length, 1);
  assert.deepEqual(draft.transcript[0].decision, draft.game.view().history[0]);
  const reply = draft.game.talk('reply');
  second.save(reply);
  assert.equal(second.restore().transcript[1].lines[0].line, reply.talks.find(t => t.id === 'reply').line);
  second.save(draft.game.choose('remain'));
  assert.equal(profile.create(story, storage).restore().game.view().ending, true);
  assert.doesNotMatch(storage.raw(), /never save|李邦华|皇太子|flags|title|text|effect/);
  second.save(draft.game.restart());
  const after = profile.create(story, storage);
  assert.equal(after.hasSave, false);
  assert.deepEqual(after.endings, ['stay']);
  assert.deepEqual(after.prefs, second.prefs);
  assert.equal(profile.create({...story, id:'other'}, storage).journal.length, 0);
});

test('every legal path round-trips; distinct texts retained even for the same seal', () => {
  const storage = memory();
  const keeper = profile.create(story, storage);
  const reached = new Set(), variants = new Set();
  function walk(actions) {
    const game = runtime.create(story);
    for (const [type, id] of actions) game[type](id);
    const view = game.view();
    keeper.save(view);
    const restored = keeper.restore();
    assert.deepEqual(restored.game.view(), view);
    assert.deepEqual(restored.transcript.flatMap(t => t.decision || []), view.history);
    if (view.ending) {
      reached.add(view.node.id);
      variants.add(view.node.text);
      return;
    }
    for (const talk of view.talks) {
      if (talk.enabled && !talk.heard) walk([...actions, ['talk', talk.id]]);
    }
    for (const choice of view.choices) {
      if (choice.enabled) walk([...actions, ['choose', choice.id]]);
    }
  }
  walk([]);
  const archive = profile.create(story, storage);
  assert.ok(reached.size >= 4 && variants.size > reached.size);
  assert.deepEqual(new Set(archive.endings), reached);
  assert.equal(archive.journal.length, variants.size);
  assert.deepEqual(new Set(archive.journal.map(j => j.text)), variants);
  const last = archive.restore().game.view();
  assert.equal(archive.journal[0].text, last.node.text);
  archive.journal[0].history.length = 0;
  assert.deepEqual(archive.journal[0].history, last.history);
});

test('no fabricated unlocks or impossible transcript from malformed, stale or forged data', () => {
  const storage = memory();
  const p = profile.create(story, storage);
  const {game} = p.restore();
  game.talk('son');
  game.choose('listen');
  p.save(game.choose('remain'));
  const data = JSON.parse(storage.raw());
  for (const raw of ['{', 'null', 'x'.repeat(65537), JSON.stringify({...data, version:99}),
    JSON.stringify({...data, story:'wrong'})]) {
    storage.replace(raw);
    const safe = profile.create(story, storage);
    assert.equal(safe.hasSave, false);
    assert.deepEqual(safe.journal, []);
  }
  for (const invalid of [
    {flags:['scope','answer'], ending:true},
    {turns:[['stay', [], null]], voice:null},
    {turns:[['lamp',['son','son'],null]], voice:'son'},
    {turns:[['lamp',['son'],null]], voice:'debate'},
    {turns:[['lamp',['son','debate','memorial'],null]], voice:null},
    {turns:[['lamp',['son'],'listen'],['draft',[],'commission'],['regent',[],null]], voice:null},
    {turns:[null]}, {turns:[['lamp',{},null]]}
  ]) {
    storage.replace(JSON.stringify({...data, slot:invalid, pages:[invalid]}));
    const safe = profile.create(story, storage);
    assert.equal(safe.hasSave, false);
    assert.deepEqual(safe.endings, []);
    assert.equal(safe.restore().game.view().node.id, story.start);
    storage.replace(JSON.stringify({...data, slot:invalid}));
    assert.deepEqual(profile.create(story, storage).endings, ['stay']);
  }
});

test('storage disabled or over quota leaves an in-memory playable session', () => {
  const blocked = () => { throw Error('blocked'); };
  for (const storage of [null, {getItem:blocked}, {getItem:() => null, setItem:blocked}]) {
    const p = profile.create(story, storage);
    p.setPrefs({sound:true});
    const {game} = p.restore();
    assert.equal(p.save(game.talk('son')), false);
    assert.equal(p.persistent, false);
    assert.equal(p.prefs.sound, true);
    assert.equal(p.restore().speaking.name, '皇太子');
  }
});

test('a stale tab can adjust settings or play without erasing another tab’s endings', () => {
  const storage = memory();
  const a = profile.create(story, storage), b = profile.create(story, storage);
  const first = a.restore().game, second = b.restore().game;
  a.setPrefs({sound:true});
  first.talk('memorial');
  first.choose('seal');
  first.talk('authority');
  first.talk('reply');
  a.save(first.choose('commission'));
  b.setPrefs({staticMode:true});
  const afterSettings = profile.create(story, storage);
  assert.deepEqual(afterSettings.prefs, {sound:true, staticMode:true});
  assert.deepEqual(afterSettings.endings, ['regent']);
  assert.deepEqual(afterSettings.restore().game.view(), first.view());
  assert.equal(b.hasSave, false); // no unrequested switch of the in-flight player
  second.talk('son');
  second.choose('listen');
  b.save(second.choose('remain'));
  a.setPrefs({sound:false});
  const afterPlay = profile.create(story, storage);
  assert.deepEqual(afterPlay.endings, ['stay', 'regent']);
  assert.deepEqual(afterPlay.restore().game.view(), second.view());
  assert.deepEqual(afterPlay.prefs, {sound:false, staticMode:true});
  a.save(first.restart());
  b.setPrefs({staticMode:false});
  assert.equal(profile.create(story, storage).hasSave, false);
  assert.deepEqual(profile.create(story, storage).endings, ['stay', 'regent']);
});
