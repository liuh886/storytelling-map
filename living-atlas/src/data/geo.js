/*
 * Geographic / temporal frame and terrain sampling helpers.
 *
 * EXTRACTED VERBATIM from act-1/index.html (the frozen Act 1 reference build):
 * GEO, TW/TD/SEGX/SEGZ, W(x), D(y), smooth(t), loadDEM/elevAt/heightMetersAt/
 * elevToH/heightAt. The only adaptation is that the DEM image URL is injected
 * instead of hard-coded, so Vite can inline it in the single-file build.
 *
 * Coordinate correspondence MUST NOT be changed: svg (x,y) -> world (x,z) via
 * W/D, world fits x in [-52,52], z in [-37,37], and the DEM is sampled over
 * lon 118.6-128.4 E / lat 39.2-44.4 N exactly as Act 1 does.
 */

/* ---- coordinate frame: svg stage is 1000 x 700, world is 104 x 74 ---- */
export function W(x){ return (x - 500) / 10; }        /* svg x -> world x */
export function D(y){ return (y - 350) / 10; }        /* svg y -> world z */

export function smooth(t){ t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }

/*
 * Real terrain: SRTM DEM (OpenDEM / Terrain Tiles family).
 * assets/dem.png is a 256x184 grayscale grid baked at build time from SRTM
 * elevation tiles (value = elev / 2800 * 255).
 */
export const GEO = { lon0: 118.6, lon1: 128.4, lat0: 39.2, lat1: 44.4 };

/* World terrain size and tessellation, used by the stage geometry. */
export const TW = 104;
export const TD = 74;
export const SEGX = 150;
export const SEGZ = 106;

/* DEM lives in module scope, mirroring the single DEM variable in Act 1. */
let DEM = null; /* { data:Uint8ClampedArray, w, h } */

export function getDEM(){ return DEM; }

/* Mirror of act-1 loadDEM(). Resolves with the DEM (or null on failure). */
export function loadDEM(url){
  return new Promise(function(resolve){
    var img = new Image();
    img.onload = function(){
      try {
        var cv = document.createElement("canvas");
        cv.width = img.width; cv.height = img.height;
        var cx = cv.getContext("2d", { willReadFrequently: true });
        cx.drawImage(img, 0, 0);
        DEM = { data: cx.getImageData(0, 0, cv.width, cv.height).data, w: cv.width, h: cv.height };
      } catch(e) { DEM = null; }
      resolve(DEM);
    };
    img.onerror = function(){ DEM = null; resolve(null); };
    img.src = url;
  });
}

export function elevAt(lon, lat){
  if(!DEM) return null;
  var fx = (lon - GEO.lon0) / (GEO.lon1 - GEO.lon0) * (DEM.w - 1);
  var fy = (GEO.lat1 - lat) / (GEO.lat1 - GEO.lat0) * (DEM.h - 1);
  fx = Math.max(0, Math.min(DEM.w - 1.001, fx));
  fy = Math.max(0, Math.min(DEM.h - 1.001, fy));
  var x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  function px(xx, yy){ return DEM.data[(yy * DEM.w + xx) * 4] / 255 * 2800; }
  return px(x0, y0) * (1 - tx) * (1 - ty) + px(x0 + 1, y0) * tx * (1 - ty)
       + px(x0, y0 + 1) * (1 - tx) * ty + px(x0 + 1, y0 + 1) * tx * ty;
}

export function heightMetersAt(x, z){
  var lon = GEO.lon0 + (x + TW / 2) / TW * (GEO.lon1 - GEO.lon0);
  var lat = GEO.lat1 - (z + TD / 2) / TD * (GEO.lat1 - GEO.lat0);
  return elevAt(lon, lat);
}

export function elevToH(e){
  if(e === null || e === undefined) return 0.3;
  if(e <= 2) return -0.55;                       /* sea / bay floor */
  return Math.pow(e / 2600, 0.60) * 3.9 + e * 0.00035;
}

export function heightAt(x, z){
  var e = heightMetersAt(x, z);
  if(e !== null){
    var h = elevToH(e);
    if(e > 2) h += Math.sin(x * 0.85 + z * 0.6) * Math.cos(z * 0.9 - x * 0.3) * 0.035; /* micro relief */
    return h;
  }
  var h = 0.35
    + Math.sin(x * 0.32) * Math.cos(z * 0.27) * 0.16
    + Math.sin(x * 0.13 + 1.7) * Math.cos(z * 0.11 + 0.6) * 0.2;
  var r = smooth((x - 31) / 19);
  h += r * r * 4.4 * (0.72 + 0.28 * Math.sin(z * 0.45 + 1.2));
  var rn = smooth((-z - 17) / 15);
  h += rn * rn * 1.9;
  var dse = Math.sqrt((x - 43) * (x - 43) + (z - 15) * (z - 15));
  h += Math.max(0, 2.1 - dse * 0.15);
  if (x < -30 && z > 12) h = Math.min(h, -0.55);
  return h;
}
