/*
 * The 8 Act 1 army stacks.
 *
 * EXTRACTED VERBATIM from act-1/index.html (the frozen Act 1 reference build):
 * colour, side (明 / 金), SVG position and stack count. The original array is
 * `[color, side, x, y, count]`; here it is named so the integration cannot
 * transpose x/y by accident.
 *
 * `sideKey` is the marker-kit spelling (jin | ming); `side` stays the frozen
 * Chinese character. Positions go through the same svg -> GEO projection as
 * cities and people.
 *
 * Old-app meaning of the stack: the count is how many soldier figures were
 * drawn, not a numeric strength. It is kept for fidelity.
 */

import { svgToLonLat } from './projection.js';

const RAW = [
  ["#a33327", "明", 478, 332, 6],
  ["#a33327", "明", 543, 232, 5],
  ["#a33327", "明", 458, 436, 5],
  ["#a33327", "明", 618, 478, 5],
  ["#a33327", "明", 538, 326, 4],
  ["#c9962e", "金", 606, 344, 6],
  ["#c9962e", "金", 600, 378, 5],
  ["#c9962e", "金", 578, 352, 6],
];

export const ARMIES = RAW.map(([color, side, x, y, count], i) => {
  const { lon, lat } = svgToLonLat(x, y);
  return {
    id: `army-${i}`,
    color,
    side,
    sideKey: side === '金' ? 'jin' : 'ming',
    x,
    y,
    count,
    lon,
    lat,
  };
});

export const ARMIES_RAW = RAW.map((a) => a.slice());
