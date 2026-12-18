/*
 * Act 1 cue sheet — maps the six chapters onto the 78-beat master grid.
 *
 * At 60 BPM one beat is one second, so chapter start beats are the cumulative
 * weights 6/7/6/8/44/7:  0, 6, 13, 19, 27, 71  (total 78).
 *
 * Narrative strings and battle-step HTML are pulled verbatim from
 * CHAPTERS (src/data/chapters.js) and SARHU_STEPS (src/data/sarhu.js).
 * Nothing here invents or rewrites narrative text.
 *
 * Cue shape:
 *   { id, chapter, atBeat, type, payload }
 *
 * Types: chapter-start | subtitle | territory-stage | route-draw |
 *        army-appear | battle-step | ending-bell
 *
 * Cue beats are the musical positions visual events should land on.
 * Audio integration is one subscription: see docs/design/AUDIO.md.
 */

import { CHAPTERS } from '../data/chapters.js';
import { SARHU_STEPS } from '../data/sarhu.js';

/* ------------------------------------------------------------------ beat map */

export const CHAPTER_START_BEATS = CHAPTERS.reduce((acc, ch, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + CHAPTERS[i - 1].weight);
  return acc;
}, []);

export const CHAPTER_BEAT_WINDOWS = CHAPTERS.map((ch, i) => ({
  index: i,
  start: CHAPTER_START_BEATS[i],
  end: CHAPTER_START_BEATS[i] + ch.weight,
  weight: ch.weight,
  durationMs: ch.duration,
}));

export const TOTAL_BEATS = CHAPTERS.reduce((sum, ch) => sum + ch.weight, 0);

/* --------------------------------------------------------------- type meta */

export const CUE_TYPES = Object.freeze([
  { type: 'chapter-start', label: '章首钤印', sound: 'seal-thump + camera riser' },
  { type: 'subtitle', label: '字幕', sound: 'music duck' },
  { type: 'territory-stage', label: '版图推进', sound: 'low swell' },
  { type: 'route-draw', label: '行军线', sound: 'ink scratch' },
  { type: 'army-appear', label: '军队出现', sound: 'single drum hit' },
  { type: 'battle-step', label: '萨尔浒步骤', sound: 'war drum accent' },
  { type: 'ending-bell', label: '尾声钟', sound: 'FM bell' },
]);

/* ---------------------------------------------------------- authored timing */

// One subtitle cue per narr paragraph, staggered inside each chapter window.
const SUBTITLE_BEATS = [
  [1, 4],
  [7.5, 10.5],
  [14, 17],
  [20, 24],
  [28, 30.5],
  [72, 74, 76],
];

const TERRITORY_BEATS = [2, 8, 15, 21, 29, 72.5];

const ROUTE_CUES = [
  { chapter: 0, atBeat: 3, kind: 'campaign' },
  { chapter: 1, atBeat: 9.5, kind: 'conquest' },
  { chapter: 3, atBeat: 23, kind: 'invasion' },
  { chapter: 4, atBeat: 31, kind: 'four-prong' },
];

const ARMY_CUES = [
  { chapter: 0, atBeat: 3.5, side: 'jin' },
  { chapter: 1, atBeat: 7.5, side: 'coalition' },
  { chapter: 2, atBeat: 14.5, side: 'allied' },
  { chapter: 3, atBeat: 20.5, side: 'ming' },
  { chapter: 4, atBeat: 32, side: 'ming' },
];

// Six steps across chapter 5's window (27–71), one every ~6 beats.
const BATTLE_STEP_BEATS = [35.5, 41.5, 47.5, 53.5, 59.5, 65.5];

const ENDING_BELL_BEAT = 77;

/* -------------------------------------------------------------- cue builders */

function makeCue(chapter, atBeat, type, payload) {
  return {
    id: `ch${chapter}-${type}${payload?.step != null ? `-${payload.step}` : payload?.paragraph != null ? `-${payload.paragraph}` : ''}`,
    chapter,
    atBeat,
    type,
    payload,
  };
}

function chapterStartCues() {
  return CHAPTERS.map((ch, chapter) =>
    makeCue(chapter, CHAPTER_START_BEATS[chapter], 'chapter-start', {
      index: chapter,
      kicker: ch.kicker,
      title: ch.title,
      years: ch.years,
      shot: ch.shot,
      focus: [ch.focus[0], ch.focus[1]],
      weight: ch.weight,
      durationMs: ch.duration,
    })
  );
}

function subtitleCues() {
  const cues = [];
  CHAPTERS.forEach((ch, chapter) => {
    const beats = SUBTITLE_BEATS[chapter] || [];
    ch.narr.forEach((html, paragraph) => {
      if (beats[paragraph] == null) return;
      cues.push(makeCue(chapter, beats[paragraph], 'subtitle', {
        paragraph,
        of: ch.narr.length,
        html,
      }));
    });
  });
  return cues;
}

function territoryCues() {
  return CHAPTERS.map((ch, chapter) =>
    makeCue(chapter, TERRITORY_BEATS[chapter], 'territory-stage', {
      stage: ch.terr,
    })
  );
}

function routeCues() {
  return ROUTE_CUES.map(({ chapter, atBeat, kind }) =>
    makeCue(chapter, atBeat, 'route-draw', { kind })
  );
}

function armyCues() {
  return ARMY_CUES.map(({ chapter, atBeat, side }) =>
    makeCue(chapter, atBeat, 'army-appear', { side })
  );
}

function battleCues() {
  const chapter = 4;
  const start = CHAPTER_START_BEATS[chapter];
  const end = start + CHAPTERS[chapter].weight;
  if (SARHU_STEPS.length !== BATTLE_STEP_BEATS.length) {
    throw new Error('cue sheet: battle step count does not match authored beats');
  }
  return SARHU_STEPS.map((step, i) => {
    const atBeat = BATTLE_STEP_BEATS[i];
    if (atBeat < start || atBeat >= end) {
      throw new Error(`cue sheet: battle step ${i} at beat ${atBeat} outside chapter window ${start}–${end}`);
    }
    return makeCue(chapter, atBeat, 'battle-step', {
      step: i,
      of: SARHU_STEPS.length,
      label: step.label,
      html: step.html,
    });
  });
}

function endingCues() {
  return [
    makeCue(5, ENDING_BELL_BEAT, 'ending-bell', {
      afterBeats: TOTAL_BEATS - ENDING_BELL_BEAT,
    }),
  ];
}

/* ------------------------------------------------------------------- exports */

function byBeat(a, b) {
  return a.atBeat - b.atBeat || a.id.localeCompare(b.id);
}

const allCues = [
  ...chapterStartCues(),
  ...subtitleCues(),
  ...territoryCues(),
  ...routeCues(),
  ...armyCues(),
  ...battleCues(),
  ...endingCues(),
].sort(byBeat);

/** Flat, sorted-by-beat list of every cue in Act 1. */
export const CUES = Object.freeze(allCues.map((cue) => Object.freeze(cue)));

/** Per-chapter arrays, index-aligned with CHAPTERS. */
export const CUES_BY_CHAPTER = Object.freeze(
  CHAPTERS.map((_, i) => Object.freeze(CUES.filter((cue) => cue.chapter === i)))
);

/** How many cues land in each chapter. */
export const CHAPTER_CUE_COUNTS = Object.freeze(
  CUES_BY_CHAPTER.map((list) => list.length)
);

/** Cues grouped by type, useful for the dev staff lanes. */
export const CUES_BY_TYPE = Object.freeze(
  Object.fromEntries(
    CUE_TYPES.map(({ type }) => [type, Object.freeze(CUES.filter((cue) => cue.type === type))])
  )
);

/**
 * All cues in [fromBeat, toBeat). Handy for a scheduler that seeks.
 */
export function cuesInWindow(fromBeat, toBeat) {
  return CUES.filter((cue) => cue.atBeat >= fromBeat && cue.atBeat < toBeat);
}

/**
 * Return cues crossed by the transport between two beat positions.
 * Handles forward motion only; a seek should reset rather than replay.
 */
export function cuesCrossed(fromBeat, toBeat) {
  if (!(toBeat > fromBeat)) return [];
  return CUES.filter((cue) => cue.atBeat > fromBeat && cue.atBeat <= toBeat);
}

/** Chapter index for a beat position (clamped to the act). */
export function chapterAtBeat(beat) {
  if (!Number.isFinite(beat)) return 0;
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    if (beat >= CHAPTER_START_BEATS[i]) return i;
  }
  return 0;
}

export default CUES;
