"""Turn gridded vector fields (u/v) into deterministic streamlines for map display."""

from __future__ import annotations

import math
import random

import numpy as np


def _normalize_grid(u, v, lat, lon):
    u = np.asarray(u, dtype=np.float64)
    v = np.asarray(v, dtype=np.float64)
    lat = np.asarray(lat, dtype=np.float64)
    lon = np.asarray(lon, dtype=np.float64)
    if u.shape != v.shape:
        raise ValueError(f"u/v shape mismatch: {u.shape} != {v.shape}")
    if u.shape != (len(lat), len(lon)):
        raise ValueError(f"grid shape mismatch: {u.shape} vs ({len(lat)}, {len(lon)})")
    if lat[0] > lat[-1]:
        lat = lat[::-1]
        u = u[::-1, :]
        v = v[::-1, :]
    if lon[0] > lon[-1]:
        lon = lon[::-1]
        u = u[:, ::-1]
        v = v[:, ::-1]
    u = np.where(np.isfinite(u), u, np.nan)
    v = np.where(np.isfinite(v), v, np.nan)
    # Treat large fill values (ERDDAP -9999) as missing.
    u = np.where(np.abs(u) > 100.0, np.nan, u)
    v = np.where(np.abs(v) > 100.0, np.nan, v)
    return u, v, lat, lon


def _wrap_lon(lon):
    return ((lon + 180.0) % 360.0) - 180.0


def classify_speed(speed, thresholds):
    """thresholds = [(upper_bound, key), ...] sorted ascending; returns last for >=."""
    for upper, key in thresholds:
        if speed < upper:
            return key
    return thresholds[-1][1]


def _make_sampler(u, v, lat, lon):
    nlat, nlon = u.shape
    lat0, lat1 = float(lat[0]), float(lat[-1])
    lon0, lon1 = float(lon[0]), float(lon[-1])
    dlat = float(lat[1] - lat[0]) if nlat > 1 else 1.0
    dlon = float(lon[1] - lon[0]) if nlon > 1 else 1.0
    periodic = abs((lon1 - lon0) + dlon - 360.0) < 0.75

    def sample(qlat, qlon):
        if not math.isfinite(qlat) or not math.isfinite(qlon):
            return None
        if qlat < lat0 - 1e-9 or qlat > lat1 + 1e-9:
            return None
        fy = (qlat - lat0) / dlat
        if fy < 0.0 or fy > nlat - 1:
            return None
        if periodic:
            lon_wrapped = _wrap_lon(qlon)
            # shift wrapped longitude into the grid's [lon0, lon0 + 360) interval
            while lon_wrapped < lon0 - 1e-9:
                lon_wrapped += 360.0
            while lon_wrapped > lon0 + 360.0 - 1e-9:
                lon_wrapped -= 360.0
            fx = (lon_wrapped - lon0) / dlon
            # last cell wraps to the first column
            if fx > nlon - 1:
                fx = 0.0
            j0 = int(math.floor(fx)) % nlon
            j1 = (j0 + 1) % nlon
            tx = fx - math.floor(fx)
        else:
            if qlon < lon0 - 1e-9 or qlon > lon1 + 1e-9:
                return None
            fx = (qlon - lon0) / dlon
            j0 = min(nlon - 1, max(0, int(math.floor(fx))))
            j1 = min(nlon - 1, j0 + 1)
            tx = fx - math.floor(fx)
            if j0 == j1:
                tx = 0.0
        i0 = min(nlat - 1, max(0, int(math.floor(fy))))
        i1 = min(nlat - 1, i0 + 1)
        ty = fy - math.floor(fy)
        if i0 == i1:
            ty = 0.0
        corners = (
            (float(u[i0, j0]), float(v[i0, j0]), (1 - ty) * (1 - tx)),
            (float(u[i0, j1]), float(v[i0, j1]), (1 - ty) * tx),
            (float(u[i1, j0]), float(v[i1, j0]), ty * (1 - tx)),
            (float(u[i1, j1]), float(v[i1, j1]), ty * tx),
        )
        finite = [(uu, vv, w) for uu, vv, w in corners if math.isfinite(uu) and math.isfinite(vv)]
        weight = sum(w for _, _, w in finite)
        if not finite or weight < 0.45:
            return None
        uu = sum(val_u * w for val_u, _, w in finite) / weight
        vv = sum(val_v * w for _, val_v, w in finite) / weight
        speed = math.hypot(uu, vv)
        if not math.isfinite(speed) or speed <= 0.0:
            return None
        return uu, vv, speed

    return sample


def _split_antimeridian(coords):
    segments = []
    current = []
    for lon, lat in coords:
        wrapped = _wrap_lon(lon)
        if current and abs(wrapped - current[-1][0]) > 180.0:
            if len(current) >= 2:
                segments.append(current)
            current = []
        current.append([round(wrapped, 4), round(lat, 4)])
    if len(current) >= 2:
        segments.append(current)
    return segments


def _step_delta(uu, vv, speed, lat, step_deg):
    """Compute (dlat, dlon) step preserving compass heading near high latitudes."""
    cos_lat = max(0.22, math.cos(math.radians(lat)))
    dlon = (uu / speed) * step_deg / cos_lat
    dlat = (vv / speed) * step_deg
    # Scale both components together when capping longitudinal jump so heading
    # is never twisted toward north/south near the poles.
    max_dlon = step_deg * 3.0
    if abs(dlon) > max_dlon:
        scale = max_dlon / abs(dlon)
        dlon *= scale
        dlat *= scale
    return dlat, dlon


def _trace(sample, lat0, lon0, sign, *, step_deg, max_steps, min_speed, covered=None, coverage_cell=3.0):
    """Integrate a streamline using RK2 midpoint steps with loop/coverage guards."""
    coords = []
    lat, lon = lat0, lon0
    cell_of = lambda la, lo: (int(round(la / coverage_cell)), int(round(_wrap_lon(lo) / coverage_cell)))
    self_visited = set()
    prev_cell = None
    for _ in range(max_steps):
        if lat < -85.0 or lat > 85.0:
            break
        k1 = sample(lat, lon)
        if k1 is None:
            break
        uu1, vv1, speed1 = k1
        if speed1 < min_speed:
            break
        cell = cell_of(lat, lon)
        if cell != prev_cell:
            if cell in self_visited:
                break
            if covered is not None and prev_cell is not None and cell in covered:
                break
            self_visited.add(cell)
            prev_cell = cell
        coords.append((lon, lat))
        dlat1, dlon1 = _step_delta(uu1, vv1, speed1, lat, step_deg)
        mid_lat = lat + 0.5 * sign * dlat1
        mid_lon = lon + 0.5 * sign * dlon1
        k2 = sample(mid_lat, mid_lon) if -85.0 <= mid_lat <= 85.0 else None
        if k2 is not None and k2[2] >= min_speed:
            dlat, dlon = _step_delta(k2[0], k2[1], k2[2], mid_lat, step_deg)
        else:
            dlat, dlon = dlat1, dlon1
        lon += sign * dlon
        lat += sign * dlat
        if lat < -85.0 or lat > 85.0:
            break
    return coords


def _smooth_components(u, v, passes=1, weight_floor=0.5):
    """NaN-aware 3x3 smoothing; missing cells stay missing."""
    for _ in range(max(0, passes)):
        for arr in (u, v):
            padded = np.pad(arr, 1, mode="edge")
            total = np.zeros_like(arr)
            weight = np.zeros_like(arr)
            for dy in (0, 1, 2):
                for dx in (0, 1, 2):
                    neighbor = padded[dy:dy + arr.shape[0], dx:dx + arr.shape[1]]
                    finite = np.isfinite(neighbor)
                    total += np.where(finite, neighbor, 0.0)
                    weight += finite.astype(np.float64)
            smoothed = np.where(weight >= weight_floor, total / np.maximum(weight, 1.0), np.nan)
            arr[...] = np.where(np.isfinite(arr), smoothed, np.nan)

    return u, v


def build_streamlines(
    u,
    v,
    lat,
    lon,
    *,
    min_speed,
    speed_thresholds,
    class_prefix,
    source_time=None,
    id_prefix="flow",
    step_deg=1.25,
    max_steps=16,
    max_lines=180,
    min_points=4,
    seed_lat_step=6.0,
    seed_lon_step=8.0,
    coverage_cell=3.0,
    smooth_passes=1,
):
    """Integrate deterministic streamlines seeded on a staggered global grid.

    Returns (features, stats). Feature properties include speed_ms, speed_class
    and source_time; geometry is LineString or MultiLineString (antimeridian
    split). Missing cells (land/ice/gaps) terminate lines.
    """
    u, v, lat, lon = _normalize_grid(u, v, lat, lon)
    u, v = _smooth_components(u.copy(), v.copy(), passes=smooth_passes)
    sample = _make_sampler(u, v, lat, lon)
    lat_min, lat_max = float(lat[0]), float(lat[-1])
    lon_min, lon_max = float(lon[0]), float(lon[-1])
    wrapped_grid = abs((lon_max - lon_min) + float(lon[1] - lon[0]) - 360.0) < 0.75
    lon_end = 180.0 if wrapped_grid else lon_max

    covered = set()
    features = []
    stats = {"lines": 0, "points": 0, "skipped_short": 0, "seeds": 0}
    # Build the full staggered seed grid first, then visit it in a fixed
    # pseudo-random order so a line budget is distributed across all ocean
    # basins instead of exhausting itself in the first (southernmost) rows.
    seeds = []
    lat_seed = lat_min + seed_lat_step / 2.0
    row = 0
    while lat_seed <= lat_max:
        offset = 0.0 if row % 2 == 0 else seed_lon_step / 2.0
        lon_seed = lon_min + offset + seed_lon_step / 2.0
        while lon_seed <= lon_end:
            seeds.append((lat_seed, lon_seed))
            lon_seed += seed_lon_step
        lat_seed += seed_lat_step
        row += 1
    random.Random(20261223).shuffle(seeds)
    stop = False
    for lat_seed, lon_seed in seeds:
        if stop:
            break
        cell = (int(round(lat_seed / coverage_cell)), int(round(_wrap_lon(lon_seed) / coverage_cell)))
        if cell in covered:
            continue
        initial = sample(lat_seed, lon_seed)
        stats["seeds"] += 1
        if initial is None or initial[2] < max(min_speed * 1.35, min_speed + 0.05):
            continue
        forward = _trace(
            sample, lat_seed, lon_seed, 1,
            step_deg=step_deg, max_steps=max_steps, min_speed=min_speed,
            covered=covered, coverage_cell=coverage_cell,
        )
        backward = _trace(
            sample, lat_seed, lon_seed, -1,
            step_deg=step_deg, max_steps=max_steps, min_speed=min_speed,
            covered=covered, coverage_cell=coverage_cell,
        )
        coords = list(reversed(backward[1:])) + forward
        if len(coords) < min_points:
            stats["skipped_short"] += 1
            continue
        segments = _split_antimeridian(coords)
        if not segments or max(len(segment) for segment in segments) < min_points:
            stats["skipped_short"] += 1
            continue
        speeds = []
        for qlon, qlat in coords:
            result = sample(qlat, qlon)
            if result:
                speeds.append(result[2])
        if not speeds:
            continue
        speed = float(sum(speeds) / len(speeds))
        speed_class = classify_speed(speed, speed_thresholds)
        props = {
            "id": f"{id_prefix}-{len(features) + 1:03d}",
            "speed_ms": round(speed, 2),
            "speed_class": speed_class,
        }
        if source_time:
            props["source_time"] = source_time
        geometry = (
            {"type": "LineString", "coordinates": segments[0]}
            if len(segments) == 1
            else {"type": "MultiLineString", "coordinates": segments}
        )
        features.append(
            {
                "type": "Feature",
                "id": props["id"],
                "geometry": geometry,
                "properties": props,
            }
        )
        stats["lines"] += 1
        stats["points"] += len(coords)
        for lon_c, lat_c in coords:
            covered.add(
                (
                    int(round(lat_c / coverage_cell)),
                    int(round(_wrap_lon(lon_c) / coverage_cell)),
                )
            )
        if len(features) >= max_lines:
            stop = True
            break
    return features, stats
