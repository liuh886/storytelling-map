/* An isolated, synchronous role-play session. Story flags never alter the historical player. */
(function (host) {
  'use strict';
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const text = value => typeof value === 'string' && !!value.trim();
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const copy = value => JSON.parse(JSON.stringify(value));
  const invariant = (ok, where) => { if (!ok) throw new Error('PalaceStory: ' + where); };
  const structural = new Set(['id', 'set', 'next', 'ending', 'talkLimit', 'talks', 'choices', 'variants']);

  function gates(item, where) {
    for (const key of ['requires', 'excludes', 'set']) {
      if (own(item, key)) invariant(Array.isArray(item[key]) && item[key].every(text), where + '.' + key);
    }
    invariant(!(item.requires || []).some(flag => (item.excludes || []).includes(flag)), where + ': conflicting gates');
  }

  function variants(item, where) {
    if (!own(item, 'variants')) return;
    invariant(Array.isArray(item.variants), where + '.variants');
    item.variants.forEach((variant, i) => {
      const path = where + '.variants[' + i + ']';
      invariant(object(variant) && !Object.keys(variant).some(key => structural.has(key)), path);
      gates(variant, path);
    });
  }

  function validate(story) {
    invariant(object(story) && object(story.nodes) && text(story.start) && own(story.nodes, story.start), 'start');
    for (const [id, node] of Object.entries(story.nodes)) {
      invariant(text(id) && object(node) && text(node.title) && text(node.text), id + ': title/text');
      invariant(!own(node, 'ending') || typeof node.ending === 'boolean', id + '.ending');
      variants(node, id);
      for (const type of ['talks', 'choices']) {
        if (!own(node, type)) continue;
        invariant(Array.isArray(node[type]), id + '.' + type);
        const ids = new Set();
        for (const action of node[type]) {
          invariant(object(action) && text(action.id) && !ids.has(action.id), id + '.' + type + ': invalid or duplicate id');
          ids.add(action.id);
          const where = id + '.' + type + '.' + action.id;
          gates(action, where);
          variants(action, where);
          if (type === 'talks') invariant(text(action.name) && text(action.line), where + ': name/line');
          else {
            invariant(text(action.label) && text(action.effect), where + ': label/effect');
            invariant(text(action.next) && own(story.nodes, action.next), where + '.next');
          }
        }
      }
      if (own(node, 'talkLimit')) invariant(Number.isInteger(node.talkLimit) && node.talkLimit >= 0, id + '.talkLimit');
      invariant(node.ending ? !(node.talks || []).length && !(node.choices || []).length : !!(node.choices || []).length,
        id + ': non-terminal nodes need choices; endings cannot offer actions');
    }
    // This format is a finite branching drama, not a free-roaming graph.
    const stack = new Set(), visited = new Set();
    function visit(id) {
      invariant(!stack.has(id), id + ': cycle');
      if (visited.has(id)) return;
      stack.add(id);
      for (const choice of story.nodes[id].choices || []) visit(choice.next);
      stack.delete(id);
      visited.add(id);
    }
    visit(story.start);
    invariant(visited.size === Object.keys(story.nodes).length, 'unreachable node');
    return true;
  }

  function create(data) {
    validate(data);
    const story = copy(data);
    const flags = new Set(), heard = new Map(), history = [];
    let current = story.start;

    function matches(item) {
      return (item.requires || []).every(flag => flags.has(flag)) &&
        !(item.excludes || []).some(flag => flags.has(flag));
    }
    function resolve({ variants = [], ...base }) {
      const { requires, excludes, ...overrides } = variants.find(matches) || {};
      return { ...base, ...overrides };
    }
    function view() {
      const { talks = [], choices = [], ...metadata } = story.nodes[current];
      const node = { ...resolve(metadata), id: current };
      const available = node.talkLimit == null || heard.size < node.talkLimit;
      return copy({
        node, ending: !!node.ending, flags: [...flags], talked: [...heard.keys()], history,
        talks: talks.map(item => ({
          ...(heard.get(item.id) || resolve(item)), heard: heard.has(item.id),
          enabled: heard.has(item.id) || (available && matches(item))
        })),
        choices: choices.map(item => ({ ...resolve(item), enabled: matches(item) }))
      });
    }
    function act(type, id) {
      const action = view()[type].find(item => item.id === id);
      invariant(action && action.enabled, current + '.' + type + ': unavailable ' + id);
      if (type === 'talks') {
        if (heard.has(id)) return view();
        heard.set(id, action);
      } else {
        history.push({ node: current, id, label: action.label, effect: action.effect, talked: [...heard.keys()] });
        current = action.next;
        heard.clear();
      }
      for (const flag of action.set || []) flags.add(flag);
      return view();
    }
    function restart() {
      current = story.start;
      flags.clear();
      heard.clear();
      history.length = 0;
      return view();
    }
    return Object.freeze({ view, talk: id => act('talks', id), choose: id => act('choices', id), restart });
  }

  const api = Object.freeze({ create, validate });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.PalaceRuntime = api;
})(globalThis);
