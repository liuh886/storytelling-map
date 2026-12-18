/*
 * Static narrative geometry extracted from the frozen act-1/index.html.
 * SVG coordinates stay in the 1000 x 700 Act 1 frame; W()/D() is the only
 * transform into the world. No text, no re-authoring.
 *
 *  - TERRS: six Later-Jin territory stages (act-1 .terr paths / TERRS).
 *  - MING_POLY: the static Ming sphere wash path (act-1).
 *  - ROUTES / COUNTERS: the 1619 four Ming advances and three Jin counters.
 *  - ATTACKS_1618: the two 1618 gold attacks.
 *  - RIVER_PATHS: the five Act 1 river polylines and their brush widths.
 */

import { W, D } from '../data/geo.js';

export const TERRS = [
  [[566, 330], [628, 303], [689, 330], [699, 397], [648, 438], [582, 417], [556, 377]],
  [[541, 296], [612, 222], [714, 242], [786, 323], [745, 431], [612, 464], [546, 411], [520, 350]],
  [[510, 256], [633, 148], [776, 175], [888, 283], [847, 444], [673, 491], [541, 444], [480, 363]],
  [[536, 323], [571, 262], [673, 202], [796, 242], [888, 296], [837, 458], [653, 485], [541, 438], [520, 384]],
  [[485, 303], [541, 215], [643, 141], [776, 175], [888, 283], [847, 444], [673, 491], [536, 444], [480, 370]],
  [[444, 323], [541, 215], [643, 141], [776, 175], [888, 283], [847, 444], [673, 498], [551, 518], [439, 471], [423, 390]],
];

export const MING_POLY = [
  [0, 0], [551, 0], [530, 237], [508, 293], [469, 340], [434, 375],
  [414, 429], [387, 476], [356, 502], [343, 539], [343, 700], [0, 700],
];

export const ROUTES = [
  { id: 'west', points: [[493, 350], [520, 344], [545, 339], [558, 342]] },
  { id: 'north', points: [[555, 252], [548, 290], [543, 320]] },
  { id: 'east', points: [[631, 494], [624, 430], [610, 395], [604, 380]] },
  { id: 'south', points: [[473, 421], [530, 400], [572, 389]] },
];

export const COUNTERS = [
  { id: 'west', points: [[617, 355], [595, 350], [578, 346], [565, 344]] },
  { id: 'north', points: [[558, 338], [550, 330], [545, 326], [542, 322]] },
  { id: 'east', points: [[620, 366], [612, 372], [606, 377], [602, 381]] },
];

export const ATTACKS_1618 = [
  { id: 'a', points: [[617, 355], [590, 348], [568, 343], [552, 340]] },
  { id: 'b', points: [[620, 368], [610, 375], [600, 380], [594, 383]] },
];

export const RIVER_PATHS = [
  { baseWidth: 1.35, points: [[658, 320], [612, 330], [545, 339], [510, 346], [493, 350], [459, 361], [434, 384]] },
  { baseWidth: 1.8, points: [[566, 148], [546, 222], [523, 283], [485, 330], [449, 363], [429, 417], [398, 464], [370, 502], [357, 532]] },
  { baseWidth: 1.15, points: [[653, 374], [624, 369], [592, 357], [563, 346]] },
  { baseWidth: 1.5, points: [[985, 343], [888, 390], [776, 451], [673, 478], [631, 494], [592, 565], [584, 613]] },
  { baseWidth: 1.15, points: [[582, 411], [528, 419], [473, 421], [444, 438], [431, 415]] },
];

export function toWorld(p) {
  return { x: W(p[0]), z: D(p[1]) };
}

export function polyToWorld(poly) {
  return poly.map(toWorld);
}

/* Catmull-Rom through world points, sampled for projection. */
export function sampleWorldCurve(worldPts, samplesPerSpan = 8) {
  const out = [];
  const n = worldPts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = worldPts[Math.max(0, i - 1)];
    const p1 = worldPts[i];
    const p2 = worldPts[i + 1];
    const p3 = worldPts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < samplesPerSpan; s++) {
      const t = s / samplesPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        z: 0.5 * ((2 * p1.z) + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
      });
    }
  }
  out.push(worldPts[n - 1]);
  return out;
}
