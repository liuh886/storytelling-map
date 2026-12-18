/*
 * Resolve PEOPLE[i].locs[chapter] (a place NAME) to a map position.
 *
 * Order:
 *   1. 未出生 is a visibility flag, never a coordinate.
 *   2. exact match against the 13 Act 1 city names;
 *   3. a small hand-authored alias table for the narrative phrases
 *      (建州境内, 抚顺城外, 随军 · 抚顺, 赫图阿拉后方, 辽东军中, 辽西 ...);
 *   4. a city name contained in the phrase (e.g. 沈阳（未出生）).
 *
 * In-frame aliases use Act 1 spot offsets (the same offsets the old app used),
 * so 抚顺城外 / 随军 · 抚顺 / 抚顺 itself do not stack on one pixel.
 *
 * Off-frame places (北京, 陕西, 湖广, 皮岛/朝鲜, 广东, 福建, 浙江, 河间) are
 * NOT invented in-frame coordinates.  We project their real lon/lat through
 * the Act 1 frame, cast a ray from the map centre and keep the true bearing,
 * truncating the distance at the 1000 x 700 border.  `label*` is inset a
 * little toward the centre so the DOM label box is not clipped by the frame
 * edge; `edge*` is exactly on the border for the chevron.
 */

import { CITIES } from './cities.js';
import { SVG_FRAME, svgToLonLat, lonLatToSvg, frameEdgePoint } from './projection.js';

const CITY_BY_NAME = new Map(CITIES.map((city) => [city.n, city]));
const LABEL_INSET = 0.84;

/* In-frame aliases. `x`/`y` are Act 1 SVG pixels (matching PEOPLE.spots). */
const IN_FRAME = [
  { match: /建州境内/, x: 610, y: 330, place: '建州境内' },
  { match: /抚顺城外/, x: 552, y: 330, place: '抚顺城外' },
  { match: /随军/, x: 560, y: 350, place: '抚顺' },
  { match: /赫图阿拉后方/, x: 640, y: 340, place: '赫图阿拉后方' },
  { match: /赫图阿拉/, x: 600, y: 370, place: '赫图阿拉' }, // e.g. 赫图阿拉 · 幼子
  { match: /辽东军中/, x: 470, y: 330, place: '辽东军中' },
  { match: /辽西/, x: 240, y: 470, place: '辽西' },
];

/* Off-frame aliases. The lon/lat are the real-world bearing targets; only the
 * ray is truncated to the frame, never re-aimed at a convenient city. */
const OFF_FRAME = [
  { match: /北京/, lon: 116.40, lat: 39.90, place: '北京' },
  { match: /河间肃宁/, lon: 115.90, lat: 38.40, place: '河间肃宁' },
  { match: /湖广/, lon: 114.30, lat: 30.50, place: '湖广' },
  { match: /广东东莞/, lon: 113.70, lat: 23.00, place: '广东东莞' },
  { match: /福建邵武/, lon: 117.50, lat: 27.30, place: '福建邵武' },
  { match: /福建泉州/, lon: 118.60, lat: 24.90, place: '福建泉州' },
  { match: /浙江杭州/, lon: 120.20, lat: 30.30, place: '浙江杭州' },
  { match: /陕西/, lon: 109.80, lat: 37.00, place: '陕西' },
  { match: /皮岛/, lon: 124.60, lat: 39.10, place: '皮岛' },
  { match: /朝鲜/, lon: 125.50, lat: 39.00, place: '朝鲜' },
];

function inFrame(x, y, place, hidden) {
  const { lon, lat } = svgToLonLat(x, y);
  return {
    hidden,
    outside: false,
    unresolved: false,
    place,
    svgX: x,
    svgY: y,
    lon,
    lat,
    edgeSvgX: x,
    edgeSvgY: y,
    edgeLon: lon,
    edgeLat: lat,
    labelSvgX: x,
    labelSvgY: y,
    labelLon: lon,
    labelLat: lat,
  };
}

function offFrame(lon, lat, place, hidden) {
  const target = lonLatToSvg(lon, lat);
  const edge = frameEdgePoint(target.x, target.y);
  const { cx, cy } = SVG_FRAME;
  const labelX = cx + (edge.x - cx) * LABEL_INSET;
  const labelY = cy + (edge.y - cy) * LABEL_INSET;
  const e = svgToLonLat(edge.x, edge.y);
  const l = svgToLonLat(labelX, labelY);
  return {
    hidden,
    outside: true,
    unresolved: false,
    place,
    svgX: target.x,
    svgY: target.y,
    lon,
    lat,
    edgeSvgX: edge.x,
    edgeSvgY: edge.y,
    edgeLon: e.lon,
    edgeLat: e.lat,
    labelSvgX: labelX,
    labelSvgY: labelY,
    labelLon: l.lon,
    labelLat: l.lat,
  };
}

let warned = false;

/**
 * @param {string} loc one PEOPLE[i].locs[chapter]
 * @returns {{
 *   hidden:boolean, outside:boolean, unresolved:boolean, place:string,
 *   svgX:number, svgY:number, lon:number, lat:number,
 *   edgeSvgX:number, edgeSvgY:number, edgeLon:number, edgeLat:number,
 *   labelSvgX:number, labelSvgY:number, labelLon:number, labelLat:number
 * }}
 */
export function resolvePersonLocation(loc) {
  const text = String(loc == null ? '' : loc).trim();
  const hidden = text.includes('未出生');
  const stripped = text
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();

  /* 1) exact city name */
  const exact = CITY_BY_NAME.get(stripped) || CITY_BY_NAME.get(text);
  if (exact) return inFrame(exact.x, exact.y, exact.n, hidden);

  /* 2) narrative alias, in-frame first */
  for (const alias of IN_FRAME) {
    if (alias.match.test(text)) return inFrame(alias.x, alias.y, alias.place, hidden);
  }

  /* 3) off-frame place with a real bearing */
  for (const alias of OFF_FRAME) {
    if (alias.match.test(text)) return offFrame(alias.lon, alias.lat, alias.place, hidden);
  }

  /* 4) a city name inside the phrase (e.g. 沈阳（未出生）) */
  const base = stripped.split('·')[0].trim();
  const contained = CITIES.find((city) => base.includes(city.n) || text.includes(city.n));
  if (contained) return inFrame(contained.x, contained.y, contained.n, hidden);

  /* 5) Never silently drop: keep the name, pin it to the frame's south edge. */
  if (!warned) {
    warned = true;
    console.warn(`[people-locations] unresolved location "${text}" — pinning to frame edge`);
  }
  return offFrame(124.6, 39.1, stripped || text, hidden);
}

/* Exported for documentation / QA tables. */
export const PEOPLE_LOCATION_ALIASES = Object.freeze({
  inFrame: IN_FRAME.map((a) => ({ pattern: String(a.match), place: a.place, x: a.x, y: a.y })),
  offFrame: OFF_FRAME.map((a) => ({ pattern: String(a.match), place: a.place, lon: a.lon, lat: a.lat })),
});
