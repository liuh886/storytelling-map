/* Sound and light only. A cue has no authority to advance the play.
   No audio context, samples, animation frame loop or timer on startup. */
(() => {
  'use strict';
  const doc = document;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let context, paper, layer, audible = false;
  const voices = new Set();
  const themes = {
    regent: [293.66, 440, 587.33],
    journey: [293.66, 392, 329.63],
    stay: [293.66, 220, 146.83],
    wait: [293.66, 329.63, 220]
  };

  function clearLight() {
    layer?.remove();
    layer = null;
  }
  function light(cue) {
    clearLight();
    if (!['opening','decision','ending'].includes(cue) ||
        doc.body.hasAttribute('data-static') || reduce?.matches || doc.hidden) return;
    layer = doc.createElement('div');
    layer.className = 'cinema-light cinema-' + cue;
    layer.setAttribute('aria-hidden','true');
    // The wrapper outlives its children by one beat. Discard its compositing layer at rest.
    layer.addEventListener('animationend', event => {
      if (event.target === layer && !event.pseudoElement) clearLight();
    });
    doc.body.append(layer);
  }
  reduce?.addEventListener?.('change', clearLight);

  function cut() {
    for (const node of voices) {
      node.disconnect();
      try { node.stop(); } catch { /* already stopped */ }
    }
    voices.clear();
  }
  function silence() {
    clearLight();
    cut();
    if (context && context.state !== 'closed') context.suspend().catch(() => {});
  }
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) silence(); });
  window.addEventListener('blur', silence);
  window.addEventListener('pagehide', silence);

  // Call synchronously from a deliberate gesture, never during preference hydration.
  function setSound(enabled) {
    audible = false;
    if (!enabled) { silence(); return false; }
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio || doc.hidden) return false;
    try {
      if (!context || context.state === 'closed') {
        context = new Audio();
        paper = null;
      }
      if (context.state !== 'running') context.resume().catch(() => {});
      return (audible = true);
    } catch { return false; }
  }

  // Every source has an explicit end time. Later gestures replace the previous phrase,
  // so rapidly paging through the story never stacks a backlog of delayed sounds.
  function note(source, start, duration, peak, attack, filter) {
    const env = context.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(peak, start + attack);
    env.gain.exponentialRampToValueAtTime(.00001, start + duration);
    if (filter) { source.connect(filter); filter.connect(env); }
    else source.connect(env);
    env.connect(context.destination);
    voices.add(source);
    source.onended = () => {
      voices.delete(source);
      source.disconnect();
      filter?.disconnect();
      env.disconnect();
      if (!voices.size && context.state === 'running') context.suspend().catch(() => {});
    };
    source.start(start);
    source.stop(start + duration);
  }
  function tone(freq, at, length, volume, end = freq) {
    const osc = context.createOscillator();
    osc.frequency.setValueAtTime(freq, at);
    if (end !== freq) osc.frequency.exponentialRampToValueAtTime(end, at + length * .4);
    note(osc, at, length, volume, .006);
  }
  function pluck(freq, at, length, strength = 1) {
    // A lightly inharmonic string, with a brighter, faster-decaying attack.
    tone(freq * 1.009, at, length, .093 * strength, freq);
    tone(freq * 2.003, at, length * .55, .039 * strength);
    tone(freq * 3.009, at, length * .26, .018 * strength);
  }
  function rustle(at, frequency, volume) {
    if (!paper) {
      paper = context.createBuffer(1, Math.ceil(context.sampleRate * .25), context.sampleRate);
      const samples = paper.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const sound = context.createBufferSource(), filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(frequency, at);
    filter.frequency.exponentialRampToValueAtTime(frequency * .45, at + .18);
    sound.buffer = paper;
    note(sound, at, .22, volume, .025, filter);
  }

  function play(cue, person) {
    light(cue);
    if (!audible || doc.hidden || !context) return;
    try {
      cut();
      // Queue resume even if a previous idle suspend request is still in flight.
      context.resume().catch(() => {});
      const now = context.currentTime + .008;
      switch (cue) {
        case 'opening':
          pluck(146.83, now, 1.64);
          pluck(220, now + .13, 1.38, .68);
          pluck(440, now + .38, 1.42, .58);
          break;
        case 'voice':
          pluck(person === '皇太子' ? 440 : person === '李明睿' ? 293.66 : 196, now, .62, .72);
          break;
        case 'decision':
          rustle(now, 1500, .09);
          pluck(329.63, now + .04, .81);
          pluck(220, now + .24, 1.35, .82);
          break;
        case 'ending': {
          // Hit at the stamp's contact frame (85 ms delay + 58% of 325 ms).
          const hit = now + (doc.body.hasAttribute('data-static') || reduce?.matches ? 0 : .273);
          tone(157, hit, .29, .18, 65);
          rustle(hit, 790, .19);
          const phrase = themes[doc.body.dataset.scene] || themes.stay;
          phrase.forEach((f, i) => pluck(f, hit + .1 + i * .23, 1.9, .75));
          break;
        }
        case 'reread':
        case 'page':
          rustle(now, 1850, .09);
          break;
      }
    } catch { setSound(false); }
  }
  window.PalaceCinema = Object.freeze({ setSound, play, silence });
})();
