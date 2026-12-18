/*
 * Act 1 coordinate projection — the single place SVG pixels become geography.
 *
 * The frozen Act 1 stage is a 1000 x 700 SVG; geo.js maps it to a 104 x 74
 * world, and the DEM frame maps that world onto lon 118.6..128.4 E /
 * lat 44.4..39.2 N.  W()/D() are imported rather than re-derived so this file
 * cannot drift from the displayed terrain.
 *
 * Self-check (unit values, using the exact functions below):
 *   赫图阿拉   (625, 361) -> { lon: 124.67788, lat: 41.72270 }
 *   沈阳       (493, 350) -> { lon: 123.43404, lat: 41.80000 }
 *   宁远       (215, 509) -> { lon: 120.81442, lat: 40.68270 }
 *
 * Cross-check against the real places: 沈阳 123.43/41.80, 宁远（兴城）
 * 120.72/40.62 — the frame was built from these Act 1 coordinates, not from
 * modern gazetteer values, so the projection is the authority here.
 */

import { GEO, TW, TD, W, D } from './geo.js';

/** The Act 1 SVG frame in pixels. */
export const SVG_FRAME = Object.freeze({
  x0: 0,
  y0: 0,
  x1: 1000,
  y1: 700,
  cx: 500,
  cy: 350,
});

/** svg (x, y) -> world (x, z), exactly W()/D(). */
export function svgToWorld(x, y) {
  return { x: W(x), z: D(y) };
}

/**
 * svg (x, y) -> { lon, lat }.
 * world x in [-TW/2, TW/2] -> lon [GEO.lon0, GEO.lon1]
 * world z in [-TD/2, TD/2] -> lat [GEO.lat1, GEO.lat0]
 */
export function svgToLonLat(x, y) {
  const wx = W(x);
  const wz = D(y);
  return {
    lon: GEO.lon0 + ((wx + TW / 2) / TW) * (GEO.lon1 - GEO.lon0),
    lat: GEO.lat1 - ((wz + TD / 2) / TD) * (GEO.lat1 - GEO.lat0),
  };
}

/** lon/lat -> svg (x, y); inverse of svgToLonLat for edge-pinning tests. */
export function lonLatToSvg(lon, lat) {
  const wx = ((lon - GEO.lon0) / (GEO.lon1 - GEO.lon0)) * TW - TW / 2;
  const wz = ((GEO.lat1 - lat) / (GEO.lat1 - GEO.lat0)) * TD - TD / 2;
  return { x: wx * 10 + 500, y: wz * 10 + 350 };
}

/**
 * Cast a ray from the map centre through a target SVG point and return where
 * it meets the 1000 x 700 frame border. Targets already outside the frame hit
 * the border first (t < 1); targets inside are extended to the border (t > 1).
 * This is the edge-pin used for people whose chapter location is off-map: the
 * bearing stays true, only the distance is truncated.
 *
 * @returns {{x:number, y:number, dirX:number, dirY:number}}
 */
export function frameEdgePoint(svgX, svgY) {
  const { x0, y0, x1, y1, cx, cy } = SVG_FRAME;
  let dx = svgX - cx;
  let dy = svgY - cy;
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) {
    /* Degenerate target: use the southern bearing rather than NaN. */
    dx = 0;
    dy = 1;
  }

  const candidates = [];
  if (dx < 0) candidates.push((x0 - cx) / dx);
  else if (dx > 0) candidates.push((x1 - cx) / dx);
  if (dy < 0) candidates.push((y0 - cy) / dy);
  else if (dy > 0) candidates.push((y1 - cy) / dy);

  let t = Infinity;
  for (const v of candidates) {
    if (Number.isFinite(v) && v > 0 && v < t) t = v;
  }
  if (!Number.isFinite(t)) t = 1;

  const x = cx + dx * t;
  const y = cy + dy * t;
  const len = Math.hypot(dx, dy) || 1;
  return { x, y, dirX: dx / len, dirY: dy / len };
}
