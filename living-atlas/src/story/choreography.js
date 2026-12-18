/*
 * Beat-level choreography for the six Act 1 chapters.
 *
 * Actions are expressed in beats *relative to the chapter start* (the shape
 * STORY_MOTION.md specifies).  `absoluteBeat()` resolves them onto the
 * 78-beat master grid, whose chapter starts (0 / 6 / 13 / 19 / 27 / 71) are
 * the frozen cue-sheet values from src/audio/cues.js.
 *
 * Only the nine verbs in docs/STORY_MOTION.md are used:
 *   march · camp · besiege · clash · volley · retreat · claim · raise · fall
 *
 * Actor names are phrases already present in CHAPTERS / SARHU_STEPS — no
 * narrative text is authored here.  Every path id refers to src/story/paths.js
 * and every city id to src/data/cities.js.
 */

import { CHAPTER_START_BEATS, TOTAL_BEATS } from '../audio/cues.js';
import { SARHU_STEPS } from '../data/sarhu.js';

/* The six authored battle-step cues land 6 beats apart inside chapter 4. */
const SARHU_REL = [8.5, 14.5, 20.5, 26.5, 32.5, 38.5];

function action(atBeat, verb, actor, extra = {}) {
  return { atBeat, verb, actor, ...extra };
}

/* ------------------------------------------------------------------ chapter 0
 * 第一场 · 起兵 — 十三副甲起兵, the first small move out of 赫图阿拉.
 */
const CHAPTER_0 = {
  chapter: 0,
  cast: [
    {
      id: 'jin-founder',
      kind: 'army',
      side: 'jin',
      name: '建州左卫',
      strength: 6,
      from: 'hetuala',
    },
  ],
  actions: [
    action(0.6, 'claim', 'jin-founder', { durBeats: 1.4 }),
    action(1.6, 'march', 'jin-founder', { path: 'hetualaLocal', durBeats: 1.8 }),
    action(3.4, 'raise', 'jin-founder', { durBeats: 1.0 }),
  ],
};

/* ------------------------------------------------------------------ chapter 1
 * 第二场 · 统一女真 — 九部联军从叶赫来，古勒山一战.
 */
const CHAPTER_1 = {
  chapter: 1,
  cast: [
    {
      id: 'jin-founder',
      kind: 'army',
      side: 'jin',
      name: '建州之主',
      strength: 8,
      from: 'hetuala',
    },
    {
      id: 'coalition',
      kind: 'army',
      side: 'coalition',
      name: '九部联军',
      strength: 15,
      from: 'yehe',
    },
  ],
  actions: [
    action(1.5, 'march', 'coalition', { path: 'yeheToMeet', durBeats: 2.8 }),
    action(2.0, 'march', 'jin-founder', { path: 'hetualaMeet', durBeats: 2.0 }),
    action(4.2, 'clash', 'jin-founder', { target: 'coalition', durBeats: 1.2 }),
    action(4.2, 'clash', 'coalition', { target: 'jin-founder', durBeats: 1.0 }),
    action(5.2, 'retreat', 'coalition', { path: 'meetToYehe', durBeats: 1.4 }),
    action(5.8, 'claim', 'jin-founder', { durBeats: 1.0 }),
  ],
};

/* ------------------------------------------------------------------ chapter 2
 * 第三场 · 建国结盟 — 赫图阿拉称汗，使者北上科尔沁.
 */
const CHAPTER_2 = {
  chapter: 2,
  cast: [
    {
      id: 'jin-founder',
      kind: 'army',
      side: 'jin',
      name: '大金国汗',
      strength: 10,
      from: 'hetuala',
    },
    {
      id: 'envoy-korchin',
      kind: 'envoy',
      side: 'jin',
      name: '科尔沁',
      strength: 1,
      from: 'hetuala',
    },
  ],
  actions: [
    action(1.0, 'raise', 'jin-founder', { target: 'hetuala', durBeats: 1.0 }),
    action(1.5, 'march', 'envoy-korchin', { path: 'hetuAlaToKorchin', durBeats: 3.2 }),
    action(2.0, 'claim', 'jin-founder', { durBeats: 1.2 }),
    action(4.8, 'camp', 'jin-founder', { durBeats: 1.2 }),
    action(5.0, 'camp', 'envoy-korchin', { durBeats: 1.0 }),
  ],
};

/* ------------------------------------------------------------------ chapter 3
 * 第四场 · 宣战 — 七大恨，兵出抚顺，七月破清河.
 */
const CHAPTER_3 = {
  chapter: 3,
  cast: [
    {
      id: 'jin-main',
      kind: 'army',
      side: 'jin',
      name: '八旗主力',
      strength: 14,
      from: 'hetuala',
    },
  ],
  actions: [
    action(1.5, 'march', 'jin-main', { path: 'hetuAlaToFushun', durBeats: 2.1 }),
    action(3.6, 'besiege', 'jin-main', { target: 'fushun', durBeats: 0.6 }),
    action(4.2, 'fall', 'jin-main', { target: 'fushun', to: '降', durBeats: 1.0 }),
    action(5.2, 'march', 'jin-main', { path: 'fushunToQinghe', durBeats: 2.0 }),
    action(7.2, 'besiege', 'jin-main', { target: 'qinghe', durBeats: 0.5 }),
    action(7.5, 'fall', 'jin-main', { target: 'qinghe', to: '破', durBeats: 0.8 }),
  ],
};

/* ------------------------------------------------------------------ chapter 4
 * 第五场 · 萨尔浒 — the richest script.
 *
 * Four Ming columns leave 沈阳 / 开原 / 宽甸 / 清河 (steps 0), then the Jin
 * main body counter-marches and breaks them in the historical order:
 *   step 1 west  · step 2 north · step 3 east · step 4 south withdraws ·
 *   step 5 all resolved (claim + raise).
 */
const CHAPTER_4 = {
  chapter: 4,
  cast: [
    {
      id: 'ming-west',
      kind: 'army',
      side: 'ming',
      name: '明军西路',
      strength: 12,
      from: 'shenyang',
    },
    {
      id: 'ming-north',
      kind: 'army',
      side: 'ming',
      name: '明军北路',
      strength: 10,
      from: 'kaiyuan',
    },
    {
      id: 'ming-east',
      kind: 'army',
      side: 'ming',
      name: '明军东路',
      strength: 10,
      from: 'kuandian',
    },
    {
      id: 'ming-south',
      kind: 'army',
      side: 'ming',
      name: '明军南路',
      strength: 8,
      from: 'qinghe',
    },
    {
      id: 'jin-main',
      kind: 'army',
      side: 'jin',
      name: '八旗主力',
      strength: 18,
      from: 'hetuala',
    },
    {
      id: 'jin-scouts',
      kind: 'army',
      side: 'jin',
      name: '后金哨骑',
      strength: 5,
      from: 'hetuala',
    },
  ],
  actions: [
    /* 四路合围 — the four columns ink their roads and march. The battle opens
     * on the first beat: no dead air while the subtitle says 四路齐发. */
    action(0.5, 'camp', 'jin-main', { durBeats: 3.5 }),
    action(0.8, 'march', 'ming-west', { path: 'shenyangToFushunToSarhu', durBeats: 5.6 }),
    action(1.5, 'march', 'ming-north', { path: 'kaiyuanNorth', durBeats: 5.0 }),
    action(2.2, 'march', 'ming-east', { path: 'kuandianEast', durBeats: 5.4 }),
    action(3.0, 'march', 'ming-south', { path: 'qingheSouth', durBeats: 5.6 }),
    action(SARHU_REL[0], 'besiege', 'ming-west', { target: 'sarhu', durBeats: 1.0 }),
    action(8.4, 'camp', 'ming-north', { durBeats: 6.0 }),
    action(9.2, 'camp', 'ming-east', { durBeats: 10.0 }),
    action(10.5, 'camp', 'ming-south', { durBeats: 18.0 }),

    /* Step 1 — 西路覆没: the Jin main body counter-marches west. */
    action(9.5, 'march', 'jin-main', { path: 'hetuAlaToSarhu', durBeats: 4.5 }),
    action(SARHU_REL[1], 'clash', 'jin-main', { target: 'ming-west', durBeats: 1.4 }),
    action(SARHU_REL[1], 'clash', 'ming-west', { target: 'jin-main', durBeats: 0.9 }),
    action(15.0, 'fall', 'jin-main', { target: 'sarhu', to: '破', durBeats: 0.8 }),
    action(15.4, 'retreat', 'ming-west', { path: 'westRetreat', durBeats: 2.2 }),

    /* Step 2 — 北路再破: north to 尚间崖. */
    action(16.0, 'march', 'jin-main', { path: 'sarhuToShangjian', durBeats: 3.6 }),
    action(SARHU_REL[2], 'clash', 'jin-main', { target: 'ming-north', durBeats: 1.2 }),
    action(SARHU_REL[2], 'clash', 'ming-north', { target: 'jin-main', durBeats: 0.9 }),
    action(21.4, 'retreat', 'ming-north', { path: 'northRetreat', durBeats: 2.0 }),

    /* Step 3 — 东路伏击: east to 阿布达里冈. */
    action(22.2, 'march', 'jin-main', { path: 'shangjianToAbudali', durBeats: 3.6 }),
    action(SARHU_REL[3], 'clash', 'jin-main', { target: 'ming-east', durBeats: 1.2 }),
    action(SARHU_REL[3], 'clash', 'ming-east', { target: 'jin-main', durBeats: 0.9 }),
    action(27.4, 'retreat', 'ming-east', { path: 'eastRetreat', durBeats: 2.4 }),

    /* Step 4 — 南路退兵: 李如柏 withdraws, 后金哨骑 shadow him. */
    action(28.5, 'retreat', 'ming-south', { path: 'southRetreat', durBeats: 3.2 }),
    action(29.0, 'march', 'jin-scouts', { path: 'jinScoutsToSouth', durBeats: 3.5 }),
    action(SARHU_REL[4], 'clash', 'jin-scouts', { target: 'ming-south', durBeats: 1.0 }),
    action(33.5, 'camp', 'jin-scouts', { durBeats: 2.0 }),

    /* Step 5 — 结局: claim the field, raise the banner at 赫图阿拉. */
    action(SARHU_REL[5], 'claim', 'jin-main', { durBeats: 2.0 }),
    action(39.5, 'raise', 'jin-main', { target: 'hetuala', durBeats: 1.0 }),
  ],
};

/* ------------------------------------------------------------------ chapter 5
 * 尾声 · 后果 — 开原/铁岭/叶赫, 沈阳/辽阳, then the road to 宁远.
 */
const CHAPTER_5 = {
  chapter: 5,
  cast: [
    {
      id: 'jin-main',
      kind: 'army',
      side: 'jin',
      name: '八旗主力',
      strength: 16,
      from: 'hetuala',
    },
  ],
  actions: [
    action(0.6, 'march', 'jin-main', { path: 'jinConquest1621', durBeats: 4.0 }),
    action(0.8, 'fall', 'jin-main', { target: 'kaiyuan', to: '破', durBeats: 0.7 }),
    action(1.1, 'fall', 'jin-main', { target: 'tieling', to: '破', durBeats: 0.7 }),
    action(1.4, 'fall', 'jin-main', { target: 'yehe', to: '破', durBeats: 0.7 }),
    action(2.7, 'fall', 'jin-main', { target: 'shenyang', to: '破', durBeats: 0.8 }),
    action(2.9, 'raise', 'jin-main', { target: 'shenyang', durBeats: 0.8 }),
    action(3.7, 'fall', 'jin-main', { target: 'liaoyang', to: '破', durBeats: 0.8 }),
    action(3.9, 'raise', 'jin-main', { target: 'liaoyang', durBeats: 0.8 }),
    action(4.6, 'claim', 'jin-main', { durBeats: 1.2 }),
    action(5.2, 'march', 'jin-main', { path: 'jinToNingyuan', durBeats: 1.3 }),
    action(6.2, 'volley', 'jin-main', { target: 'ningyuan', durBeats: 0.7 }),
  ],
};

export const CHOREOGRAPHY = Object.freeze([
  CHAPTER_0,
  CHAPTER_1,
  CHAPTER_2,
  CHAPTER_3,
  CHAPTER_4,
  CHAPTER_5,
]);

/* Resolve a chapter script's relative beat onto the master grid. */
export function absoluteBeat(chapterIndex, atBeat) {
  const start = CHAPTER_START_BEATS[chapterIndex] ?? 0;
  return start + (Number.isFinite(atBeat) ? atBeat : 0);
}

/* The window a chapter occupies, in absolute beats. */
export function chapterWindow(chapterIndex) {
  const i = Math.max(0, Math.min(CHOREOGRAPHY.length - 1, chapterIndex | 0));
  const start = CHAPTER_START_BEATS[i];
  const next = i + 1 < CHAPTER_START_BEATS.length ? CHAPTER_START_BEATS[i + 1] : TOTAL_BEATS;
  return { index: i, start, end: next };
}

/* Actions referring to an actor, sorted by their absolute start beat. */
export function actionsFor(script, actorId) {
  if (!script) return [];
  const start = CHAPTER_START_BEATS[script.chapter] ?? 0;
  return script.actions
    .filter((a) => a.actor === actorId)
    .map((a) => ({ ...a, absoluteAtBeat: start + a.atBeat }))
    .sort((a, b) => a.absoluteAtBeat - b.absoluteAtBeat);
}

/* Debug helper: which actions are live / finished at an absolute beat. */
export function actionsAt(script, beat) {
  if (!script) return { active: [], finished: [] };
  const start = CHAPTER_START_BEATS[script.chapter] ?? 0;
  const active = [];
  const finished = [];
  for (const a of script.actions) {
    const at = start + a.atBeat;
    const dur = Math.max(0.001, a.durBeats || 0.001);
    if (beat < at) continue;
    if (beat >= at + dur) finished.push(a);
    else active.push(a);
  }
  return { active, finished };
}

/* The SARHU_STEPS labels are exported so a caller can print the step that a
 * beat implies without duplicating text. */
export const SARHU_STEP_LABELS = SARHU_STEPS.map((step) => step.label);

export default CHOREOGRAPHY;
