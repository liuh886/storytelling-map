'use strict';
const assert = require('node:assert/strict');
const {create} = require('../palace-runtime.js');
const {derive, render, mountMini} = require('../roleplay-briefing.js');
require('../palace-story.js');
const story = globalThis.PalaceStory;

const game = create(story), endings = new Set(), plans = new Set();
function walk(path) {
  game.restart();
  for (const [type, id] of path) game[type](id);
  const view = game.view();
  for (const city of ['north', 'south']) {
    const board = derive(view,story,{city,clue:'notHeard',plan:'notAvailable'});
    assert.equal(board.report,story.map.states[view.node.mapState][city]);
    assert.deepEqual(board.clues.map(c=>c.id),view.talked);
    assert.deepEqual(board.trace,view.history.map(({label,effect})=>({label,effect})));
    for (const talk of view.talks) {
      const clue = board.clues.find(c=>c.id===talk.id);
      if (talk.heard) {
        assert.equal(clue.line,talk.line,'the actual variant, not the generic line');
        assert.equal(derive(view,story,{clue:talk.id}).witness.line,talk.line);
      } else assert.ok(!JSON.stringify(board).includes(talk.line),'unheard dialogue must not be revealed');
    }
    assert.deepEqual(board.options.map(o=>o.id),view.choices.filter(c=>c.enabled).map(c=>c.id));
    for (const choice of view.choices) {
      assert.ok(!JSON.stringify(board).includes(choice.effect),'no spoilers for proposals not yet enacted');
      if (choice.enabled) {
        plans.add(choice.id);
        const plan = choice.id;
        const north = derive(view,story,{city:'north',plan}).proposal;
        const south = derive(view,story,{city:'south',plan}).proposal;
        assert.equal(north.id,plan);
        assert.equal(south.id,plan);
        assert.notEqual(north.risk,south.risk);
      }
    }
  }
  assert.deepEqual(view,game.view(),'previewing does not consume time or change a flag');
  if (view.ending) endings.add(view.node.id);
  for (const t of view.talks) if (t.enabled && !t.heard) walk([...path,['talk',t.id]]);
  for (const c of view.choices) if (c.enabled) walk([...path,['choose',c.id]]);
}
walk([]);
const fallback = game.restart();
delete fallback.node.talkLimit;
fallback.node.mapState = 'notMapped';
assert.equal(derive(fallback,story).hint, '');
assert.equal(derive(fallback,story).report, story.map.states.debate.north);
assert.equal(derive(fallback,{map:{states:{}}}).report, '');
assert.equal(derive(fallback,{}).report, '');
assert.equal(plans.size,7);
assert.equal(endings.size,4);

// DOM contract: selecting a city, a known witness or a proposal must leave
// the real decision buttons, focus targets and historical stage untouched.
class El {
  children=[]; dataset={}; attributes={}; classList={add:()=>{}}; handlers={};
  setAttribute(k,v) {this.attributes[k]=v;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  addEventListener(type,fn){this.handlers[type]=fn;}
  click(){this.handlers.click();}
  all(){return [this,...this.children.flatMap(c=>c.all())];}
}
globalThis.document = {createElement:()=>new El(),createElementNS:()=>new El()};
const mini = new El(), panel = new El();
mountMini(mini,story);
assert.deepEqual(mini.all().filter(e=>e.dataset.action==='city').map(e=>e.dataset.id),['north','south']);
game.restart();
game.talk('debate');
game.choose('open');
game.talk('authority');
const state = game.talk('reply');
render(panel,state,story,{city:'south'});
const button = (k,v) => panel.all().find(e=>e.dataset[k]===v);
const text = cls => panel.all().find(e=>e.className===cls)?.textContent;
const north = button('city','north');
assert.ok(text('board-report').includes(story.map.states.debate.south));
assert.equal(button('plan','assume'),undefined);
button('plan','defer').click();
north.click();
assert.ok(text('board-report').includes(story.map.states.debate.north));
assert.equal(button('plan','defer').attributes['aria-pressed'],'true');
assert.equal(button('city','north'),north,'do not replace the focused button on updates');
button('clue','authority').click();
assert.ok(text('board-note').includes(state.talks[0].line));
assert.deepEqual(state,game.view());
const end = game.choose('commission');
render(panel,end,story,{city:'south'});
assert.ok(text('board-report').includes(story.map.states.heir.south));
assert.ok(panel.all().every(e=>!e.dataset.clue&&!e.dataset.plan));
assert.ok(end.history.every(h=>panel.all().some(e=>e.textContent===h.effect)));
console.log('PASS: all seven plans, four endings, two city lenses, no spoilers or implicit actions.');
