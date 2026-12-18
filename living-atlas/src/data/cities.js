/*
 * The 13 Act 1 cities.
 *
 * EXTRACTED VERBATIM from act-1/index.html (the frozen Act 1 reference build):
 * `n`, `x`, `y`, `t`, `big` are copied exactly. Names and coordinates must not
 * be reworded or rounded.
 *
 * `kind` is the Act 1 type: capital | fort | town | battle.
 * `priority` is the narrative label tier requested for the composite:
 *   capital 4 · battle 3 · fort 3 · town 2
 * (main.js adds the label-layer kind / sizing on top of these tiers.)
 *
 * `lon`/`lat` come from the same svg -> world -> GEO chain the terrain uses
 * (see projection.js), so markers and labels land exactly on the DEM.
 */

import { svgToLonLat } from './projection.js';

export const CITY_PRIORITY = Object.freeze({
  capital: 4,
  battle: 3,
  fort: 3,
  town: 2,
});

/* Verbatim Act 1 order, names and coordinates. */
const RAW = [
  { n: "科尔沁蒙古", x: 371, y: 101, t: "town", big: 1 },
  { n: "叶赫", x: 588, y: 194, t: "town" },
  { n: "开原", x: 555, y: 252, t: "town" },
  { n: "铁岭", x: 523, y: 293, t: "town" },
  { n: "沈阳", x: 493, y: 350, t: "fort", big: 1 },
  { n: "辽阳", x: 473, y: 421, t: "fort" },
  { n: "抚顺", x: 545, y: 339, t: "fort" },
  { n: "清河城", x: 589, y: 386, t: "town" },
  { n: "萨尔浒", x: 561, y: 343, t: "battle" },
  { n: "赫图阿拉", x: 625, y: 361, t: "capital", big: 1 },
  { n: "宽甸", x: 631, y: 494, t: "town" },
  { n: "宁远", x: 215, y: 509, t: "town" },
  { n: "锦州", x: 258, y: 444, t: "fort" }
];

/* Stable ids for the marker kit / labels; purely a key, never rendered. */
const IDS = [
  'korchin', 'yehe', 'kaiyuan', 'tieling', 'shenyang', 'liaoyang', 'fushun',
  'qinghe', 'sarhu', 'hetuala', 'kuandian', 'ningyuan', 'jinzhou',
];

export const CITIES = RAW.map((city, i) => {
  const { lon, lat } = svgToLonLat(city.x, city.y);
  return {
    id: IDS[i],
    n: city.n,
    x: city.x,
    y: city.y,
    t: city.t,
    big: city.big === 1,
    kind: city.t,
    priority: CITY_PRIORITY[city.t],
    lon,
    lat,
  };
});

/* Raw verbatim copy, exported for tests / re-extraction diffing. */
export const CITIES_RAW = RAW.map((city) => ({ ...city }));
