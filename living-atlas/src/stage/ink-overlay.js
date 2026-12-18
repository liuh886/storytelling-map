/*
 * 花青 ink overlay.
 *
 * Screen-space 2D canvas above the WebGL stage and below the HUD. Rivers,
 * territory borders, Ming advances and Jin counterattacks are projected from
 * the Act 1 SVG geometry at the real terrain height, then stroked with
 * constant CSS-pixel widths. This guarantees the 1.2–3px 花青 river lines and
 * the gold/vermilion narrative borders survive every shot scale, while the
 * translucent territory fills live in the terrain shader.
 */

import * as THREE from 'three';
import {
  RIVER_PATHS, TERRS, MING_POLY, ROUTES, COUNTERS, ATTACKS_1618,
  polyToWorld, sampleWorldCurve, toWorld,
} from './narrative.js';

const HUAQING = '#29425c';
const GOLD = '#a5761a';
const GOLD_LIGHT = '#c9962e';
const VERMILION = '#a33327';
const INK = '#2b2417';
const SILK_HIGH = '#fbf8f1';

const REDUCED_MOTION =
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/*
 * 萨尔浒六步的路线状态（DIRECTOR.md §4）。
 *
 * The four Ming advances are ROUTES west/north/east/south. Each is broken on
 * its historical day; the Jin counter (COUNTERS) only exists for the three
 * columns that were destroyed. 李如柏's southern column withdrew, so it gets a
 * small 退 chip instead of an ink ✕ (the narrative never calls it a defeat).
 *
 * Coordinates are the Act 1 SVG frame, exactly where act-1/index.html stamps
 * its result badges.
 */
const DEFEATS = {
  west: { step: 1, x: 545, y: 362, glyph: '✕', counter: true },
  north: { step: 2, x: 548, y: 304, glyph: '✕', counter: true },
  east: { step: 3, x: 612, y: 394, glyph: '✕', counter: true },
  south: { step: 4, x: 580, y: 404, glyph: '退', counter: false },
};

/* 题签 anchor for the two steps that are not tied to a single defeat point. */
const STEP_ANCHOR = {
  0: { x: 561, y: 343 }, /* 萨尔浒 / four-prong convergence */
  5: { x: 625, y: 361 }, /* 赫图阿拉 */
};

const ROUTE_DRAW_MS = 900; /* docs/DIRECTOR.md §2: 墨线描绘 900ms */
const ROUTE_STAGGER_MS = 90;
const COUNTER_DRAW_MS = 900;
const DIM_MS = 600;
const MARK_MS = 380;
/*
 * A step lasts six authored beats. The film stretches 78 authored beats over
 * 200s, so one authored beat is 200000/78 ms; the 题签 holds for 6 of them.
 */
const LABEL_HOLD_MS = (200000 / 78) * 6;
const LABEL_FADE_IN_MS = 200;
const LABEL_FADE_MS = 600;

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

function easeInk(t) {
  /* ink-stroke easing: quick bite, then settle */
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeSilk(t) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function densify(points, closed, perEdge = 6) {
  const out = [];
  const n = points.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    for (let s = 0; s < perEdge; s++) {
      const t = s / perEdge;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function createInkOverlay(canvas, opts) {
  const { camera, sampleHeight, getExag, getShot, getDetail } = opts;
  const ctx = canvas.getContext('2d');

  let width = 1;
  let height = 1;
  let dpr = 1;
  let chapter = { terr: 0, routes: false, attack: false };

  const rivers = RIVER_PATHS.map((river) => ({
    width: river.baseWidth,
    world: sampleWorldCurve(river.points.map((p) => toWorld(p)), 7),
  }));
  const jinWorld = TERRS.map((poly) => polyToWorld(poly));
  const mingWorld = polyToWorld(MING_POLY);
  const routes = ROUTES.map((r) => ({ id: r.id, world: densify(polyToWorld(r.points), false, 8) }));
  const counters = COUNTERS.map((r) => ({ id: r.id, world: sampleWorldCurve(polyToWorld(r.points), 8) }));
  const attacks = ATTACKS_1618.map((r) => ({ id: r.id, world: sampleWorldCurve(polyToWorld(r.points), 8) }));

  const counterById = new Map(counters.map((c) => [c.id, c]));

  /*
   * Battle state. Before the first battle-step all four advances are hidden;
   * each step progressively breaks one route while the matching gold counter
   * draws. Every field is a small deterministic tween so a seek can rebuild
   * the target state instantly instead of replaying steps 1…n.
   */
  const battle = { step: -1, active: false, label: '', labelSince: 0 };

  function resetRouteState(r) {
    r.progress = 0;
    r.progressFrom = 0;
    r.progressTo = 0;
    r.drawStart = null;
    r.opacity = 0.9;
    r.opacityFrom = 0.9;
    r.opacityTo = 0.9;
    r.opacityStart = null;
    r.defeated = false;
    r.markAlpha = 0;
    r.markFrom = 0;
    r.markTo = 0;
    r.markStart = null;
    r.markScale = 1;
  }

  function resetCounterState(c) {
    c.progress = 0;
    c.progressFrom = 0;
    c.progressTo = 0;
    c.drawStart = null;
  }

  for (const r of routes) {
    resetRouteState(r);
    const defeat = DEFEATS[r.id];
    if (defeat) {
      const world = toWorld([defeat.x, defeat.y]);
      r.defeat = {
        step: defeat.step,
        glyph: defeat.glyph,
        hasCounter: defeat.counter,
        world,
        stub: [r.world[r.world.length - 1], world],
      };
    } else {
      r.defeat = null;
    }
    r.counter = r.defeat && r.defeat.hasCounter ? counterById.get(r.id) || null : null;
  }
  for (const c of counters) resetCounterState(c);

  const stepAnchorWorld = [0, 1, 2, 3, 4, 5].map((step) => {
    if (STEP_ANCHOR[step]) return toWorld([STEP_ANCHOR[step].x, STEP_ANCHOR[step].y]);
    const r = routes.find((route) => route.defeat && route.defeat.step === step);
    return r ? r.defeat.world : toWorld([STEP_ANCHOR[0].x, STEP_ANCHOR[0].y]);
  });

  function clearBattleState() {
    battle.step = -1;
    battle.active = false;
    battle.label = '';
    battle.labelSince = 0;
    for (const r of routes) resetRouteState(r);
    for (const c of counters) resetCounterState(c);
  }

  const scratch = new THREE.Vector3();

  function project(x, y, z) {
    scratch.set(x, y, z).project(camera);
    if (scratch.z < -1 || scratch.z > 1) return null;
    const sx = (scratch.x * 0.5 + 0.5) * width;
    const sy = (-scratch.y * 0.5 + 0.5) * height;
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;
    return { x: sx, y: sy };
  }

  function screenPath(points, exag) {
    const out = [];
    for (const p of points) {
      const y = sampleHeight(p.x, p.z) * exag + 0.12;
      const s = project(p.x, y, p.z);
      if (s) out.push(s);
    }
    return out;
  }

  function path(pts, closed) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (closed) ctx.closePath();
    ctx.stroke();
  }

  function arrowHead(a, b, size, filled, color) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    const tipX = b.x + ux * size * 0.6;
    const tipY = b.y + uy * size * 0.6;
    const baseX = tipX - ux * size;
    const baseY = tipY - uy * size;
    const half = size * 0.38;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + px * half, baseY + py * half);
    ctx.lineTo(baseX - px * half, baseY - py * half);
    ctx.closePath();
    if (filled) {
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }

  /* Stroke the first `fraction` of a projected polyline; returns true at 1. */
  function strokePartial(pts, fraction) {
    if (pts.length < 2 || fraction <= 0) return false;
    if (fraction >= 0.999) {
      path(pts, false);
      return true;
    }
    let total = 0;
    const segs = [];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      const len = Math.hypot(dx, dy);
      segs.push({ a: pts[i - 1], b: pts[i], len });
      total += len;
    }
    if (total <= 0) return false;
    let target = total * fraction;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const seg of segs) {
      if (target <= 0) break;
      if (target >= seg.len) {
        ctx.lineTo(seg.b.x, seg.b.y);
        target -= seg.len;
      } else {
        const t = target / seg.len;
        ctx.lineTo(seg.a.x + (seg.b.x - seg.a.x) * t, seg.a.y + (seg.b.y - seg.a.y) * t);
        target = 0;
        break;
      }
    }
    ctx.stroke();
    return false;
  }

  function isDefeatedAt(step, id) {
    const defeat = DEFEATS[id];
    return !!defeat && step >= defeat.step;
  }

  function updateBattle(now) {
    for (const r of routes) {
      if (r.drawStart != null) {
        if (now < r.drawStart) {
          r.progress = r.progressFrom;
        } else {
          const t = clamp01((now - r.drawStart) / ROUTE_DRAW_MS);
          r.progress = r.progressFrom + (r.progressTo - r.progressFrom) * easeInk(t);
          if (t >= 1) {
            r.progress = r.progressTo;
            r.drawStart = null;
          }
        }
      }

      if (r.opacityStart != null) {
        const t = clamp01((now - r.opacityStart) / DIM_MS);
        r.opacity = r.opacityFrom + (r.opacityTo - r.opacityFrom) * easeSilk(t);
        if (t >= 1) {
          r.opacity = r.opacityTo;
          r.opacityStart = null;
        }
      }

      if (r.markStart != null) {
        const t = clamp01((now - r.markStart) / MARK_MS);
        const e = easeInk(t);
        r.markAlpha = r.markFrom + (r.markTo - r.markFrom) * e;
        r.markScale = 0.65 + 0.35 * e;
        if (t >= 1) {
          r.markAlpha = r.markTo;
          r.markScale = 1;
          r.markStart = null;
        }
      }

      if (r.counter && r.counter.drawStart != null) {
        const c = r.counter;
        const t = clamp01((now - c.drawStart) / COUNTER_DRAW_MS);
        c.progress = c.progressFrom + (c.progressTo - c.progressFrom) * easeInk(t);
        if (t >= 1) {
          c.progress = c.progressTo;
          c.drawStart = null;
        }
      }
    }
  }

  /**
   * Set the battle step (0..5, or -1 to clear).
   *
   * Forward playback animates the newly broken route; a seek / backward jump
   * is rebuilt immediately so the map never replays 1→n. Passing the same
   * step twice is a no-op (idempotent), so a resync can safely re-apply it.
   */
  function setBattleStep(index, opts = {}) {
    const step = Number.isInteger(index) ? index : -1;
    if (step < 0) {
      clearBattleState();
      return;
    }

    if (battle.active && battle.step === step) {
      if (opts.label && opts.label !== battle.label) {
        battle.label = opts.label;
        battle.labelSince = performance.now();
      }
      return;
    }

    const now = performance.now();
    const prev = battle.step;
    const sequential = prev >= 0 && step === prev + 1;
    /* First step animates only on a clean forward entry from the pre-battle
     * state. Any jump (including prev < 0 && step > 0) is restored instantly. */
    const immediate =
      !!opts.immediate || REDUCED_MOTION || (prev < 0 && step > 0) || (prev >= 0 && !sequential);

    battle.step = step;
    battle.active = true;
    battle.label = opts.label || battle.label || '';
    battle.labelSince = now;

    routes.forEach((r, routeIndex) => {
      const defeated = isDefeatedAt(step, r.id);
      const wasDefeated = r.defeated;

      if (immediate) {
        r.progress = 1;
        r.progressFrom = 1;
        r.progressTo = 1;
        r.drawStart = null;
      } else if (step === 0) {
        r.progress = 0;
        r.progressFrom = 0;
        r.progressTo = 1;
        r.drawStart = now + routeIndex * ROUTE_STAGGER_MS;
      } else {
        /* Forward step: the advances are already inked; do not redraw them. */
        r.progress = 1;
        r.progressFrom = 1;
        r.progressTo = 1;
        r.drawStart = null;
      }

      const targetOpacity = defeated ? 0.4 : 0.9;
      if (immediate) {
        r.opacity = targetOpacity;
        r.opacityFrom = targetOpacity;
        r.opacityTo = targetOpacity;
        r.opacityStart = null;
      } else if (defeated && !wasDefeated) {
        r.opacityFrom = r.opacity;
        r.opacityTo = targetOpacity;
        r.opacityStart = now;
      } else if (!defeated) {
        r.opacityFrom = r.opacity;
        r.opacityTo = 0.9;
        r.opacityStart = now;
      }

      if (immediate) {
        r.markAlpha = defeated ? 1 : 0;
        r.markFrom = r.markAlpha;
        r.markTo = r.markAlpha;
        r.markStart = null;
        r.markScale = 1;
      } else if (defeated && !wasDefeated) {
        r.markFrom = 0;
        r.markTo = 1;
        r.markAlpha = 0;
        r.markScale = 0.65;
        r.markStart = now + 220;
      } else if (!defeated) {
        r.markAlpha = 0;
        r.markFrom = 0;
        r.markTo = 0;
        r.markStart = null;
        r.markScale = 1;
      }

      if (r.counter) {
        const counterTarget = defeated && r.defeat.hasCounter ? 1 : 0;
        if (immediate) {
          r.counter.progress = counterTarget;
          r.counter.progressFrom = counterTarget;
          r.counter.progressTo = counterTarget;
          r.counter.drawStart = null;
        } else if (counterTarget === 1 && (!wasDefeated || r.counter.progress < 1)) {
          r.counter.progress = 0;
          r.counter.progressFrom = 0;
          r.counter.progressTo = 1;
          r.counter.drawStart = now;
        } else if (counterTarget === 0) {
          resetCounterState(r.counter);
        }
      }

      r.defeated = defeated;
    });
  }

  /**
   * Deterministic variant: drive step `index` with an external 0..1 phase.
   * Used when a caller wants the reveal tied to the film clock instead of
   * real time; it never replays prior steps.
   */
  function setBattleProgress(index, t01, opts = {}) {
    const step = Number.isInteger(index) ? index : -1;
    const t = clamp01(Number(t01) || 0);
    if (step < 0) {
      clearBattleState();
      return;
    }
    if (!battle.active || battle.step !== step) {
      setBattleStep(step, { immediate: true, label: opts.label });
    } else if (opts.label) {
      battle.label = opts.label;
      battle.labelSince = performance.now();
    }

    if (step === 0) {
      routes.forEach((r, i) => {
        const local = clamp01((t - i * 0.07) / 0.82);
        r.progress = easeInk(local);
        r.progressFrom = r.progress;
        r.progressTo = r.progress;
        r.drawStart = null;
      });
      return;
    }

    routes.forEach((r) => {
      r.progress = 1;
      r.progressFrom = 1;
      r.progressTo = 1;
      r.drawStart = null;
      if (!r.defeat || r.defeat.step !== step) return;
      const dim = easeSilk(clamp01(t / 0.72));
      r.opacity = 0.9 + (0.4 - 0.9) * dim;
      r.opacityFrom = r.opacity;
      r.opacityTo = r.opacity;
      r.opacityStart = null;
      const mark = easeInk(clamp01(t / 0.5));
      r.markAlpha = mark;
      r.markFrom = mark;
      r.markTo = mark;
      r.markStart = null;
      r.markScale = 0.65 + 0.35 * mark;
      if (r.counter && r.defeat.hasCounter) {
        r.counter.progress = easeInk(clamp01(t / 0.85));
        r.counter.progressFrom = r.counter.progress;
        r.counter.progressTo = r.counter.progress;
        r.counter.drawStart = null;
      }
    });
  }

  function drawDefeatMark(s, glyph, alpha, scale) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (glyph === '✕') {
      const size = 6.5 * scale;
      /* cream halo keeps the ink cross legible over the 青绿 terrain */
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = SILK_HIGH;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(s.x - size, s.y - size);
      ctx.lineTo(s.x + size, s.y + size);
      ctx.moveTo(s.x + size, s.y - size);
      ctx.lineTo(s.x - size, s.y + size);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(s.x - size, s.y - size);
      ctx.lineTo(s.x + size, s.y + size);
      ctx.moveTo(s.x + size, s.y - size);
      ctx.lineTo(s.x - size, s.y + size);
      ctx.stroke();
    } else {
      const radius = 9 * scale;
      ctx.globalAlpha = alpha * 0.94;
      ctx.fillStyle = SILK_HIGH;
      ctx.beginPath();
      ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = '700 11px "Noto Serif SC", "Songti SC", "SimSun", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(glyph, s.x, s.y + 0.5);
    }
    ctx.restore();
  }

  function drawBattleLabel(now, exag) {
    if (!battle.active || !battle.label) return;
    const elapsed = now - battle.labelSince;
    let alpha = 1;
    if (elapsed < LABEL_FADE_IN_MS) alpha = elapsed / LABEL_FADE_IN_MS;
    if (elapsed > LABEL_HOLD_MS) {
      alpha *= Math.max(0, 1 - (elapsed - LABEL_HOLD_MS) / LABEL_FADE_MS);
    }
    if (alpha <= 0.01) return;

    const anchor = stepAnchorWorld[battle.step];
    if (!anchor) return;
    const y = sampleHeight(anchor.x, anchor.z) * exag + 0.12;
    const s = project(anchor.x, y, anchor.z);
    if (!s) return;

    ctx.save();
    ctx.font = '600 12px "Noto Serif SC", "Songti SC", "SimSun", serif';
    const text = battle.label;
    const padX = 9;
    const boxH = 22;
    const boxW = ctx.measureText(text).width + padX * 2;
    /*
     * At 全景 the city labels cluster around 萨尔浒 / 赫图阿拉, so the two
     * overview steps tuck the slip off to the side (connected by a leader);
     * the close steps sit directly above their defeat point.
     */
    const OVERVIEW_OFFSET = {
      0: { dx: -114, dy: -60 },
      5: { dx: 110, dy: 30 },
    };
    const offset = OVERVIEW_OFFSET[battle.step] || { dx: 0, dy: -24 };
    let bx = s.x + offset.dx - boxW / 2;
    let by = s.y + offset.dy - boxH / 2;
    bx = Math.min(width - boxW - 6, Math.max(6, bx));
    by = Math.min(height - boxH - 6, Math.max(6, by));

    /* hairline leader from the slip edge to the action */
    const edgeX = Math.min(bx + boxW, Math.max(bx, s.x));
    const edgeY = Math.min(by + boxH, Math.max(by, s.y));
    ctx.globalAlpha = alpha * 0.5;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(edgeX, edgeY);
    ctx.lineTo(s.x, s.y - 4);
    ctx.stroke();

    /* paper slip */
    ctx.globalAlpha = alpha * 0.94;
    ctx.fillStyle = SILK_HIGH;
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);
    ctx.fillStyle = VERMILION;
    ctx.fillRect(bx, by, 2.5, boxH);

    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + padX, by + boxH / 2 + 0.5);
    ctx.restore();
  }

  function drawBattleRoutes(exag) {
    if (!battle.active) return;
    const close = clamp((getShot() - 1) / 2, 0, 1);
    const routeWidth = 2.2 + 0.4 * close; /* 2.2 全景 → 2.6 近景 */
    const counterWidth = 2.4;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    /* Ming advances: ink while alive, 40% vermilion once broken. */
    for (const r of routes) {
      const pts = screenPath(r.world, exag);
      if (pts.length < 2) continue;
      ctx.strokeStyle = r.defeated ? VERMILION : INK;
      ctx.globalAlpha = r.opacity;
      ctx.lineWidth = routeWidth;
      ctx.setLineDash([6, 4]);
      const full = strokePartial(pts, r.progress);
      if (full) {
        ctx.setLineDash([]);
        ctx.globalAlpha = r.opacity * 0.95;
        arrowHead(pts[pts.length - 2], pts[pts.length - 1], 9, false, r.defeated ? VERMILION : INK);
      }
      ctx.setLineDash([]);

      /* short ink hook: the column's last reach to its defeat point */
      if (r.defeat && r.markAlpha > 0.01) {
        const stubPts = screenPath(r.defeat.stub, exag);
        if (stubPts.length >= 2) {
          ctx.globalAlpha = 0.55 * r.markAlpha;
          ctx.strokeStyle = VERMILION;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([3, 3]);
          path(stubPts, false);
          ctx.setLineDash([]);
        }
      }
    }

    /* Jin counter-moves: gold, 2.4px, filled arrow, drawn on after the break. */
    for (const c of counters) {
      if (c.progress <= 0.001) continue;
      const pts = screenPath(c.world, exag);
      if (pts.length < 2) continue;
      ctx.globalAlpha = 0.96;
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = counterWidth;
      ctx.setLineDash([]);
      const full = strokePartial(pts, c.progress);
      if (full) arrowHead(pts[pts.length - 2], pts[pts.length - 1], 10, true, GOLD);
    }

    /* defeat / retreat marks */
    for (const r of routes) {
      if (!r.defeat || r.markAlpha <= 0.01) continue;
      const world = r.defeat.world;
      const y = sampleHeight(world.x, world.z) * exag + 0.12;
      const s = project(world.x, y, world.z);
      if (s) drawDefeatMark(s, r.defeat.glyph, r.markAlpha, r.markScale);
    }

    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  function drawRivers(exag) {
    const shot = getShot();
    const close = clamp((shot - 1) / 2, 0, 1);
    const scale = 1 + 0.55 * close;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const river of rivers) {
      const pts = screenPath(river.world, exag);
      if (pts.length < 2) continue;
      const w = river.width * scale;

      /* wet edge */
      ctx.globalAlpha = 0.17;
      ctx.strokeStyle = HUAQING;
      ctx.lineWidth = w + 1.1;
      ctx.setLineDash([]);
      path(pts, false);

      /* core */
      ctx.globalAlpha = 0.68;
      ctx.lineWidth = w;
      path(pts, false);
    }
    ctx.globalAlpha = 1;
  }

  function drawBorders(exag) {
    const jin = jinWorld[Math.min(TERRS.length - 1, Math.max(0, chapter.terr ?? 0))];
    const jinPts = screenPath(densify(jin, true, 7), exag);
    const mingPts = screenPath(densify(mingWorld, true, 7), exag);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    /* 明：极淡暖赭水洗（5–6%，在 shader 里），边界 1.5px 朱砂虚线 @70%。 */
    if (mingPts.length > 2) {
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = VERMILION;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 5]);
      path(mingPts, true);
    }

    if (jinPts.length > 2) {
      /* 1px 绢缝：先铺一道宽绢色，再压 1.6px 金边 @90%。 */
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = SILK_HIGH;
      ctx.lineWidth = 3.6;
      path(jinPts, true);

      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 1.6;
      path(jinPts, true);
    }
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  function drawRoutes(exag) {
    /* 萨尔浒 owns its own per-step route state; before step 0 the four
     * advances stay hidden even though the chapter flags routes=true. */
    if (chapter.battle) {
      drawBattleRoutes(exag);
      return;
    }
    if (!chapter.routes && !chapter.attack) return;
    const close = clamp((getShot() - 1) / 2, 0, 1);
    const dash = [6, 4];

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (chapter.routes) {
      /* Ming four advances: 墨色 dashed, 2.2px (coordinator P4). */
      ctx.strokeStyle = INK;
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 2.2 + 0.25 * close;
      ctx.setLineDash(dash);
      for (const r of routes) {
        const pts = screenPath(r.world, exag);
        path(pts, false);
        if (pts.length > 1) {
          ctx.setLineDash([]);
          arrowHead(pts[pts.length - 2], pts[pts.length - 1], 9, false, INK);
          ctx.setLineDash(dash);
        }
      }
      ctx.setLineDash([]);

      /* Jin three counters: gold solid, 2.4px, filled arrow. */
      ctx.strokeStyle = GOLD;
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.4 + 0.25 * close;
      for (const r of counters) {
        const pts = screenPath(r.world, exag);
        path(pts, false);
        if (pts.length > 1) arrowHead(pts[pts.length - 2], pts[pts.length - 1], 10, true, GOLD);
      }
    }

    if (chapter.attack) {
      ctx.strokeStyle = GOLD;
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.4 + 0.25 * close;
      for (const r of attacks) {
        const pts = screenPath(r.world, exag);
        path(pts, false);
        if (pts.length > 1) arrowHead(pts[pts.length - 2], pts[pts.length - 1], 10, true, GOLD);
      }
    }

    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!width || !height) return;
    const exag = getExag();
    const now = performance.now();
    if (battle.active) updateBattle(now);
    drawRivers(exag);
    drawBorders(exag);
    drawRoutes(exag);
    if (battle.active) drawBattleLabel(now, exag);
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  function resize(w, h, pixelRatio) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    dpr = pixelRatio;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }

  function setChapter(config) {
    chapter = config || chapter;
    if (!chapter.battle) clearBattleState();
  }

  function getBattleState() {
    return {
      step: battle.step,
      active: battle.active,
      label: battle.label,
      chapterBattle: !!chapter.battle,
      routes: routes.map((r) => ({
        id: r.id,
        progress: Number(r.progress.toFixed(3)),
        opacity: Number(r.opacity.toFixed(3)),
        defeated: !!r.defeated,
        markAlpha: Number(r.markAlpha.toFixed(3)),
        counter: r.counter ? Number(r.counter.progress.toFixed(3)) : null,
      })),
    };
  }

  function sample(x, y) {
    const px = Math.round(clamp(x, 0, width - 1) * dpr);
    const py = Math.round(clamp(y, 0, height - 1) * dpr);
    const d = ctx.getImageData(px, py, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }

  function sample3(x, y) {
    const px = Math.round(clamp(x, 0, width - 1) * dpr);
    const py = Math.round(clamp(y, 0, height - 1) * dpr);
    const d = ctx.getImageData(px - 1, py - 1, 3, 3).data;
    const out = [];
    for (let i = 0; i < 9; i++) out.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3] / 255]);
    return out;
  }

  return {
    draw,
    resize,
    setChapter,
    setBattleStep,
    setBattleProgress,
    resetBattle: clearBattleState,
    getBattleState,
    sample,
    sample3,
    getSize: () => ({ width, height, dpr }),
  };
}
