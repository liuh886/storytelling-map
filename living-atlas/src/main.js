import './style.css';

import * as THREE from 'three';
import demHiUrl from './assets/dem-hi.png';
import waterMaskUrl from './assets/water-mask.png';
import { CHAPTERS, CHAPTER_TIMELINE } from './data/chapters.js';
import { W, D, TW, TD } from './data/geo.js';
import { CITIES } from './data/cities.js';
import { ARMIES } from './data/armies.js';
import { PEOPLE, FAC } from './data/people.js';
import { resolvePersonLocation } from './data/people-locations.js';
import { loadTerrainData } from './stage/terrain.js';
import { createStage } from './stage/scene.js';
import { createLabelLayer, lonLatToWorld } from './stage/labels.js';
import { createMarkerKit } from './stage/markers.js';
import { createHud } from './hud.js';
import { createBattleBoard } from './stage/battle-board.js';
import { createAudioEngine } from './audio/engine.js';
import { createScore } from './audio/score.js';
import { TOTAL_BEATS, CUES } from './audio/cues.js';
import { SARHU_STEPS } from './data/sarhu.js';
import { createDirector, PRELUDE_BEATS } from './director.js';
import { createStoryLayer } from './story/actors.js';
import { CHAPTER_LIGHT } from './stage/atmosphere.js';

/*
 * Four-character seal mnemonics assembled from characters already present in
 * each chapter's own title / kicker (never new narrative text):
 *   十三副甲 | 统一女真 | 建立后金 | 兵出抚顺 | 萨尔浒战 | 连锁反应
 */
const SEAL_TEXTS = ['十三副甲', '统一女真', '建立后金', '兵出抚顺', '萨尔浒战', '连锁反应'];

/*
 * City data uses the Act 1 semantic kind. The label layer only knows
 * capital / city / place / person sizes.
 */
const LABEL_KIND = Object.freeze({
  capital: 'capital',
  /* 战场 sites are context, not towns: 12px and a lower collision rank so the
   * key forts (抚顺 in particular) win an exact-overlap tie. */
  battle: 'place',
  fort: 'city',
  town: 'place',
});

/*
 * Army presence per chapter, matching the old app's fade intent:
 * 0 hidden · 1-2 45% · 3 90% · 4 100% · 5 hidden.
 * The marker kit exposes no per-army opacity (its public API is stable and
 * outside this task), so 45% / 90% are expressed as a stable visible subset:
 * 4 of 8 (50%) and 7 of 8 (87.5%) rather than fading every banner.
 */
const ARMY_SUBSETS = [
  [],
  [0, 2, 5, 7],
  [0, 2, 5, 7],
  [0, 1, 2, 3, 5, 6, 7],
  [0, 1, 2, 3, 4, 5, 6, 7],
  [],
];

const CITY_LABEL_ITEMS = CITIES.map((city) => ({
  id: `city-${city.id}`,
  text: city.n,
  lon: city.lon,
  lat: city.lat,
  kind: LABEL_KIND[city.kind] || 'place',
  priority: city.priority,
}));

const canvas = document.getElementById('stage');

let hud = null;
let stage = null;
let labels = null;
let markers = null;
let edgeLayer = null;
let terrainData = null;
let current = 0;
let lastShot = -1;
let playing = false;
let audio = null;
let score = null;
let director = null;
let cinemaLock = null;
let story = null;
let battleBoard = null;
/* Person card: clicking a person marker dives to the close shot, pauses the
 * film, shows the person's chapter-specific record and flies back on close. */
let selectedPerson = null;
let personReturnView = null;
let personReturnFocus = null;
const personCardEls = {};
/* Opening reveal: false until the 16-beat prelude has played (or a seek has
 * skipped it). A seek/resync jumps straight to the finished map — no replay. */
let openingDone = false;
/* The director emits a bootstrap resync (beat 0) on the first playback frame;
 * it must not be mistaken for a user seek that skips the opening. */
let hasTicked = false;

/* 萨尔浒六步各自落到哪一档景别（见 docs/DIRECTOR.md §4）。
 * The battle must be legible: start at 中景, not 全景, so the columns read. */
const BATTLE_SHOTS = [2, 2, 2, 3, 2, 1];

/*
 * Per-step camera focus, picked from the real Act 1 city coordinates (SVG
 * frame): 杜松→抚顺/萨尔浒, 马林→开原, 刘綎→宽甸, 李如柏→清河; the opening
 * looks across the whole battlefield and the ending returns to 赫图阿拉.
 */
const BATTLE_FOCUS_SVG = [
  [561, 343], /* 一 四路合围 · 萨尔浒战场 */
  [561, 343], /* 二 西路覆没 · 萨尔浒/抚顺 */
  [555, 252], /* 三 北路再破 · 开原 */
  [631, 494], /* 四 东路伏击 · 宽甸 */
  [589, 386], /* 五 南路退兵 · 清河 */
  [625, 361], /* 六 结局 · 赫图阿拉 */
];

/* Battle-step cue beats straight from the frozen cue sheet (no duplication). */
const BATTLE_STEP_CUES = CUES.filter((cue) => cue.type === 'battle-step')
  .slice()
  .sort((a, b) => a.atBeat - b.atBeat);

function focusWorld(chapter) {
  /* CHAPTERS.focus is in the frozen 1000 x 700 SVG frame (percent of frame). */
  return {
    x: W(chapter.focus[0] * 10),
    z: D(chapter.focus[1] * 7),
  };
}

function battleFocusWorld(step) {
  const point = BATTLE_FOCUS_SVG[Math.max(0, Math.min(BATTLE_FOCUS_SVG.length - 1, step))];
  return { x: W(point[0]), z: D(point[1]) };
}

/* The step in force at a visual (authored) beat; -1 before step 一. */
function battleStepAtVisualBeat(visualBeat) {
  let step = -1;
  for (const cue of BATTLE_STEP_CUES) {
    if (cue.atBeat <= visualBeat + 1e-3) step = cue.payload.step;
    else break;
  }
  return step;
}

function applyBattleCamera(step, opts = {}) {
  const shot = BATTLE_SHOTS[step] ?? 2;
  const focus = battleFocusWorld(step);
  if (hud) hud.setShot(shot);
  if (stage) stage.flyTo(shot, focus.x, focus.z, opts);
}

/* Apply the cue-sheet battle state for a seek / resync without replaying. */
function applyBattleStateForBeat(visualBeat, chapterIndex, opts = {}) {
  if (!stage) return;
  const step = chapterIndex === 4 ? battleStepAtVisualBeat(visualBeat) : -1;
  if (step < 0) {
    stage.setBattleStep(-1, opts);
    return;
  }
  stage.setBattleStep(step, {
    ...opts,
    label: SARHU_STEPS[step].label,
  });
  /* A seek skips the subtitle cues too; restore the step's own verbatim copy
   * so the frame matches the map state. */
  if (hud) hud.setSubtitle(SARHU_STEPS[step].html, { animate: false });
  /* Restore the route state instantly, but let the camera fly there so a
   * timeline jump still reads as a move rather than a cut. */
  applyBattleCamera(step);
}

/**
 * Off-frame people are one 域外 annotation strip, not bearing chevrons.
 * Bottom-left, 24px above the timeline; it lifts itself above the subtitle /
 * legend when their boxes would collide. Six or fewer people are listed as
 * 姓名 · 地点; more are merged by region (北京三人).
 */
function createEdgeMarkerLayer(host, terrain, onSelectPerson = null) {
  const root = document.createElement('div');
  root.className = 'sml-edge-strip';
  root.setAttribute('data-edge-layer', '');
  /* Outside the aria-hidden label layer so individual person buttons remain
   * reachable by keyboard and assistive tech. */
  document.body.appendChild(root);

  const head = document.createElement('div');
  head.className = 'sml-edge-head';
  head.textContent = '域外';
  const list = document.createElement('ul');
  list.className = 'sml-edge-list';
  root.append(head, list);

  const NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  let entries = [];
  let rows = [];
  let lastKey = '';

  function regionOf(place) {
    return String(place || '').trim().slice(0, 2) || '域外';
  }

  function buildRows() {
    const people = entries.filter((e) => e && e.visible);
    if (people.length <= 6) {
      rows = people.map((e) => ({ id: e.id, text: `${e.name} · ${e.place}` }));
      return;
    }
    const groups = new Map();
    for (const e of people) {
      const key = regionOf(e.place);
      groups.set(key, (groups.get(key) || 0) + 1);
    }
    rows = Array.from(groups.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([region, count]) => ({
        id: null,
        text: `${region}${NUMERALS[count - 1] || count}人`,
      }));
  }

  function render() {
    list.replaceChildren(
      ...rows.map((row) => {
        const li = document.createElement('li');
        li.className = 'sml-edge-item';
        const index = row.id ? personIndexFromId(row.id) : null;
        if (index !== null && typeof onSelectPerson === 'function' && !mobileListGrouped(rows)) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'sml-edge-button';
          button.textContent = row.text;
          button.setAttribute('aria-label', `查看${row.text}`);
          button.addEventListener('click', () => onSelectPerson(index));
          li.appendChild(button);
        } else {
          li.textContent = row.text;
        }
        return li;
      })
    );
    root.style.display = rows.length ? '' : 'none';
    lastKey = '';
  }

  /* Rows with an id are individual people; grouped rows carry id null. */
  function mobileListGrouped(listRows) {
    return listRows.some((row) => !row.id);
  }

  function setPeople(next) {
    entries = (Array.isArray(next) ? next : []).filter((e) => e && e.visible && e.outside);
    buildRows();
    render();
  }

  function overlap(a, b) {
    if (!a || !b || a.width <= 0 || b.width <= 0) return false;
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function update() {
    if (!stage || !rows.length) return;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const narrow = w < 600;
    const subtitle = document.getElementById('subtitle');
    const legend = document.getElementById('legend');
    const sr = subtitle ? subtitle.getBoundingClientRect() : null;
    const key = `${w}x${h}|${rows.map((r) => r.text).join(',')}|${sr ? Math.round(sr.top * 10) : 0}|${sr ? Math.round(sr.height * 10) : 0}`;
    if (key === lastKey) return;
    lastKey = key;

    root.style.left = `${narrow ? 16 : 40}px`;

    /* 24px above the timeline. */
    const timeline = document.getElementById('timeline');
    const tl = timeline ? timeline.getBoundingClientRect() : null;
    let bottom = tl ? h - tl.top + 24 : narrow ? 72 : 88;
    root.style.bottom = `${bottom}px`;

    /* Never enter the subtitle or legend boxes. */
    for (const el of [subtitle, legend]) {
      if (!el || !el.offsetParent) continue;
      const r = el.getBoundingClientRect();
      if (overlap(root.getBoundingClientRect(), r)) {
        bottom = Math.max(bottom, h - r.top + 8);
        root.style.bottom = `${bottom}px`;
      }
    }

    /* Keep the top inside the frame. */
    const box = root.getBoundingClientRect();
    if (box.top < 8) root.style.bottom = `${bottom - (box.top - 8)}px`;
  }

  function getState() {
    const items = Array.from(list.children);
    return {
      entries: entries.length,
      visible: rows.map((row, i) => {
        const r = items[i] ? items[i].getBoundingClientRect() : null;
        return {
          id: row.id,
          text: row.text,
          x: r ? r.left : 0,
          y: r ? r.top : 0,
        };
      }),
    };
  }

  function setInert(on) {
    root.inert = !!on;
  }

  return { setPeople, update, getState, setInert };
}

/* ---------------- person card ---------------- */

function personIndexFromId(id) {
  const match = /^person-(\d+)$/.exec(String(id || ''));
  return match ? Number(match[1]) : null;
}

/* The view the camera should return to when a person card closes: the
 * chapter's authored shot, or the active battle step's camera. */
function currentViewState() {
  const chapter = CHAPTERS[current];
  if (current === 4 && director) {
    const step = battleStepAtVisualBeat(director.getVisualBeat());
    if (step >= 0) {
      return { shot: BATTLE_SHOTS[step] ?? 2, focus: battleFocusWorld(step) };
    }
  }
  return { shot: chapter.shot ?? 0, focus: focusWorld(chapter) };
}

function initPersonCard() {
  personCardEls.card = document.getElementById('person-card');
  personCardEls.close = document.getElementById('person-close');
  personCardEls.back = document.getElementById('person-back');
  personCardEls.seal = document.getElementById('person-seal');
  personCardEls.kicker = document.getElementById('person-kicker');
  personCardEls.name = document.getElementById('person-name');
  personCardEls.role = document.getElementById('person-role');
  personCardEls.place = document.getElementById('person-place');
  personCardEls.status = document.getElementById('person-status');
  personCardEls.chapter = document.getElementById('person-chapter');
  if (!personCardEls.card) return;
  if (personCardEls.close) personCardEls.close.addEventListener('click', () => closePersonCard());
  if (personCardEls.back) personCardEls.back.addEventListener('click', () => closePersonCard());
}

function populatePersonCard(index, resolved) {
  const person = PEOPLE[index];
  const chapter = CHAPTERS[current];
  if (!person || !personCardEls.card) return;
  personCardEls.card.style.setProperty('--fac', FAC[person.fac] || 'var(--seal)');
  if (personCardEls.seal) personCardEls.seal.textContent = person.ini || person.name.slice(0, 1);
  if (personCardEls.kicker) {
    personCardEls.kicker.textContent = `${resolved.outside ? '域外人物' : '人物档案'} · 第 ${current + 1} 幕`;
  }
  if (personCardEls.name) personCardEls.name.textContent = person.name;
  if (personCardEls.role) personCardEls.role.textContent = person.role;
  if (personCardEls.place) personCardEls.place.textContent = person.locs[current];
  if (personCardEls.status) personCardEls.status.textContent = person.sts[current];
  if (personCardEls.chapter) {
    personCardEls.chapter.textContent = `${chapter.kicker} · ${chapter.title}`;
  }
}

/**
 * Open the chapter-specific person record.
 * In-frame markers dive the camera to the close shot at the person's real
 * lon/lat; off-frame people open the card without moving the map.
 */
function openPersonCard(index, opts = {}) {
  const person = PEOPLE[index];
  if (!person || !stage || !personCardEls.card) return false;
  const resolved = resolvePersonLocation(person.locs[current]);
  if (resolved.hidden) return false;

  const focusMap = opts.focus !== false && !resolved.outside;
  if (hud && hud.isLegendOpen()) hud.closeLegend();
  if (selectedPerson === null) {
    const active = document.activeElement;
    personReturnFocus = active && active !== document.body ? active : null;
    personReturnView = focusMap ? currentViewState() : null;
  } else if (focusMap && !personReturnView) {
    personReturnView = currentViewState();
  }

  if (director && director.isPlaying()) director.pause();
  if (hud) hud.keepActive();
  selectedPerson = index;

  if (focusMap) {
    const world = lonLatToWorld(resolved.lon, resolved.lat);
    const targetShot = 4;
    if (hud) hud.setShot(targetShot);
    stage.setFollowTarget(0, 0, 0);
    stage.flyTo(targetShot, world.x, world.z, { duration: 1000 });
  }

  populatePersonCard(index, resolved);
  if (personCardEls.back) {
    personCardEls.back.textContent = focusMap ? '回到原镜头' : '收起档案';
  }
  if (personCardEls.close) {
    personCardEls.close.setAttribute(
      'aria-label',
      focusMap ? '收起人物档案，回到原镜头' : '收起人物档案'
    );
  }
  if (edgeLayer && edgeLayer.setInert) edgeLayer.setInert(true);
  personCardEls.card.hidden = false;
  requestAnimationFrame(() => {
    if (selectedPerson === index) personCardEls.card.classList.add('is-open');
  });
  const hudEl = document.getElementById('hud');
  if (hudEl) hudEl.classList.add('has-person-card');
  document.body.classList.add('has-person-card');
  if (opts.focusClose !== false && personCardEls.close) {
    personCardEls.close.focus({ preventScroll: true });
  }
  return true;
}

function closePersonCard(opts = {}) {
  if (selectedPerson === null) return false;
  const flyBack = opts.flyBack !== false;
  selectedPerson = null;
  if (personCardEls.card) {
    personCardEls.card.classList.remove('is-open');
    personCardEls.card.hidden = true;
  }
  const hudEl = document.getElementById('hud');
  if (hudEl) hudEl.classList.remove('has-person-card');
  document.body.classList.remove('has-person-card');
  if (edgeLayer && edgeLayer.setInert) edgeLayer.setInert(false);
  if (personCardEls.card && personCardEls.card.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  const focusTarget = personReturnFocus;
  personReturnFocus = null;
  const view = personReturnView;
  personReturnView = null;
  if (flyBack && view && stage) {
    if (hud) hud.setShot(view.shot);
    stage.flyTo(view.shot, view.focus.x, view.focus.z);
  }
  if (focusTarget && focusTarget.isConnected && !(personCardEls.card && personCardEls.card.contains(focusTarget))) {
    focusTarget.focus({ preventScroll: true });
  }
  return true;
}

function setupLayers(terrain) {
  /* Full-viewport, pointer-events:none DOM overlay: above #stage/#ink
   * (z-index 1) and below #hud (z-index 2). Because it never receives pointer
   * events, the stage keeps drag / wheel / touch. */
  const host = document.createElement('div');
  host.id = 'label-layer';
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    position: 'fixed',
    inset: '0',
    overflow: 'hidden',
    pointerEvents: 'none',
    zIndex: '1',
  });
  document.body.appendChild(host);

  labels = createLabelLayer({
    camera: stage.camera,
    renderer: stage.renderer,
    domElement: canvas,
    container: host,
    getHeightAt: (x, z) => terrain.sampleHeight(x, z) * stage.getExaggeration(),
  });

  markers = createMarkerKit({
    scene: stage.scene,
    camera: stage.camera,
    renderer: stage.renderer,
    sampleHeight: (x, z) => terrain.sampleHeight(x, z) * stage.getExaggeration(),
    onPersonSelect: (data) => {
      const index = personIndexFromId(data && data.id);
      if (index !== null) openPersonCard(index);
    },
  });

  edgeLayer = createEdgeMarkerLayer(host, terrain, (index) => openPersonCard(index, { focus: false }));

  markers.setCities(
    CITIES.map((city) => ({
      id: `city-${city.id}`,
      name: city.n,
      lon: city.lon,
      lat: city.lat,
      kind: city.kind === 'capital' ? 'capital' : 'city',
    }))
  );

  lastShot = stage.getShot();
  markers.setShot(lastShot);
  labels.setShot(lastShot);
}

/**
 * Rebuild the chapter-dependent parts of the composite:
 * - people: resolved from PEOPLE[i].locs[ci] (names -> coordinates),
 *   未出生 hidden, off-frame edge-pinned;
 * - armies: chapter subset;
 * - labels: 13 cities + all 15 people (hidden people carry priority -1).
 */
function applyChapterLayers(chapterIndex) {
  if (!labels || !markers || !edgeLayer) return;

  const states = PEOPLE.map((person, index) => {
    const resolved = resolvePersonLocation(person.locs[chapterIndex]);
    return { person, index, resolved };
  });

  const items = CITY_LABEL_ITEMS.slice();
  for (const state of states) {
    const { person, index, resolved } = state;
    if (resolved.hidden) {
      items.push({
        id: `person-${index}`,
        text: person.name,
        lon: resolved.lon,
        lat: resolved.lat,
        kind: 'person',
        priority: -1,
      });
    } else if (resolved.outside) {
      /* The edge layer draws this label pinned to the visible frame; keep the
       * record in the label layer too (priority -1) so all 15 people are fed,
       * but do not duplicate the text in the map field. */
      items.push({
        id: `person-${index}`,
        text: `${person.name} · ${resolved.place}`,
        lon: resolved.labelLon,
        lat: resolved.labelLat,
        kind: 'person',
        priority: -1,
        opacity: 0.6,
      });
    } else {
      items.push({
        id: `person-${index}`,
        text: person.name,
        sub: resolved.place,
        lon: resolved.lon,
        lat: resolved.lat,
        kind: 'person',
        priority: 1,
      });
    }
  }
  labels.setItems(items);
  labels.setShot(stage.getShot());

  markers.setPeople(
    states.map(({ person, index, resolved }) => ({
      id: `person-${index}`,
      name: person.name,
      /* The kit needs a position for every entry. Off-frame people still get
       * their true-bearing frame-edge point; their visible symbol is the DOM
       * chevron at 60%, so the WebGL 30% dot is suppressed. */
      lon: resolved.outside ? resolved.edgeLon : resolved.lon,
      lat: resolved.outside ? resolved.edgeLat : resolved.lat,
      visible: !resolved.hidden && !resolved.outside,
    }))
  );
  markers.setShot(stage.getShot());

  const subset = ARMY_SUBSETS[chapterIndex] || [];
  markers.setArmies(
    subset.map((armyIndex) => {
      const army = ARMIES[armyIndex];
      return {
        id: army.id,
        side: army.sideKey,
        lon: army.lon,
        lat: army.lat,
      };
    })
  );
  markers.setShot(stage.getShot());

  edgeLayer.setPeople(
    states.map(({ person, index, resolved }) => ({
      id: `person-${index}`,
      name: person.name,
      place: resolved.place,
      text: `${person.name} · ${resolved.place}`,
      outside: resolved.outside,
      visible: !resolved.hidden && resolved.outside,
      edgeLon: resolved.edgeLon,
      edgeLat: resolved.edgeLat,
      labelLon: resolved.labelLon,
      labelLat: resolved.labelLat,
    }))
  );
}

/* One frame, driven by the stage's own rAF (scene.js onFrame). */
function handleFrame(now, dt) {
  if (!stage || !labels || !markers) return;
  const level = stage.getShot();
  if (level !== lastShot) {
    lastShot = level;
    labels.setShot(level);
    markers.setShot(level);
  }
  labels.update();
  markers.update(dt);
  if (edgeLayer) edgeLayer.update();
  if (story) {
    const beat = director ? Math.max(0, director.getVisualBeat()) : 0;
    story.update(dt, beat);
    updateCameraFollow();
    syncStoryAudio(beat);
  }
}

/*
 * Sound follows the same beats as the picture: a city falling gets a drum
 * accent on the frame it changes. Applies a beat-gap guard so a seek does not
 * fire a burst of impacts.
 */
const cityStateCache = new Map();
let lastAudioBeat = -1;

function syncStoryAudio(beat) {
  if (!score || !director || !director.isPlaying() || !story) return;
  if (lastAudioBeat >= 0 && beat - lastAudioBeat > 1.5) {
    lastAudioBeat = beat;
    const st = story.getState && story.getState();
    if (st && Array.isArray(st.cities)) for (const c of st.cities) cityStateCache.set(c.id, c.state);
    return;
  }
  lastAudioBeat = beat;
  const st = story.getState && story.getState();
  if (!st || !Array.isArray(st.cities)) return;
  for (const c of st.cities) {
    const prev = cityStateCache.get(c.id);
    if (c.state === '破' && prev !== '破') score.playDrum(1.15);
    cityStateCache.set(c.id, c.state);
  }
}

/*
 * Whoever is acting gets the camera's attention — gently. The lead is sticky
 * (hysteresis) so the frame does not jump between two columns, and the bias is
 * released the moment the film pauses or the camera is in a shot flight.
 */
let followActorId = null;

function updateCameraFollow() {
  if (!stage) return;
  if (!director || !director.isPlaying() || !story || stage.isTransitioning()) {
    followActorId = null;
    stage.setFollowTarget(0, 0, 0);
    return;
  }
  /* Only wide shots pan with the action. At 中景 and closer the subject is
   * already framed, and following there reads as camera shake. */
  if (stage.getShot() >= 2) {
    followActorId = null;
    stage.setFollowTarget(0, 0, 0);
    return;
  }
  const state = story.getState ? story.getState() : null;
  const actors = state && state.actors;
  if (!Array.isArray(actors)) {
    followActorId = null;
    stage.setFollowTarget(0, 0, 0);
    return;
  }
  const scoreOf = (a) => {
    if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.z)) return 0;
    const moving =
      a.mode === 'march' || a.mode === 'retreat' || a.mode === 'clash' || a.mode === 'besiege';
    if (!moving) return 0;
    const base = a.mode === 'clash' ? 3 : a.mode === 'besiege' ? 2.6 : a.mode === 'march' ? 2 : 1;
    return base * (0.5 + Math.min(1, (a.speed || 0) * 0.8));
  };
  let lead = null;
  let best = 0;
  for (const a of actors) {
    const s = scoreOf(a);
    if (s > best) {
      best = s;
      lead = a;
    }
  }
  if (!lead) {
    followActorId = null;
    stage.setFollowTarget(0, 0, 0);
    return;
  }
  /* Stick with the current actor unless the newcomer is clearly more urgent. */
  const current = followActorId ? actors.find((a) => a && a.id === followActorId) : null;
  const currentScore = scoreOf(current);
  if (current && currentScore > 0 && best < currentScore * 1.5) {
    lead = current;
  }
  followActorId = lead.id;
  stage.setFollowTarget(lead.x, lead.z, 0.3);
}

function selectShot(index, opts = {}) {
  if (selectedPerson !== null) closePersonCard({ flyBack: false });
  const chapter = CHAPTERS[current];
  const focus = focusWorld(chapter);
  if (hud) hud.setShot(index);
  if (stage) stage.flyTo(index, focus.x, focus.z, opts);
}

function applyChapter(index, opts = {}) {
  if (selectedPerson !== null) closePersonCard({ flyBack: false });
  current = ((index % CHAPTERS.length) + CHAPTERS.length) % CHAPTERS.length;
  const chapter = CHAPTERS[current];
  const focus = focusWorld(chapter);
  const shot = chapter.shot ?? 0;

  if (hud) {
    hud.setChapter(current, opts);
    hud.setShot(shot);
  }
  if (stage) {
    stage.setNarrative(chapter);
    stage.setLightProfile(CHAPTER_LIGHT[current] || 'morning');
    applyChapterLayers(current);
    stage.flyTo(shot, focus.x, focus.z);
  }
  if (story) story.setChapter(current);
  if (battleBoard) {
    battleBoard.show(current === 4);
    if (current === 4 && director) {
      battleBoard.setStep(Math.max(0, battleStepAtVisualBeat(director.getVisualBeat())));
    }
  }
  if (score) {
    score.setIntensity(current === 4 ? 0.85 : 0.35, 1.5);
    score.setBattle(current === 4);
  }
}

/*
 * User-initiated chapter jump. When the film clock exists we seek it, so the
 * cue sheet stays coherent; the resync cue then applies the chapter visuals.
 */
function selectChapter(index) {
  const target = ((index % CHAPTERS.length) + CHAPTERS.length) % CHAPTERS.length;
  if (director) {
    director.seekToChapter(target);
    return;
  }
  applyChapter(target);
}

function setCinemaLock(on) {
  if (!cinemaLock) {
    cinemaLock = document.createElement('div');
    cinemaLock.className = 'cinema-lock';
    cinemaLock.setAttribute('aria-hidden', 'true');
    document.body.append(cinemaLock);
  }
  cinemaLock.classList.toggle('is-on', !!on);
}

function handleCue(cue) {
  if (!cue) return;
  switch (cue.type) {
    case 'chapter-start':
      applyChapter(cue.chapter, { animate: true });
      if (hud) hud.setPlaying(true);
      playing = true;
      break;
    case 'subtitle':
      if (hud && cue.payload && cue.payload.html) hud.setSubtitle(cue.payload.html);
      break;
    case 'battle-step': {
      if (hud && cue.payload && cue.payload.html) hud.setSubtitle(cue.payload.html);
      const step = cue.payload && cue.payload.step != null ? cue.payload.step : 0;
      if (stage) stage.setBattleStep(step, { label: cue.payload && cue.payload.label });
      applyBattleCamera(step);
      if (score) score.playDrum();
      if (battleBoard) battleBoard.setStep(step);
      break;
    }
    case 'ending-bell':
      if (score) score.playBell();
      break;
    case 'resync': {
      applyChapter(cue.chapter, { animate: false });
      setOverture(0);
      /* A seek skips the unroll entirely; finish the opening state once so the
       * map is never left flat / clipped. The director's bootstrap resync at
       * beat 0 (before any tick) is the normal start, not a seek. */
      const target = Number(cue.atBeat);
      const isBootstrap =
        !openingDone && !hasTicked && (!Number.isFinite(target) || target < PRELUDE_BEATS);
      if (!isBootstrap) {
        openingDone = true;
        if (stage) stage.setOpeningProgress(1);
      }
      /* The director's cursor skips cues on a seek; rebuild the battle state
       * that the target beat implies instead of replaying 1…n. */
      const visualBeat = director ? director.getVisualBeat() : 0;
      applyBattleStateForBeat(visualBeat, cue.chapter, { immediate: true });
      if (battleBoard) battleBoard.setStep(Math.max(0, battleStepAtVisualBeat(visualBeat)));
      break;
    }
    case 'film-end':
      playing = false;
      if (hud) hud.setPlaying(false);
      break;
    default:
      break;
  }
}

function setOverture(alpha) {
  const el = document.getElementById('overture');
  if (!el) return;
  const a = Math.max(0, Math.min(1, alpha));
  el.style.opacity = String(a);
  document.body.classList.toggle('is-overture', a > 0.02);
}

function handleTick(tick) {
  hasTicked = true;
  if (hud) hud.setProgress(tick.visualBeat / TOTAL_BEATS);
  /* elapsed is 0 → 1 across the 16-beat prelude (60 BPM == 16 s). */
  const elapsed = 1 - tick.prelude;

  /* 开场 16 拍：绢底 → 卷轴自左向右展开 → 山河升起 → 墨线点亮。 */
  if (stage && !openingDone) {
    if (elapsed < 1) {
      stage.setOpeningProgress(elapsed);
    } else {
      openingDone = true;
      stage.setOpeningProgress(1);
    }
  }

  /* 标题卡：前 12% 淡入，后 18% 淡出，其余保持。 */
  const fadeIn = Math.min(1, elapsed / 0.12);
  const fadeOut = 1 - Math.max(0, Math.min(1, (elapsed - 0.82) / 0.18));
  setOverture(Math.min(fadeIn, fadeOut));
  /* Keep the HUD / labels behind the title card even while the card itself is
   * still fading in on the first prelude frames. */
  if (tick.prelude > 0) document.body.classList.add('is-overture');
}

async function togglePlay() {
  if (!director) return;
  if (selectedPerson !== null) closePersonCard({ flyBack: false });
  const nowPlaying = await director.toggle();
  if (hud) hud.setPlaying(nowPlaying);
  if (nowPlaying) {
    if (score && !score.running) score.start();
  } else if (score) {
    score.stop();
  }
}

function toggleMute() {
  if (!audio || !hud) return;
  const muted = audio.setMuted(!audio.muted);
  hud.setMuted(muted);
}

function onKeydown(event) {
  if (event.defaultPrevented) return;
  const key = event.key;

  if (key === 'Escape') {
    if (selectedPerson !== null) {
      closePersonCard();
      event.preventDefault();
      return;
    }
    if (hud.isLegendOpen()) {
      hud.closeLegend();
      event.preventDefault();
      return;
    }
    if (hud.isCinema()) {
      hud.setCinema(false);
      event.preventDefault();
    }
    return;
  }

  /* Global shortcuts must not steal Space / Enter / arrows from native
   * controls, or fire while a dialog (legend / person card) owns focus. */
  if (selectedPerson !== null || hud.isLegendOpen()) return;
  const target = event.target;
  const interactive =
    target instanceof Element &&
    target.closest('button, a, input, select, textarea, [role="button"], [contenteditable="true"]');
  if (interactive) return;

  if (key === 'c' || key === 'C') {
    hud.setCinema(!hud.isCinema());
    event.preventDefault();
    return;
  }

  if (key === ' ' || key === 'Spacebar') {
    event.preventDefault();
    togglePlay();
    return;
  }

  if (key === 'm' || key === 'M') {
    event.preventDefault();
    toggleMute();
    return;
  }

  hud.keepActive();

  if (key === 'ArrowLeft') {
    event.preventDefault();
    selectChapter(current - 1);
  } else if (key === 'ArrowRight') {
    event.preventDefault();
    selectChapter(current + 1);
  }
}

function onResize() {
  if (!stage) return;
  const width = canvas.clientWidth || window.innerWidth;
  const height = canvas.clientHeight || window.innerHeight;
  stage.resize(width, height);
  if (hud) hud.positionUi();
  if (labels) labels.update();
  if (markers) markers.update(0);
  if (edgeLayer) edgeLayer.update();
}

function exposeDebug() {
  if (!window.__atlas) return;
  window.__atlas.getPlayback = () => ({
    playing: director ? director.isPlaying() : false,
    current,
    duration: CHAPTERS[current].duration,
    engineBeat: director ? director.getEngineBeat() : 0,
    visualBeat: director ? director.getVisualBeat() : 0,
    audioMode: audio ? audio.mode : 'none',
  });
  /* Headless verification hook: jump the director to an authored beat and let
   * the normal resync path restore the matching battle step. */
  window.__atlas.seekVisualBeat = (visualBeat) => {
    if (!director) return null;
    director.seekToVisual(visualBeat);
    return director.getVisualBeat();
  };
  /* Opening reveal hook (docs/DIRECTOR.md §5). Setting t = 0 must render a
   * flat sheet; t = 1 restores the ordinary relief. */
  window.__atlas.setOpeningProgress = (t) => (stage ? stage.setOpeningProgress(t) : 1);
  window.__atlas.getOpeningProgress = () => (stage ? stage.getOpeningProgress() : 1);
  /* Effective displayed relief across the plane, for proving t = 0 is flat. */
  window.__atlas.getHeightRange = () => {
    if (!terrainData || !stage) return null;
    let min = Infinity;
    let max = -Infinity;
    const N = 48;
    for (let i = 0; i <= N; i += 1) {
      for (let j = 0; j <= N; j += 1) {
        const x = (i / N - 0.5) * TW;
        const z = (j / N - 0.5) * TD;
        const y = terrainData.sampleHeight(x, z) * stage.getExaggeration();
        if (y < min) min = y;
        if (y > max) max = y;
      }
    }
    return {
      min: Number(min.toFixed(4)),
      max: Number(max.toFixed(4)),
      range: Number((max - min).toFixed(4)),
      exag: Number(stage.getExaggeration().toFixed(4)),
    };
  };
  window.__atlas.getBattleState = () => (stage ? stage.getBattleState() : null);
  window.__atlas.layers = { labels, markers, edge: edgeLayer };
  window.__atlas.story = story;
  window.__atlas.audio = audio;
  window.__atlas.score = score;
  window.__atlas.getMarkerScreen = (type, id) => markers.getMarker(type, id);
  window.__atlas.getMarkerCounts = () => markers.getCounts();
  window.__atlas.getLabelStats = () => labels.getStats();
  window.__atlas.getEdgeBadges = () => edgeLayer.getState();
  window.__atlas.selectPerson = (index, opts = {}) =>
    openPersonCard(Number(index), { focusClose: false, ...opts });
  window.__atlas.closePersonCard = () => closePersonCard();
  window.__atlas.getPersonCard = () => {
    if (selectedPerson === null || !personCardEls.card) return null;
    const r = personCardEls.card.getBoundingClientRect();
    return {
      index: selectedPerson,
      name: personCardEls.name ? personCardEls.name.textContent : '',
      role: personCardEls.role ? personCardEls.role.textContent : '',
      place: personCardEls.place ? personCardEls.place.textContent : '',
      status: personCardEls.status ? personCardEls.status.textContent : '',
      kicker: personCardEls.kicker ? personCardEls.kicker.textContent : '',
      hidden: personCardEls.card.hidden,
      open: personCardEls.card.classList.contains('is-open'),
      shot: stage ? stage.getShot() : null,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      returnView: personReturnView ? { shot: personReturnView.shot } : null,
    };
  };
  window.__atlas.projectLonLat = (lon, lat) => {
    if (!terrainData) return null;
    const p = lonLatToWorld(lon, lat);
    const y = terrainData.sampleHeight(p.x, p.z) * stage.getExaggeration() + 0.32;
    const v = new THREE.Vector3(p.x, y, p.z).project(stage.camera);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    return {
      world: [p.x, p.z],
      screen: [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h],
      ndc: [v.x, v.y, v.z],
    };
  };
  window.__atlas.getVisibleLabels = () =>
    Array.from(document.querySelectorAll('.sml-label[data-visible="1"]')).map((el) => {
      const main = el.querySelector('.sml-main');
      const sub = el.querySelector('.sml-sub');
      const r = el.getBoundingClientRect();
      return {
        id: el.dataset.labelId,
        kind: el.dataset.kind,
        text: main ? main.textContent : '',
        sub: sub ? sub.textContent : '',
        rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      };
    });
}

async function init() {
  let terrain;
  try {
    terrain = await loadTerrainData(demHiUrl, waterMaskUrl);
  } catch (error) {
    console.error(error);
    showFatal('地形数据载入失败。');
    return;
  }
  terrainData = terrain;

  hud = createHud({
    chapters: CHAPTERS,
    timeline: CHAPTER_TIMELINE,
    sealTexts: SEAL_TEXTS,
    onSelectChapter: selectChapter,
    onSelectShot: selectShot,
    onTogglePlay: togglePlay,
    onToggleMute: toggleMute,
    onBeforeOpenLegend: () => {
      if (selectedPerson !== null) closePersonCard({ flyBack: false });
    },
  });

  battleBoard = createBattleBoard(document.body);

  audio = createAudioEngine({ bpm: 60 });
  score = createScore(audio, { intensity: 0.35 });
  director = createDirector({
    engine: audio,
    onCue: handleCue,
    onTick: handleTick,
    onCinema: (on) => {
      setCinemaLock(on);
      if (hud && !on) hud.setPlaying(false);
      if (!on && score) score.stop();
    },
  });
  hud.setMuted(audio.muted);

  try {
    stage = createStage(canvas, terrain, {
      onTransitionStart: () => hud.setTransitioning(true),
      onTransitionEnd: () => hud.setTransitioning(false),
      onFrame: handleFrame,
    });
  } catch (error) {
    console.error(error);
    showFatal('WebGL 初始化失败。');
    return;
  }

  /*
   * Story actors ride the same terrain surface as the labels: sample the real
   * height, then apply the stage's current vertical exaggeration.
   */
  story = createStoryLayer({
    scene: stage.scene,
    camera: stage.camera,
    renderer: stage.renderer,
    sampleHeight: (x, z) => terrain.sampleHeight(x, z) * stage.getExaggeration(),
  });

  initPersonCard();
  setupLayers(terrain);

  current = 0;
  hud.setChapter(0, { animate: false });
  hud.setShot(CHAPTERS[0].shot);
  hud.setReady();

  applyChapterLayers(current);
  markers.update(0);

  stage.setNarrative(CHAPTERS[current]);
  stage.start(focusWorld(CHAPTERS[current]));
  onResize();
  exposeDebug();

  window.addEventListener('keydown', onKeydown);
  window.addEventListener('pointermove', () => hud.keepActive(), { passive: true });
  window.addEventListener('touchstart', () => hud.keepActive(), { passive: true });
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  requestAnimationFrame(() => {
    hud.setChapter(0, { animate: true });
  });
}

function siteRootPrefix() {
  /* living-atlas/index.html lives one level down; living-atlas/dist/index.html
   * lives two levels down. Both copies are self-contained and must reach the
   * repository-root pages (portal, legacy act-1, chongzhen) correctly. */
  return /\/dist\/(?:index\.html)?$/.test(window.location.pathname) ? '../../' : '../';
}

function showFatal(message) {
  document.querySelectorAll('.fatal-panel').forEach((el) => el.remove());
  const prefix = siteRootPrefix();
  const panel = document.createElement('div');
  panel.className = 'fatal-panel';
  panel.setAttribute('role', 'alert');
  const title = document.createElement('p');
  title.textContent = message;
  const note = document.createElement('p');
  note.className = 'fatal-note';
  note.textContent =
    '当前设备未能启用 WebGL 或地形数据载入失败。可打开旧版第一幕继续讲述（兼容回退），或返回总览选择其他内容。';
  const links = document.createElement('div');
  links.className = 'fatal-links';
  for (const [label, href] of [
    ['打开旧版第一幕（兼容回退）', `${prefix}act-1/index.html`],
    ['进入崇祯篇', `${prefix}chongzhen/index.html`],
    ['返回总览', `${prefix}index.html`],
  ]) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = label;
    links.append(a);
  }
  panel.append(title, note, links);
  document.body.append(panel);
}

init().catch((error) => {
  console.error(error);
  showFatal('舞台初始化失败。');
});
