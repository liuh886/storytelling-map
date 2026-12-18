/*
 * Story-motion paths — real Act 1 geography, resolved once and sampled by
 * arc length.
 *
 * Every control point is either a city from src/data/cities.js (looked up by
 * id, never retyped) or a vertex of an existing Act 1 route (narrative.js /
 * act-1/index.html ROUTES, COUNTERS, ATTACKS_1618, alliance).  No new
 * geography is invented here: where a path has to bend, it bends through the
 * same SVG vertices the frozen Act 1 map already draws.
 *
 * A path is:
 *   { id, points: [{lon,lat}], lengthKm, samples, cumulative, worldLength }
 *
 * `samples` is a dense Catmull-Rom resampling of the control points and
 * `cumulative` its haversine arc-length table.  samplePath() therefore moves
 * at a constant speed along the drawn line instead of accelerating through
 * long segments and crawling through short ones.
 *
 * Heading convention: radians about +Y in the map plane.
 *   0 = +Z (south), +PI/2 = +X (east).  This is exactly the angle an
 *   Object3D.rotation.y needs to point local +Z along the direction of travel.
 */

import { CITIES } from '../data/cities.js';
import { svgToLonLat } from '../data/projection.js';

const CITY_BY_ID = new Map(CITIES.map((city) => [city.id, city]));

const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ helpers */

function cityPoint(id) {
  const city = CITY_BY_ID.get(id);
  if (!city) throw new Error(`paths: unknown city id "${id}"`);
  return { lon: city.lon, lat: city.lat };
}

function resolvePoint(point) {
  if (typeof point === 'string') return cityPoint(point);
  if (Array.isArray(point)) {
    if (point.length !== 2) throw new Error('paths: svg point must be [x, y]');
    return svgToLonLat(point[0], point[1]);
  }
  if (point && Number.isFinite(point.lon) && Number.isFinite(point.lat)) {
    return { lon: point.lon, lat: point.lat };
  }
  throw new Error('paths: control point must be a city id, [svgX, svgY] or {lon,lat}');
}

function haversineKm(a, b) {
  const R = 6371.0088;
  const dLat = (b.lat - a.lat) * DEG;
  const dLon = (b.lon - a.lon) * DEG;
  const la1 = a.lat * DEG;
  const la2 = b.lat * DEG;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/* Uniform Catmull-Rom through the control points.  Endpoints are duplicated,
 * so the first and last control points are reproduced exactly. */
function catmullRom(points, perSegment = 28) {
  if (points.length === 0) return [];
  if (points.length === 1) return [points[0]];
  if (points.length === 2) {
    const out = [];
    for (let s = 0; s <= perSegment; s++) {
      const t = s / perSegment;
      out.push({
        lon: points[0].lon + (points[1].lon - points[0].lon) * t,
        lat: points[0].lat + (points[1].lat - points[0].lat) * t,
      });
    }
    return out;
  }

  const out = [];
  const n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];
    const steps = i === n - 2 ? perSegment + 1 : perSegment;
    for (let s = 0; s < steps; s++) {
      const t = s / perSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const lon =
        0.5 *
        (2 * p1.lon +
          (-p0.lon + p2.lon) * t +
          (2 * p0.lon - 5 * p1.lon + 4 * p2.lon - p3.lon) * t2 +
          (-p0.lon + 3 * p1.lon - 3 * p2.lon + p3.lon) * t3);
      const lat =
        0.5 *
        (2 * p1.lat +
          (-p0.lat + p2.lat) * t +
          (2 * p0.lat - 5 * p1.lat + 4 * p2.lat - p3.lat) * t2 +
          (-p0.lat + 3 * p1.lat - 3 * p2.lat + p3.lat) * t3);
      out.push({ lon, lat });
    }
  }
  return out;
}

function definePath(id, rawPoints, meta = {}) {
  const control = rawPoints.map(resolvePoint);
  const samples = catmullRom(control, meta.perSegment ?? 28);

  const cumulative = [0];
  let total = 0;
  for (let i = 1; i < samples.length; i++) {
    total += haversineKm(samples[i - 1], samples[i]);
    cumulative.push(total);
  }

  /* Approximate world length (world x/z units) for callers that want a
   * speed in the scene's own units: 104 world units span 9.8 degrees lon at
   * the map's mean latitude.  The actor layer does not need it for motion
   * (motion is a function of beat), but it is handy for dust scaling. */
  const worldLength = Math.hypot(
    (control[control.length - 1].lon - control[0].lon) * 105,
    (control[control.length - 1].lat - control[0].lat) * 122
  );

  return {
    id,
    points: control,
    samples,
    cumulative,
    lengthKm: Math.round(total * 10) / 10,
    worldLength,
    meta,
  };
}

/* Arc-length lookup: largest i with cumulative[i] <= target. */
function indexAtDistance(path, targetKm) {
  const cum = path.cumulative;
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= targetKm) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function headingAt(path, i) {
  const samples = path.samples;
  const a = samples[Math.max(0, i - 1)];
  const b = samples[Math.min(samples.length - 1, i + 1)];
  const cosLat = Math.cos(((a.lat + b.lat) * 0.5) * DEG);
  const dx = (b.lon - a.lon) * cosLat;
  const dz = -(b.lat - a.lat); /* north is -Z in world space */
  if (Math.abs(dx) < 1e-12 && Math.abs(dz) < 1e-12) return 0;
  return Math.atan2(dx, dz);
}

/**
 * Smooth, constant-speed sample of a path.
 *
 * @param {object} path  one of the exported polylines
 * @param {number} t01   progress in [0, 1]
 * @returns {{lon:number, lat:number, heading:number, km:number}}
 */
export function samplePath(path, t01) {
  if (!path || !path.samples || path.samples.length === 0) {
    return { lon: 0, lat: 0, heading: 0, km: 0 };
  }
  const t = Number.isFinite(t01) ? Math.min(1, Math.max(0, t01)) : 0;
  const total = path.cumulative[path.cumulative.length - 1];
  if (total <= 0) {
    const p = path.samples[0];
    return { lon: p.lon, lat: p.lat, heading: headingAt(path, 0), km: 0 };
  }
  const target = total * t;
  const i = indexAtDistance(path, target);
  const j = Math.min(path.samples.length - 1, i + 1);
  const a = path.samples[i];
  const b = path.samples[j];
  const seg = path.cumulative[j] - path.cumulative[i];
  const f = seg > 0 ? (target - path.cumulative[i]) / seg : 0;
  return {
    lon: a.lon + (b.lon - a.lon) * f,
    lat: a.lat + (b.lat - a.lat) * f,
    heading: headingAt(path, i),
    km: Math.round(target * 10) / 10,
  };
}

/* ------------------------------------------------------------------- paths */
/* Act 1 1619 west route (沈阳 → 抚顺 → 萨尔浒), verbatim vertices. */
export const shenyangToFushunToSarhu = definePath('shenyangToFushunToSarhu', [
  'shenyang', [520, 344], 'fushun', [558, 342], 'sarhu',
], { perSegment: 24 });

/* Act 1 1619 north route (开原 → 尚间崖), verbatim vertices + defeat point. */
export const kaiyuanNorth = definePath('kaiyuanNorth', [
  'kaiyuan', [548, 290], [543, 320], [545, 312], [548, 304],
], { perSegment: 24 });

/* Act 1 1619 east route (宽甸 → 阿布达里冈), verbatim vertices + defeat point. */
export const kuandianEast = definePath('kuandianEast', [
  'kuandian', [624, 430], [610, 395], [604, 380], [608, 388], [612, 394],
], { perSegment: 24 });

/* 南路李如柏出清河 (act-1 south route bends through the same 580,404 retreat
 * mark the ink overlay stamps). */
export const qingheSouth = definePath('qingheSouth', [
  'qinghe', [583, 400], [572, 389], [565, 370], [565, 355],
], { perSegment: 24 });

/* 赫图阿拉 → 萨尔浒: the Jin main body; matches COUNTERS.west's final bend. */
export const hetuAlaToSarhu = definePath('hetuAlaToSarhu', [
  'hetuala', [617, 355], [600, 350], [580, 346], [565, 344], 'sarhu',
], { perSegment: 24 });

/* 萨尔浒 → 尚间崖: COUNTERS.north vertices, then the 尚间崖 defeat point. */
export const sarhuToShangjian = definePath('sarhuToShangjian', [
  'sarhu', [558, 338], [550, 330], [545, 326], [542, 322], [545, 312], [548, 304],
], { perSegment: 24 });

/* 尚间崖 → 阿布达里冈: north victory to east interception. */
export const shangjianToAbudali = definePath('shangjianToAbudali', [
  [548, 304], [552, 320], [560, 340], [575, 352], [595, 368], [606, 380], [612, 394],
], { perSegment: 24 });

/* 赫图阿拉 → 阿布达里冈: COUNTERS.east vertices + defeat point. */
export const hetuAlaToAbudali = definePath('hetuAlaToAbudali', [
  'hetuala', [620, 366], [612, 372], [606, 377], [602, 381], [608, 388], [612, 394],
], { perSegment: 24 });

/* 后金哨骑 shadowing the southern column's retreat (580,404 is the ink
 * overlay's 退 mark). */
export const jinScoutsToSouth = definePath('jinScoutsToSouth', [
  'hetuala', [612, 368], [600, 378], [590, 388], [580, 404],
], { perSegment: 24 });

/* Retreat legs — the same roads run backwards. */
export const westRetreat = definePath('westRetreat', [
  'sarhu', [558, 342], 'fushun', [520, 344], 'shenyang',
], { perSegment: 24 });

export const northRetreat = definePath('northRetreat', [
  [548, 304], [545, 312], [543, 320], [548, 290], 'kaiyuan',
], { perSegment: 24 });

export const eastRetreat = definePath('eastRetreat', [
  [612, 394], [608, 388], [604, 380], [610, 395], [624, 430], 'kuandian',
], { perSegment: 24 });

export const southRetreat = definePath('southRetreat', [
  [565, 355], [565, 370], [572, 389], [580, 404], 'qinghe',
], { perSegment: 24 });

/* 1618 七大恨: 赫图阿拉 → 抚顺 → 清河. */
export const hetuAlaToFushun = definePath('hetuAlaToFushun', [
  'hetuala', [617, 355], [600, 348], [580, 344], 'sarhu', [552, 340], 'fushun',
], { perSegment: 24 });

export const fushunToQinghe = definePath('fushunToQinghe', [
  'fushun', [560, 355], [575, 370], 'qinghe',
], { perSegment: 20 });

/* 1616 北联蒙古: the Act 1 alliance arc (617,352 → 385,106) to 科尔沁. */
export const hetuAlaToKorchin = definePath('hetuAlaToKorchin', [
  'hetuala', [600, 330], [500, 185], [420, 120], 'korchin',
], { perSegment: 26 });

/* 统一女真: 赫图阿拉 → 叶赫 (九部联军's approach road, reversed). */
export const hetuAlaToYehe = definePath('hetuAlaToYehe', [
  'hetuala', [618, 330], [610, 290], [600, 240], 'yehe',
], { perSegment: 24 });

export const yeheToHetuAla = definePath('yeheToHetuAla', [
  'yehe', [600, 240], [610, 290], [618, 330], 'hetuala',
], { perSegment: 24 });

/* 古勒山 approach — a short northern lift out of 赫图阿拉; it ends well
 * inside the Act 1 frame and invents no place name. */
export const hetualaMeet = definePath('hetualaMeet', [
  'hetuala', [622, 352], [618, 342], [615, 332],
], { perSegment: 14 });

/* 九部联军's road ends on the same 古勒山 meeting point, then runs home. */
export const yeheToMeet = definePath('yeheToMeet', [
  'yehe', [600, 240], [610, 290], [616, 318], [615, 332],
], { perSegment: 22 });

export const meetToYehe = definePath('meetToYehe', [
  [615, 332], [616, 318], [610, 290], [600, 240], 'yehe',
], { perSegment: 22 });

/* 第一章 local campaign: a short move out of 赫图阿拉's west gate. */
export const hetualaLocal = definePath('hetualaLocal', [
  'hetuala', [618, 358], [612, 352], [606, 356], [610, 364],
], { perSegment: 12 });

/* 尾声 chain: 赫图阿拉 → 沈阳 → 辽阳. */
export const jinConquest1621 = definePath('jinConquest1621', [
  'hetuala', [617, 355], [600, 348], 'sarhu', 'fushun', [520, 344], 'shenyang',
  [480, 390], 'liaoyang',
], { perSegment: 24 });

/* 1626 宁远: 辽阳 → 锦州 → 宁远. */
export const jinToNingyuan = definePath('jinToNingyuan', [
  'liaoyang', 'jinzhou', 'ningyuan',
], { perSegment: 30 });

/* 1621 沈阳/辽阳 fall: a short leg from 沈阳 into 辽阳 for the second beat. */
export const shenyangToLiaoyang = definePath('shenyangToLiaoyang', [
  'shenyang', [482, 386], 'liaoyang',
], { perSegment: 18 });

/* ----------------------------------------------------------------- exports */

export const PATHS = Object.freeze({
  shenyangToFushunToSarhu,
  kaiyuanNorth,
  kuandianEast,
  qingheSouth,
  hetuAlaToSarhu,
  sarhuToShangjian,
  shangjianToAbudali,
  hetuAlaToAbudali,
  jinScoutsToSouth,
  westRetreat,
  northRetreat,
  eastRetreat,
  southRetreat,
  hetuAlaToFushun,
  fushunToQinghe,
  hetuAlaToKorchin,
  hetuAlaToYehe,
  yeheToHetuAla,
  hetualaMeet,
  yeheToMeet,
  meetToYehe,
  hetualaLocal,
  jinConquest1621,
  jinToNingyuan,
  shenyangToLiaoyang,
});

export function pathById(id) {
  const path = PATHS[id];
  if (!path) throw new Error(`paths: unknown path "${id}"`);
  return path;
}

export default PATHS;
