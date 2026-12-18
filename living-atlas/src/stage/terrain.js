/*
 * High-resolution terrain data, multi-scale.
 *
 * dem-hi.png (1536 x 1104, value/255 * 2800 m) is the same SRTM grid as the
 * Act 1 256 x 184 DEM, six times refined. The lon/lat correspondence is
 * identical to geo.js (lon 118.6–128.4E, lat 39.2–44.4N, north at row 0), so
 * every Act 1 city / route coordinate still lands on the same ground.
 *
 * The height mapping is exactly geo.js' elevToH(); shot exaggeration is
 * applied later in the GPU, so cities never move in x/z.
 *
 * Outputs:
 *   dataTexture  RGBA16F  R=display height, G=elevation m, B=sea mask
 *   levels[]     RGBA16F  R=dh/dx, G=dh/dz (per world unit), B=elevation m,
 *                         A=ridge prominence [0,1]
 *                full / 1-in-4 / 1-in-16 grids. The terrain fragment shader
 *                blends them by shot detail so 全景 reads the big folds and
 *                特写 releases the full-resolution relief.
 */

import * as THREE from 'three';
import { elevToH, TW, TD } from '../data/geo.js';

const SEA_HEIGHT = -0.55;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image failed: ${url}`));
    img.src = url;
  });
}

function pixelsOf(img) {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function makeTexture(data, w, h) {
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export async function loadTerrainData(demUrl, waterUrl) {
  const [demImg, waterImg] = await Promise.all([loadImage(demUrl), loadImage(waterUrl)]);
  const w = demImg.width;
  const h = demImg.height;
  const dem = pixelsOf(demImg);
  const water = pixelsOf(waterImg);

  if (waterImg.width !== w || waterImg.height !== h) {
    throw new Error('water mask does not match DEM grid');
  }

  const heights = new Float32Array(w * h);
  const elevations = new Float32Array(w * h);
  const data = new Uint16Array(w * h * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;

  for (let row = 0; row < h; row++) {
    const srcRow = h - 1 - row; // v=0 is south
    for (let col = 0; col < w; col++) {
      const si = (srcRow * w + col) * 4;
      const elev = (dem.data[si] / 255) * 2800;
      const sea = water.data[si] > 128;
      const height = sea ? SEA_HEIGHT : elevToH(elev);
      const idx = row * w + col;
      heights[idx] = height;
      elevations[idx] = sea ? 0 : elev;
      const o = idx * 4;
      data[o] = toHalf(height);
      data[o + 1] = toHalf(sea ? 0 : elev);
      data[o + 2] = toHalf(sea ? 1 : 0);
      data[o + 3] = toHalf(0);
    }
  }

  const texture = makeTexture(data, w, h);

  /* -------- multi-scale gradient / elevation / ridge levels -------- */
  function boxAverage(step) {
    const lw = Math.max(1, Math.floor(w / step));
    const lh = Math.max(1, Math.floor(h / step));
    const hAvg = new Float32Array(lw * lh);
    const eAvg = new Float32Array(lw * lh);
    for (let r = 0; r < lh; r++) {
      for (let c = 0; c < lw; c++) {
        let hs = 0;
        let es = 0;
        let n = 0;
        for (let dy = 0; dy < step; dy++) {
          const rr = r * step + dy;
          if (rr >= h) break;
          for (let dx = 0; dx < step; dx++) {
            const cc = c * step + dx;
            if (cc >= w) break;
            const idx = rr * w + cc;
            hs += heights[idx];
            es += elevations[idx];
            n++;
          }
        }
        hAvg[r * lw + c] = hs / n;
        eAvg[r * lw + c] = es / n;
      }
    }
    return { hAvg, eAvg, lw, lh };
  }

  function makeLevel(step) {
    const { hAvg, eAvg, lw, lh } = boxAverage(step);
    const stepX = TW / lw;
    const stepZ = TD / lh;
    const out = new Uint16Array(lw * lh * 4);
    const samples = new Float32Array(lw * lh * 4); // gx, gz, elev, ridge

    const hAt = (r, c) => hAvg[Math.min(lh - 1, Math.max(0, r)) * lw + Math.min(lw - 1, Math.max(0, c))];

    /* 5x5 box blur at this level for a scale-robust ridge prominence. */
    const blur = new Float32Array(lw * lh);
    for (let r = 0; r < lh; r++) {
      for (let c = 0; c < lw; c++) {
        let s = 0;
        let n = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            s += hAt(r + dy, c + dx);
            n++;
          }
        }
        blur[r * lw + c] = s / n;
      }
    }

    for (let r = 0; r < lh; r++) {
      for (let c = 0; c < lw; c++) {
        const hL = hAt(r, c - 1);
        const hR = hAt(r, c + 1);
        const hN = hAt(r + 1, c);
        const hS = hAt(r - 1, c);
        const hC = hAt(r, c);
        const gx = (hR - hL) / (2 * stepX);
        const gz = (hS - hN) / (2 * stepZ);
        const prom = hC - blur[r * lw + c];
        const ridge = Math.min(1, Math.max(0, 0.5 + prom * 7.0));
        const idx = r * lw + c;
        samples[idx * 4] = gx;
        samples[idx * 4 + 1] = gz;
        samples[idx * 4 + 2] = eAvg[idx];
        samples[idx * 4 + 3] = ridge;
        out[idx * 4] = toHalf(gx);
        out[idx * 4 + 1] = toHalf(gz);
        out[idx * 4 + 2] = toHalf(eAvg[idx]);
        out[idx * 4 + 3] = toHalf(ridge);
      }
    }

    return { texture: makeTexture(out, lw, lh), width: lw, height: lh, stepX, stepZ, samples };
  }

  const levels = [makeLevel(1), makeLevel(4), makeLevel(16)];

  function sampleHeight(x, z) {
    let u = (x + TW * 0.5) / TW;
    let v = 0.5 - z / TD;
    u = Math.min(1, Math.max(0, u));
    v = Math.min(1, Math.max(0, v));
    const fx = u * (w - 1);
    const fy = v * (h - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const a = heights[y0 * w + x0];
    const b = heights[y0 * w + x1];
    const c = heights[y1 * w + x0];
    const d = heights[y1 * w + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  function sampleElevation(x, z) {
    let u = (x + TW * 0.5) / TW;
    let v = 0.5 - z / TD;
    u = Math.min(1, Math.max(0, u));
    v = Math.min(1, Math.max(0, v));
    const fx = u * (w - 1);
    const fy = v * (h - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const a = elevations[y0 * w + x0];
    const b = elevations[y0 * w + x1];
    const c = elevations[y1 * w + x0];
    const d = elevations[y1 * w + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  return {
    texture,
    levels,
    width: w,
    height: h,
    heights,
    elevations,
    sampleHeight,
    sampleElevation,
  };
}
