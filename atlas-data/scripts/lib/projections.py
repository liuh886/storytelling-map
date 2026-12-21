from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates


def hex_rgb(hex_color: str):
    h = hex_color.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def color_ramp(values: np.ndarray, stops: list[tuple[float, str]]) -> np.ndarray:
    """Piecewise linear RGB ramp; stops = [(value, '#rrggbb'), ...]."""
    xs = np.array([s[0] for s in stops], dtype=np.float64)
    cols = np.array([hex_rgb(s[1]) for s in stops], dtype=np.float64)
    out = np.zeros(values.shape + (3,), dtype=np.float64)
    for c in range(3):
        out[..., c] = np.interp(values, xs, cols[:, c])
    return out


# --------------------------------------------------------------------------
# Projected raster helpers
# --------------------------------------------------------------------------
# MapLibre's `image` source maps the texture linearly between its four corner
# coordinates in the active projection plane.  Georeferenced rasters stored
# with rows equally spaced in latitude (equirectangular / EPSG:4326 grids, as
# delivered by ETOPO1) are therefore stretched non-linearly on screen.  Every
# raster dataset is pre-warped to rows equally spaced in Y for each supported
# projection (Mercator, Equirectangular and Equal-area cylindrical) with
# pixel-edge bounds, so the image source stays pixel-accurate against vectors.
MANIFEST = (
    Path(__file__).resolve().parents[3]
    / "atlas-engine/src/engine/browser/projections.json"
)
PROJECTION_VARIANTS = tuple(
    item["id"]
    for item in json.loads(MANIFEST.read_text(encoding="utf-8"))
    if item["rasterVariant"] and item["id"] != "mercator"
)
RASTER_PROJECTIONS = ("mercator", *PROJECTION_VARIANTS)


def mercator_y(lat):
    return np.log(np.tan(np.pi / 4.0 + np.radians(lat) / 2.0))


def mercator_lat(y):
    return np.degrees(2.0 * np.arctan(np.exp(y)) - np.pi / 2.0)


def projection_y(lat, projection="mercator"):
    if projection == "equirectangular":
        return np.radians(lat)
    if projection == "equal-area":
        return 2.0 * np.sin(np.radians(lat))
    if projection != "mercator":
        raise ValueError(f"Unsupported raster projection: {projection}")
    return mercator_y(lat)


def projection_lat(y, projection="mercator"):
    if projection == "equirectangular":
        return np.degrees(y)
    if projection == "equal-area":
        return np.degrees(
            np.arcsin(np.clip(np.asarray(y, dtype=np.float64) / 2.0, -1.0, 1.0))
        )
    if projection != "mercator":
        raise ValueError(f"Unsupported raster projection: {projection}")
    return mercator_lat(y)


def grid_edge_bounds(lat, lon):
    """Pixel-edge bounds (west, south, east, north) of ascending lat/lon centres."""
    dlat = float(lat[1] - lat[0])
    dlon = float(lon[1] - lon[0])
    return (
        float(lon[0] - dlon / 2.0),
        float(lat[0] - dlat / 2.0),
        float(lon[-1] + dlon / 2.0),
        float(lat[-1] + dlat / 2.0),
    )


def projection_pixel_centers(bounds, width, projection="mercator"):
    """Pixel-centre lons (west→east) and lats (north→south) for an image whose
    rows are equally spaced in the projection's Y coordinate."""
    west, south, east, north = [float(v) for v in bounds]
    y_north = float(projection_y(north, projection))
    y_south = float(projection_y(south, projection))
    span_x = math.radians(east - west)
    height = max(1, int(round((y_north - y_south) / (span_x / width))))
    lons = west + (np.arange(width, dtype=np.float64) + 0.5) * (east - west) / width
    ys = (
        y_north
        - (np.arange(height, dtype=np.float64) + 0.5) * (y_north - y_south) / height
    )
    lats = projection_lat(ys, projection)
    return lons, lats, height


def mercator_pixel_centers(bounds, width):
    return projection_pixel_centers(bounds, width, "mercator")


def resample_to_projection(
    data, lat, lon, bounds, width, projection="mercator", order=1
):
    """Resample an ascending-lat/lon raster to uniform projected rows (north at top)."""
    lons, lats, height = projection_pixel_centers(bounds, width, projection)
    dlat = float(lat[1] - lat[0])
    dlon = float(lon[1] - lon[0])
    yy = np.repeat(((lats - lat[0]) / dlat).astype(np.float32)[:, None], width, axis=1)
    xx = np.repeat(((lons - lon[0]) / dlon).astype(np.float32)[None, :], height, axis=0)
    warped = map_coordinates(data, [yy, xx], order=order, mode="nearest")
    return warped, (lons, lats, height)


def resample_to_mercator(data, lat, lon, bounds, width, order=1):
    """Resample an ascending-lat/lon raster to Web Mercator rows (north at top)."""
    return resample_to_projection(data, lat, lon, bounds, width, "mercator", order)


def warp_rgba_to_projection(
    rgba_north, lat, lon, bounds=None, width=None, projection="mercator"
):
    """Re-warp a north-at-top RGBA equirectangular raster to projected rows."""
    source_south = rgba_north[::-1, :, :]
    bounds = grid_edge_bounds(lat, lon) if bounds is None else bounds
    width = int(width or len(lon))
    _, _, height = projection_pixel_centers(bounds, width, projection)
    out = np.empty((height, width, 4), dtype=np.float32)
    for c in range(3):
        out[:, :, c], _ = resample_to_projection(
            source_south[:, :, c].astype(np.float32),
            lat,
            lon,
            bounds,
            width,
            projection,
            order=1,
        )
    out[:, :, 3], _ = resample_to_projection(
        source_south[:, :, 3].astype(np.float32),
        lat,
        lon,
        bounds,
        width,
        projection,
        order=0,
    )
    return np.clip(out, 0, 255).astype(np.uint8), bounds


def warp_rgba_to_mercator(rgba_north, lat, lon, bounds=None, width=None):
    return warp_rgba_to_projection(rgba_north, lat, lon, bounds, width, "mercator")


def projection_raster_path(base: Path, projection: str) -> Path:
    if projection == "mercator":
        return base
    return base.with_name(f"{base.stem}.{projection}{base.suffix}")


def projection_variant_paths(base_rel_path: str) -> dict:
    return {
        projection: base_rel_path.replace(".webp", f".{projection}.webp")
        for projection in PROJECTION_VARIANTS
    }


def render_bathymetry(
    lat,
    lon,
    alt,
    target: Path,
    width: int | None = None,
    bounds=None,
    shade_low: float = 0.90,
    shade_gain: float = 0.18,
    shade_sigma: float = 2.2,
    shade_k: float = 0.012,
    projection: str = "mercator",
):
    """Render ocean depth as an RGBA WebP warped to projected row spacing.

    `lat`/`lon` are ascending pixel-centre coordinates.  Output rows are
    equally spaced in the projection's Y coordinate (`mercator`,
    `equirectangular` or `equal-area`) and the stored corner bounds are pixel
    edges, so MapLibre's `image` source overlays the raster exactly on vector
    coastlines in each projection.  Row 0 is north.
    """
    bounds = grid_edge_bounds(lat, lon) if bounds is None else tuple(bounds)
    width = int(width or len(lon))
    alt_m, (_, _, height) = resample_to_projection(
        alt.astype(np.float32), lat, lon, bounds, width, projection, order=1
    )
    depth = np.minimum(alt_m, 0.0)  # <= 0
    ocean = alt_m < 0.0
    # sqrt-of-depth ramp keeps the shelf and Danish straits legible instead of
    # collapsing the upper 100 m into one navy tone.
    depth_stops = [
        (0, "#e9f5f2"),
        (3, "#cdebf0"),
        (10, "#a2dae8"),
        (25, "#74c2dd"),
        (60, "#4aa1cb"),
        (150, "#3182b5"),
        (400, "#23629b"),
        (1000, "#1b4c82"),
        (2500, "#15376a"),
        (5556, "#0d2248"),
    ]
    stops = [(math.sqrt(d), c) for d, c in depth_stops]
    rgb = color_ramp(np.sqrt(-depth), stops)
    # soft NW hillshade from smoothed ocean depth only: clamping land to 0
    # avoids artificial dark/bright halos along the coast.
    smooth = gaussian_filter(depth, sigma=shade_sigma)
    dnorth = -np.gradient(smooth, axis=0)
    deast = np.gradient(smooth, axis=1)
    shade = np.clip(0.5 + (-deast + dnorth) * shade_k, 0.0, 1.0)
    factor = shade_low + shade_gain * shade
    rgb = np.clip(rgb * factor[..., None], 0, 255)
    alpha = np.where(ocean, 255.0, 0.0)
    rgba = np.dstack([rgb, alpha]).astype(np.uint8)
    img = Image.fromarray(rgba, mode="RGBA")
    if target.suffix.lower() == ".webp":
        img.save(target, quality=86, method=6)
    else:
        img.save(target, optimize=True)
    print(
        f"[write] {target} ({width}x{height} {projection}, bounds "
        f"{[round(v, 4) for v in bounds]}, {target.stat().st_size / 1024:.1f} KB)"
    )


def render_bathymetry_variants(lat, lon, alt, base_target: Path, **kwargs):
    """Render the Web Mercator base image plus projection-specific variants."""
    for projection in RASTER_PROJECTIONS:
        target = projection_raster_path(base_target, projection)
        render_bathymetry(lat, lon, alt, target, projection=projection, **kwargs)
