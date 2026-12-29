#!/usr/bin/env python3
"""
Verify the rebuilt v5 living-atlas assets (living-atlas/src/assets/) against
known real-world elevations. The legacy v4 page (act-1/) was removed on
2026-12-18; this script only validates living-atlas/src/assets/.

The DEM is decoded the same way the historical act-1 and the v5 stage do:

    fx = (lon - 118.6) / (128.4 - 118.6) * (w - 1)
    fy = (44.4 - lat)  / (44.4 - 39.2)  * (h - 1)
    elevation = bilinear(R channel / 255 * 2800)

Run:
    python tools/verify_assets.py

Exit code 0 = every check passed; 1 = at least one failure.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

LON0, LON1 = 118.6, 128.4
LAT0, LAT1 = 39.2, 44.4
DEM_W, DEM_H = 256, 184
HI_W, HI_H = 1536, 1104
MAX_ELEV_M = 2800.0
HI_DEM_BUDGET_BYTES = 1_500_000

REPO_ROOT = Path(__file__).resolve().parents[1]
ASSETS = REPO_ROOT / "living-atlas" / "src" / "assets"
DEM_PATH = ASSETS / "dem.png"
BASEMAP_PATH = ASSETS / "basemap.jpg"
PORTRAIT_PATH = ASSETS / "nurhaci.webp"
PREVIEW_PATH = REPO_ROOT / "tools" / "preview_hillshade.png"
DEM_HI_PATH = ASSETS / "dem-hi.png"
WATER_MASK_PATH = ASSETS / "water-mask.png"
PREVIEW_HI_PATH = REPO_ROOT / "tools" / "preview_hillshade_hi.png"

# name, lon, lat, expected low, expected high, tolerance
CITY_CHECKS = [
    ("Shenyang 沈阳", 123.43, 41.80, 54, 54, 80),
    ("Fushun 抚顺", 123.96, 41.88, 82, 82, 80),
    ("Hetu Ala 赫图阿拉", 124.83, 41.72, 279, 279, 80),
    ("Sarhu 萨尔浒", 124.10, 41.83, 173, 173, 80),
    ("Changbai 长白山主峰区", 128.08, 42.00, 2200, 2400, 250),
    ("Ningyuan 宁远/兴城", 120.72, 40.62, 12, 12, 80),
]

# Points that are sea in the frame; the DEM should read ~0 m.
OCEAN_CHECKS = [
    ("Liaodong Bay 辽东湾", 121.60, 40.10),
    ("Yellow Sea 黄海", 123.00, 39.60),
]

# High-res water mask: 255 = sea/open water, 0 = land.
WATER_CHECKS = [
    ("Liaodong Bay 辽东湾", 121.60, 40.10, 255),
    ("Yellow Sea 黄海", 123.00, 39.60, 255),
    ("Shenyang 沈阳", 123.43, 41.80, 0),
    ("Hetu Ala 赫图阿拉", 124.83, 41.72, 0),
]


def elev_at(levels: np.ndarray, lon: float, lat: float) -> float:
    """Exact Python port of the historical act-1 elevAt() decoder."""
    h, w = levels.shape
    fx = (lon - LON0) / (LON1 - LON0) * (w - 1)
    fy = (LAT1 - lat) / (LAT1 - LAT0) * (h - 1)
    fx = max(0.0, min(w - 1.001, fx))
    fy = max(0.0, min(h - 1.001, fy))
    x0, y0 = math.floor(fx), math.floor(fy)
    tx, ty = fx - x0, fy - y0

    def px(xx: int, yy: int) -> float:
        return float(levels[yy, xx]) / 255.0 * MAX_ELEV_M

    return (
        px(x0, y0) * (1 - tx) * (1 - ty)
        + px(x0 + 1, y0) * tx * (1 - ty)
        + px(x0, y0 + 1) * (1 - tx) * ty
        + px(x0 + 1, y0 + 1) * tx * ty
    )


def nearest_at(levels: np.ndarray, lon: float, lat: float) -> int:
    """Nearest-pixel sample for categorical data such as the water mask."""
    h, w = levels.shape
    fx = (lon - LON0) / (LON1 - LON0) * (w - 1)
    fy = (LAT1 - lat) / (LAT1 - LAT0) * (h - 1)
    x = min(w - 1, max(0, int(math.floor(fx + 0.5))))
    y = min(h - 1, max(0, int(math.floor(fy + 0.5))))
    return int(levels[y, x])


def uv_fraction(lon: float, lat: float) -> tuple[float, float]:
    """Normalised frame UV, shared by dem-hi.png and water-mask.png."""
    return (
        (lon - LON0) / (LON1 - LON0),
        (LAT1 - lat) / (LAT1 - LAT0),
    )


def check_file(path: Path, label: str) -> list[str]:
    if not path.exists():
        return [f"{label}: MISSING at {path}"]
    if path.stat().st_size < 1000:
        return [f"{label}: suspiciously small ({path.stat().st_size} bytes)"]
    return []


def main() -> int:
    failures: list[str] = []

    print("=" * 78)
    print("Living Atlas v5 asset verification")
    print(f"assets: {ASSETS}")
    print("=" * 78)

    # -- presence / bytes --------------------------------------------------
    for path, label in [
        (DEM_PATH, "dem.png"),
        (BASEMAP_PATH, "basemap.jpg"),
        (PORTRAIT_PATH, "nurhaci.webp"),
        (DEM_HI_PATH, "dem-hi.png"),
        (WATER_MASK_PATH, "water-mask.png"),
    ]:
        failures.extend(check_file(path, label))

    if not DEM_PATH.exists():
        for msg in failures:
            print("FAIL:", msg)
        return 1

    # -- DEM structure -----------------------------------------------------
    with Image.open(DEM_PATH) as im:
        im.load()
        dem_mode, dem_size = im.mode, im.size
        rgb = np.asarray(im.convert("RGB"), dtype=np.uint8)
    levels = rgb[..., 0]  # browser reads the R channel

    print(
        f"\n[dem.png] mode={dem_mode} size={dem_size[0]}x{dem_size[1]} "
        f"bytes={DEM_PATH.stat().st_size}"
    )
    if dem_size != (DEM_W, DEM_H):
        failures.append(f"dem.png size {dem_size}, expected {(DEM_W, DEM_H)}")
    if dem_mode != "L":
        failures.append(f"dem.png mode {dem_mode}, expected grayscale L")

    elev = levels.astype(np.float32) / 255.0 * MAX_ELEV_M
    water_frac = float((elev <= 2.0).mean())
    print(
        f"[dem.png] decoded elevation: min={elev.min():.0f} m "
        f"max={elev.max():.0f} m mean={elev.mean():.0f} m "
        f"sea<=2m={water_frac * 100:.1f}%"
    )
    if elev.max() < 2000:
        failures.append(f"DEM max {elev.max():.0f} m < 2000 m (Changbai missing?)")
    if water_frac < 0.05:
        failures.append(f"DEM sea fraction {water_frac:.1%} < 5% (no bay/sea?)")

    # -- known-coordinate spot checks -------------------------------------
    print("\nKnown-coordinate spot checks (bilinear elevAt, as in index.html)")
    print("-" * 78)
    print(
        f"{'location':<24} {'lon':>7} {'lat':>6} {'expected':>13} "
        f"{'actual':>8} {'diff':>7} {'tol':>5}  result"
    )
    print("-" * 78)
    for name, lon, lat, lo, hi, tol in CITY_CHECKS:
        actual = elev_at(levels, lon, lat)
        if lo == hi:
            expected_txt = f"{lo:.0f} m"
            diff = actual - lo
            ok = abs(diff) <= tol
        else:
            expected_txt = f"{lo:.0f}-{hi:.0f} m"
            diff = 0.0 if lo <= actual <= hi else (
                actual - lo if actual < lo else actual - hi
            )
            ok = (lo - tol) <= actual <= (hi + tol)
        verdict = "PASS" if ok else "FAIL"
        if not ok:
            failures.append(
                f"{name}: {actual:.0f} m outside {expected_txt} +/-{tol} m"
            )
        print(
            f"{name:<24} {lon:>7.2f} {lat:>6.2f} {expected_txt:>13} "
            f"{actual:>7.0f} {diff:>+7.0f} {tol:>5.0f}  {verdict}"
        )

    # -- ocean checks ------------------------------------------------------
    print("\nSea checks (should be ~0 m, clamped at 0):")
    for name, lon, lat in OCEAN_CHECKS:
        actual = elev_at(levels, lon, lat)
        ok = actual <= 20.0
        if not ok:
            failures.append(f"{name}: {actual:.0f} m is not sea-like (<=20 m)")
        print(
            f"  {name:<24} ({lon:.2f}E,{lat:.2f}N) = {actual:>5.0f} m  "
            f"{'PASS' if ok else 'FAIL'}"
        )

    # -- basemap -----------------------------------------------------------
    print()
    if BASEMAP_PATH.exists():
        with Image.open(BASEMAP_PATH) as im:
            im.load()
            bm_mode, bm_size = im.mode, im.size
            bm_arr = np.asarray(im.convert("L"), dtype=np.float32)
        print(
            f"[basemap.jpg] mode={bm_mode} size={bm_size[0]}x{bm_size[1]} "
            f"bytes={BASEMAP_PATH.stat().st_size} std={bm_arr.std():.1f}"
        )
        if bm_size != (1600, 1150):
            failures.append(f"basemap size {bm_size}, expected (1600, 1150)")
        if bm_arr.std() < 10:
            failures.append("basemap looks blank (grayscale std < 10)")

    # -- portrait ----------------------------------------------------------
    if PORTRAIT_PATH.exists():
        with Image.open(PORTRAIT_PATH) as im:
            im.load()
            p_mode, p_size = im.mode, im.size
        print(
            f"[nurhaci.webp] mode={p_mode} size={p_size[0]}x{p_size[1]} "
            f"bytes={PORTRAIT_PATH.stat().st_size}"
        )
        if p_size[0] != 600:
            failures.append(f"portrait width {p_size[0]}, expected 600")
        target_h = round(1869 * 600 / 1361)
        if abs(p_size[1] - target_h) > 2:
            failures.append(
                f"portrait height {p_size[1]}, expected ~{target_h} (aspect changed)"
            )

    # -- preview -----------------------------------------------------------
    if PREVIEW_PATH.exists():
        with Image.open(PREVIEW_PATH) as im:
            im.load()
            pv_size = im.size
        print(
            f"[preview_hillshade.png] size={pv_size[0]}x{pv_size[1]} "
            f"bytes={PREVIEW_PATH.stat().st_size}"
        )
        if pv_size != (1024, 736):
            failures.append(f"preview size {pv_size}, expected (1024, 736)")

    # -- hi-res DEM --------------------------------------------------------
    hi_levels = None
    hi_size = None
    if DEM_HI_PATH.exists():
        with Image.open(DEM_HI_PATH) as im:
            im.load()
            hi_mode, hi_size = im.mode, im.size
            hi_rgb = np.asarray(im.convert("RGB"), dtype=np.uint8)
        hi_levels = hi_rgb[..., 0]
        hi_elev = hi_levels.astype(np.float32) / 255.0 * MAX_ELEV_M
        hi_bytes = DEM_HI_PATH.stat().st_size
        budget = "OK" if hi_bytes <= HI_DEM_BUDGET_BYTES else "OVER"
        print(
            f"\n[dem-hi.png] mode={hi_mode} size={hi_size[0]}x{hi_size[1]} "
            f"bytes={hi_bytes} (budget {HI_DEM_BUDGET_BYTES}: {budget})"
        )
        print(
            f"[dem-hi.png] decoded elevation: min={hi_elev.min():.0f} m "
            f"max={hi_elev.max():.0f} m mean={hi_elev.mean():.0f} m"
        )
        if hi_size != (HI_W, HI_H):
            failures.append(f"dem-hi.png size {hi_size}, expected {(HI_W, HI_H)}")
        if hi_mode != "L":
            failures.append(f"dem-hi.png mode {hi_mode}, expected grayscale L")
        if hi_elev.max() < 2000:
            failures.append(
                f"dem-hi max {hi_elev.max():.0f} m < 2000 m (Changbai missing?)"
            )

        print("\nHigh-res spot checks (same locations and tolerances)")
        print("-" * 78)
        print(
            f"{'location':<24} {'expected':>13} {'hi actual':>10} "
            f"{'diff':>7} {'tol':>5}  result"
        )
        print("-" * 78)
        for name, lon, lat, lo, hi, tol in CITY_CHECKS:
            actual = elev_at(hi_levels, lon, lat)
            if lo == hi:
                expected_txt = f"{lo:.0f} m"
                diff = actual - lo
                ok = abs(diff) <= tol
            else:
                expected_txt = f"{lo:.0f}-{hi:.0f} m"
                diff = 0.0 if lo <= actual <= hi else (
                    actual - lo if actual < lo else actual - hi
                )
                ok = (lo - tol) <= actual <= (hi + tol)
            verdict = "PASS" if ok else "FAIL"
            if not ok:
                failures.append(
                    f"dem-hi {name}: {actual:.0f} m outside "
                    f"{expected_txt} +/-{tol} m"
                )
            print(
                f"{name:<24} {expected_txt:>13} {actual:>10.0f} "
                f"{diff:>+7.0f} {tol:>5.0f}  {verdict}"
            )
    else:
        failures.append("dem-hi.png missing; hi-res checks skipped")

    # -- water mask --------------------------------------------------------
    if WATER_MASK_PATH.exists():
        with Image.open(WATER_MASK_PATH) as im:
            im.load()
            mask_mode, mask_size = im.mode, im.size
            mask_levels = np.asarray(im.convert("L"), dtype=np.uint8)
        values = sorted(np.unique(mask_levels).tolist())
        water_frac = float((mask_levels == 255).mean())
        print(
            f"\n[water-mask.png] mode={mask_mode} size={mask_size[0]}x"
            f"{mask_size[1]} bytes={WATER_MASK_PATH.stat().st_size} "
            f"values={values} water={water_frac * 100:.1f}%"
        )
        if mask_mode != "L":
            failures.append(f"water-mask mode {mask_mode}, expected grayscale L")
        if mask_size != (HI_W, HI_H):
            failures.append(
                f"water-mask size {mask_size}, expected {(HI_W, HI_H)}"
            )
        if not set(values).issubset({0, 255}):
            failures.append(f"water-mask contains values other than 0/255: {values}")
        if not 0.05 <= water_frac <= 0.60:
            failures.append(
                f"water-mask water fraction {water_frac:.1%} outside 5-60%"
            )

        print("\nWater-mask checks (255 = water, 0 = land):")
        for name, lon, lat, expected in WATER_CHECKS:
            actual = nearest_at(mask_levels, lon, lat)
            ok = actual == expected
            if not ok:
                failures.append(
                    f"water-mask {name}: {actual}, expected {expected}"
                )
            dem_txt = ""
            if hi_levels is not None:
                dem_txt = f" (dem-hi {elev_at(hi_levels, lon, lat):.0f} m)"
            print(
                f"  {name:<24} ({lon:.2f}E,{lat:.2f}N) = {actual:>3}"
                f"{dem_txt}  {'PASS' if ok else 'FAIL'}"
            )

        # Same frame/grid: identical dimensions and identical UV mapping.
        if hi_size is not None:
            if mask_size != hi_size:
                failures.append(
                    f"grid mismatch: dem-hi {hi_size} vs water-mask {mask_size}"
                )
            else:
                sample_points = [
                    (name, lon, lat) for name, lon, lat, *_ in CITY_CHECKS
                ] + [(name, lon, lat) for name, lon, lat in OCEAN_CHECKS]
                uv_ok = True
                for name, lon, lat in sample_points:
                    u, v = uv_fraction(lon, lat)
                    fx_hi, fy_hi = u * (hi_size[0] - 1), v * (hi_size[1] - 1)
                    fx_m, fy_m = u * (mask_size[0] - 1), v * (mask_size[1] - 1)
                    if (
                        abs(fx_hi - fx_m) > 1e-9
                        or abs(fy_hi - fy_m) > 1e-9
                    ):
                        uv_ok = False
                        failures.append(
                            f"UV mismatch for {name}: dem-hi ({fx_hi:.6f},"
                            f"{fy_hi:.6f}) vs water-mask ({fx_m:.6f},{fy_m:.6f})"
                        )
                print(
                    f"  grid: dem-hi and water-mask both {hi_size[0]}x"
                    f"{hi_size[1]}; UV identical at {len(sample_points)} "
                    f"sample coordinates: {'PASS' if uv_ok else 'FAIL'}"
                )
    else:
        failures.append("water-mask.png missing")

    # -- hi-res preview ----------------------------------------------------
    if PREVIEW_HI_PATH.exists():
        with Image.open(PREVIEW_HI_PATH) as im:
            im.load()
            pv_hi_size = im.size
        print(
            f"\n[preview_hillshade_hi.png] size={pv_hi_size[0]}x"
            f"{pv_hi_size[1]} bytes={PREVIEW_HI_PATH.stat().st_size}"
        )
        if pv_hi_size != (HI_W, HI_H):
            failures.append(
                f"hi preview size {pv_hi_size}, expected {(HI_W, HI_H)}"
            )

    # -- verdict -----------------------------------------------------------
    print("\n" + "=" * 78)
    if failures:
        print(f"RESULT: {len(failures)} check(s) FAILED")
        for msg in failures:
            print("  -", msg)
        return 1
    print("RESULT: ALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise
