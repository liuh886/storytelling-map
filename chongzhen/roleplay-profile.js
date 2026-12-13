/* One slot per drama, shared by the atlas iframe and the standalone player.
   Only action IDs and two settings are persisted. Even a local save must earn
   its flags, dialogue variants and endings again through the real runtime. */
(function (host) {
  'use strict';
  const runtime = typeof module === 'object' && module.exports
    ? require('./palace-runtime.js') : host.PalaceRuntime;
  const VERSION = 1;
  const MAX_BYTES = 65536;
  const MAX_PAGES = 24;
  const preferences = value => ({
    sound: value?.sound === true,
    staticMode: value?.staticMode === true
  });

  function create(story, storage) {
    const key = 'storymap:palace:' + story.id + ':v' + VERSION;
    const nodeCount = Object.keys(story.nodes).length;
    const pages = [];
    let slot = null, prefs = preferences(), persistent = false;

    // Turns are (node, ordered first hearings, decision). Last turn is open.
    function pack(view, speaking) {
      const turns = view.history.map(h => [h.node, h.talked.slice(), h.id]);
      turns.push([view.node.id, view.talked.slice(), null]);
      const active = speaking?.id ?? speaking;
      return {turns, voice:view.talked.includes(active) ? active : view.talked.at(-1) ?? null};
    }

    function replay(run) {
      const game = runtime.create(story);
      const transcript = [];
      let view = game.view();
      if (!run) return {game, transcript, speaking:null};
      const {turns, voice} = run;
      if (!Array.isArray(turns) || !turns.length || turns.length > nodeCount) return null;
      for (const [i, turn] of turns.entries()) {
        if (!Array.isArray(turn) || turn.length !== 3) return null;
        const [id, heard, choice] = turn;
        if (id !== view.node.id || !Array.isArray(heard) || heard.length > view.talks.length) return null;
        const entry = {title:view.node.title, lines:[]};
        for (const who of heard) {
          if (!view.talks.some(t => t.id === who && t.enabled && !t.heard)) return null;
          view = game.talk(who);
          entry.lines.push(view.talks.find(t => t.id === who));
        }
        if (i < turns.length - 1) {
          if (!view.choices.some(c => c.id === choice && c.enabled)) return null;
          view = game.choose(choice);
          entry.decision = view.history.at(-1);
        } else if (choice !== null) return null;
        if (entry.decision || entry.lines.length) transcript.push(entry);
      }
      const speaking = view.talks.find(t => t.heard && t.id === voice) || null;
      if (voice !== null && !speaking) return null;
      return {game, transcript, speaking};
    }

    function remember(run, view) {
      const {id, title, seal, text} = view.node;
      const index = pages.findIndex(p => p.summary.id === id && p.summary.text === text);
      if (index >= 0) pages.splice(index, 1);
      pages.unshift({run, summary:{id, title, seal, text, history:view.history}});
      if (pages.length > MAX_PAGES) pages.pop();
    }

    function hydrate(run, isSlot) {
      if (!run) return;
      const restored = replay(run);
      if (!restored) return;
      const view = restored.game.view();
      // Repack rather than carrying unknown fields forward on the next write.
      const clean = pack(view, restored.speaking);
      if (isSlot && (view.history.length || view.talked.length)) slot = clean;
      if (view.ending) remember(clean, view);
    }

    let raw;
    try {
      if (storage === undefined) storage = host.localStorage;
      raw = storage.getItem(key);
      persistent = true;
    } catch { storage = null; } // sandboxed frame / blocked storage
    if (raw && raw.length <= MAX_BYTES) {
      try {
        const data = JSON.parse(raw);
        if (data?.version === VERSION && data.story === story.id) {
          prefs = preferences(data.prefs);
          if (Array.isArray(data.pages)) {
            for (const page of data.pages.slice(0, MAX_PAGES).reverse()) hydrate(page, false);
          }
          hydrate(data.slot, true);
        }
      } catch { /* Broken JSON is not a reason to prevent play. */ }
    }

    function persist() {
      try {
        if (!storage) return false;
        storage.setItem(key, JSON.stringify({
          version:VERSION, story:story.id, prefs, slot, pages:pages.map(p => p.run)
        }));
        persistent = true;
      } catch { persistent = false; } // quota or access revoked; retain in-memory progress
      return persistent;
    }

    return Object.freeze({
      get persistent() { return persistent; },
      get hasSave() { return !!slot; },
      get prefs() { return {...prefs}; },
      get endings() { return [...new Set(pages.map(p => p.summary.id))]; },
      get journal() { return JSON.parse(JSON.stringify(pages.map(p => p.summary))); },
      setPrefs(patch) {
        prefs = preferences({...prefs, ...patch});
        return persist();
      },
      restore() { return replay(slot); },
      save(view, speaking) {
        slot = view.history.length || view.talked.length ? pack(view, speaking) : null;
        if (view.ending) remember(slot, view);
        return persist();
      }
    });
  }
  const api = Object.freeze({create});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.PalaceProfile = api;
})(globalThis);
