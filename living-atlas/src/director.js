/*
 * Director — drives the film from the beat grid.
 *
 * Music is the master clock (see docs/DIRECTOR.md): every visual event is a cue
 * on a beat. This module owns nothing visual; it reads the audio engine's beat
 * position, fires cue callbacks, and exposes seek/play/pause for the shell.
 *
 * Timing model
 *   - engine beat 0 … PRELUDE_BEATS      : 开场（卷轴展开、山河升起）
 *   - engine beat PRELUDE … PRELUDE+200  : 第一幕正片（原 78 拍按比例放大）
 * The cue sheet authored beats in the original 78-beat scale; BEAT_SCALE maps
 * them onto the 200-second film without changing any relative spacing.
 */

import { CHAPTER_START_BEATS, CUES, TOTAL_BEATS, chapterAtBeat } from './audio/cues.js';

export const PRELUDE_BEATS = 16;
export const FILM_BEATS = 200;
export const BEAT_SCALE = FILM_BEATS / TOTAL_BEATS;

export function toEngineBeat(visualBeat) {
  return PRELUDE_BEATS + visualBeat * BEAT_SCALE;
}

export function toVisualBeat(engineBeat) {
  return (engineBeat - PRELUDE_BEATS) / BEAT_SCALE;
}

export function chapterStartEngineBeat(index) {
  return toEngineBeat(CHAPTER_START_BEATS[index] || 0);
}

const SCHEDULE = CUES
  .map((cue) => ({ cue, engineBeat: toEngineBeat(cue.atBeat) }))
  .sort((a, b) => a.engineBeat - b.engineBeat);

const FILM_END_ENGINE_BEAT = toEngineBeat(TOTAL_BEATS) + 2;

function safe(fn) {
  try {
    fn();
  } catch (error) {
    console.error('[director] cue handler failed', error);
  }
}

/**
 * @param {object} opts
 * @param {object} opts.engine   audio engine (src/audio/engine.js)
 * @param {(cue:object, drift:number)=>void} [opts.onCue]
 * @param {(tick:object)=>void} [opts.onTick]
 * @param {(on:boolean)=>void} [opts.onCinema]
 */
export function createDirector({ engine, onCue = () => {}, onTick = () => {}, onCinema = () => {} }) {
  let cursor = 0;
  let lastEngineBeat = -Infinity;
  let raf = 0;
  let playing = false;
  let finished = false;

  function resetCursor(engineBeat) {
    cursor = 0;
    while (cursor < SCHEDULE.length && SCHEDULE[cursor].engineBeat <= engineBeat + 1e-6) cursor += 1;
    lastEngineBeat = engineBeat;
  }

  function emit(cue, drift) {
    safe(() => onCue(cue, drift));
  }

  function fireDue() {
    const engineBeat = engine.now();

    /* A long gap (tab was hidden) must not replay the whole film in one frame. */
    if (engineBeat - lastEngineBeat > 3) {
      resetCursor(engineBeat);
      const index = chapterAtBeat(Math.max(0, toVisualBeat(engineBeat)));
      emit({ type: 'resync', chapter: index, atBeat: engineBeat }, 0);
      return;
    }

    if (engineBeat < lastEngineBeat - 0.01) resetCursor(engineBeat);

    while (cursor < SCHEDULE.length && SCHEDULE[cursor].engineBeat <= engineBeat) {
      const entry = SCHEDULE[cursor];
      cursor += 1;
      emit(entry.cue, engineBeat - entry.engineBeat);
    }
    lastEngineBeat = engineBeat;

    if (engineBeat >= FILM_END_ENGINE_BEAT) {
      finish();
      return;
    }

    safe(() =>
      onTick({
        engineBeat,
        visualBeat: toVisualBeat(engineBeat),
        prelude: Math.max(0, Math.min(1, 1 - engineBeat / PRELUDE_BEATS)),
        chapter: chapterAtBeat(Math.max(0, Math.min(TOTAL_BEATS, toVisualBeat(engineBeat)))),
        playing,
      })
    );
  }

  function loop() {
    if (!playing) return;
    fireDue();
    if (playing) raf = requestAnimationFrame(loop);
  }

  function startLoop() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  }

  async function play() {
    if (playing) return true;
    /* Set the flag synchronously: callers (and the score) must be able to ask
     * "are we playing?" right after toggle(), before the context resumes. */
    playing = true;
    finished = false;
    onCinema(true);
    try {
      await engine.resume();
    } catch (error) {
      console.warn('[director] audio resume failed, continuing silently', error);
    }
    engine.play();
    if (engine.now() < lastEngineBeat - 0.01) resetCursor(engine.now());
    startLoop();
    return true;
  }

  function pause() {
    if (!playing) return;
    playing = false;
    cancelAnimationFrame(raf);
    engine.pause();
    onCinema(false);
  }

  function finish() {
    if (finished) return;
    finished = true;
    playing = false;
    cancelAnimationFrame(raf);
    engine.pause();
    onCinema(false);
    emit({ type: 'film-end' }, 0);
  }

  function toggle() {
    if (playing) {
      pause();
      return Promise.resolve(false);
    }
    if (finished || engine.now() >= FILM_END_ENGINE_BEAT) {
      seekToEngine(0);
    }
    return play();
  }

  function seekToEngine(engineBeat) {
    const beat = Math.max(0, Math.min(FILM_END_ENGINE_BEAT, engineBeat));
    engine.seek(beat);
    resetCursor(beat);
    finished = false;
    const chapter = chapterAtBeat(Math.max(0, toVisualBeat(beat)));
    emit({ type: 'resync', chapter, atBeat: beat }, 0);
    safe(() => onTick({ engineBeat: beat, visualBeat: toVisualBeat(beat), prelude: Math.max(0, 1 - beat / PRELUDE_BEATS), chapter, playing }));
  }

  function seekToChapter(index) {
    seekToEngine(chapterStartEngineBeat(index));
  }

  function seekToVisual(visualBeat) {
    seekToEngine(toEngineBeat(visualBeat));
  }

  function restart() {
    seekToEngine(0);
    play();
  }

  return {
    play,
    pause,
    toggle,
    finish,
    seekToChapter,
    seekToVisual,
    seekToEngine,
    restart,
    fireDue,
    isPlaying: () => playing,
    isFinished: () => finished,
    getEngineBeat: () => engine.now(),
    getVisualBeat: () => toVisualBeat(engine.now()),
    /** Headless helper: jump the cursor without touching the engine. */
    _resetCursor: resetCursor,
  };
}
