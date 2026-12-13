/* Editorial visibility, not authentication. Only the controller supplies the
   compiled scene and its trusted generated record. Imported JSON never supplies
   records. Opaque beat IDs, not historical dates or playback ms, bound a window. */
(function (host) {
  'use strict';
  const EMPTY = Object.freeze([]);
  const CLOSED = Object.freeze({visible: () => EMPTY});
  const text = value => typeof value === 'string' && !!value.trim();
  const fields = ['claimId','title','text','phase','evidenceTime','limit','certainty'];
  const citations = ['title','url','locator','supports'];
  function pick(item, keys) {
    if (!keys.every(k => text(item?.[k]))) return null;
    return Object.fromEntries(keys.map(k => [k,item[k]]));
  }

  function create(scene, record, windows = []) {
    if (scene?.authorship !== 'authored' || scene.support !== 'claim' ||
        !text(scene.id) || record?.sceneId !== scene.id ||
        !Array.isArray(scene.beats) || !scene.beats.length ||
        !Array.isArray(record.cards) || scene.claimCount !== record.cards.length ||
        !Array.isArray(windows) || !windows.length) return CLOSED;

    const id = scene.id, cards = new Map(), offsets = new Map();
    for (const card of record.cards) {
      const copy = pick(card,fields);
      if (!copy || card.sceneId !== id || cards.has(copy.claimId) ||
          !Array.isArray(card.sources) || !card.sources.length) return CLOSED;
      const sources = [];
      for (const citation of card.sources) {
        const source = pick(citation,citations);
        if (!source || !source.url.startsWith('https://')) return CLOSED;
        sources.push(Object.freeze(source));
      }
      // No geography, raw proof objects, or undeclared fields in the inspector.
      cards.set(copy.claimId,Object.freeze({...copy,sources:Object.freeze(sources)}));
    }
    for (const [i,beat] of scene.beats.entries()) {
      if (!text(beat?.id) || offsets.has(beat.id) || !Array.isArray(beat.claimIds) ||
          new Set(beat.claimIds).size !== beat.claimIds.length ||
          !beat.claimIds.every(key => cards.has(key))) return CLOSED;
      offsets.set(beat.id,i);
    }
    const rules = new Map();
    for (const row of windows) {
      if (!row || Object.keys(row).length !== 3 ||
          !['claimId','first','last'].every(k => Object.hasOwn(row,k))) return CLOSED;
      const {claimId,first,last} = row;
      const a = offsets.get(first), b = offsets.get(last);
      if (!cards.has(claimId) || rules.has(claimId) ||
          a === undefined || b === undefined || a > b) return CLOSED;
      rules.set(claimId, i => a <= i && i <= b);
    }

    // Intersect with *this beat's* explicit references. There is no cumulative
    // entitlement from having once seen a claim. Keep the gate off the RAF loop.
    const frames = scene.beats.map((beat,i) => Object.freeze(beat.claimIds
      .filter(key => rules.get(key)?.(i)).map(key => cards.get(key))));
    // The runtime snapshots each compiled beat through a JSON round-trip.
    const fingerprints = scene.beats.map(beat => JSON.stringify(beat));
    function visible(view) {
      const i = view?.index;
      if (view?.sceneId !== id || !Number.isInteger(i) || i < 0 || i >= frames.length ||
          view.count !== frames.length || !Array.isArray(view.played) ||
          view.played.length !== i + 1 || view.beat !== view.played[i]) return EMPTY;
      try {
        for (let n = 0; n <= i; n++) {
          if (JSON.stringify(view.played[n]) !== fingerprints[n]) return EMPTY;
        }
      } catch { return EMPTY; }
      return frames[i];
    }
    return Object.freeze({visible});
  }
  const api = Object.freeze({create});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.AtlasDirectorEvidence = api;
})(globalThis);
