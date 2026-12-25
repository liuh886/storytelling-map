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


def _srgb_to_linear(c: np.ndarray) -> np.ndarray:
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _linear_to_srgb(c: np.ndarray) -> np.ndarray:
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1.0 / 2.4) - 0.055)


def _srgb_to_oklab(rgb01: np.ndarray) -> np.ndarray:
    lin = _srgb_to_linear(rgb01)
    r, g, b = lin[..., 0], lin[..., 1], lin[..., 2]
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l_ = np.cbrt(l)
    m_ = np.cbrt(m)
    s_ = np.cbrt(s)
    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    return np.stack([L, a, bb], axis=-1)


def _oklab_to_srgb(lab: np.ndarray) -> np.ndarray:
    L, a, bb = lab[..., 0], lab[..., 1], lab[..., 2]
    l_ = L + 0.3963377774 * a + 0.2158037573 * bb
    m_ = L - 0.1055613458 * a - 0.0638541728 * bb
    s_ = L - 0.0894841775 * a - 1.2914855480 * bb
    l = l_ ** 3
    m = m_ ** 3
    s = s_ ** 3
    r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    b = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    return _linear_to_srgb(np.stack([r, g, b], axis=-1))


def color_ramp(
    values: np.ndarray, stops: list[tuple[float, str]], space: str = "rgb"
) -> np.ndarray:
    """Piecewise linear color ramp in ``rgb`` or perceptual ``oklab`` space."""
    xs = np.array([s[0] for s in stops], dtype=np.float64)
    cols = np.array([hex_rgb(s[1]) for s in stops], dtype=np.float64)
    if space == "rgb":
        out = np.zeros(values.shape + (3,), dtype=np.float64)
        for c in range(3):
            out[..., c] = np.interp(values, xs, cols[:, c])
        return out
    if space == "oklab":
        lab_stops = _srgb_to_oklab(cols / 255.0)
        lab_out = np.zeros(values.shape + (3,), dtype=np.float64)
        for c in range(3):
            lab_out[..., c] = np.interp(values, xs, lab_stops[:, c])
        return np.clip(_oklab_to_srgb(lab_out) * 255.0, 0.0, 255.0)
    raise ValueError(f"Unsupported color ramp space: {space}")


def feather_edge_alpha(
    alpha: np.ndarray,
    margin_px: int = 24,
    edges: tuple[str, ...] = ("left", "right", "top", "bottom"),
) -> np.ndarray:
    """Smoothly taper raster alpha to 0 along selected border margins.

    Uses a raised-cosine ramp so regional overlays dissolve into the basemap
    without hard rectangular seams. Works for both [0, 1] and [0, 255] arrays.
    """
    arr = np.asarray(alpha, dtype=np.float64).copy()
    if margin_px <= 0 or arr.ndim != 2 or not edges:
        return arr
    h, w = arr.shape
    my = min(int(margin_px), h // 2) if h > 1 else 0
    mx = min(int(margin_px), w // 2) if w > 1 else 0
    if my > 0:
        t = (np.arange(my, dtype=np.float64) + 0.5) / my
        ramp_y = 0.5 * (1.0 - np.cos(np.pi * t))
        if "top" in edges:
            arr[:my, :] *= ramp_y[:, None]
        if "bottom" in edges:
            arr[h - my :, :] *= ramp_y[::-1, None]
    if mx > 0:
        t = (np.arange(mx, dtype=np.float64) + 0.5) / mx
        ramp_x = 0.5 * (1.0 - np.cos(np.pi * t))
        if "left" in edges:
            arr[:, :mx] *= ramp_x[None, :]
        if "right" in edges:
            arr[:, w - mx :] *= ramp_x[None, ::-1]
    return arr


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


def _gaussian_prefilter(data: np.ndarray, sigma_y: float, sigma_x: float) -> np.ndarray:
    """NaN-aware Gaussian low-pass filter to prevent aliasing when downsampling."""
    if sigma_y <= 0.0 and sigma_x <= 0.0:
        return data
    arr = np.asarray(data, dtype=np.float64)
    sigma = (sigma_y, sigma_x)
    if np.isfinite(arr).all():
        return gaussian_filter(arr, sigma=sigma, mode="nearest").astype(data.dtype, copy=False)
    finite = np.isfinite(arr)
    filled = np.where(finite, arr, 0.0)
    num = gaussian_filter(filled, sigma=sigma, mode="nearest")
    den = gaussian_filter(finite.astype(np.float64), sigma=sigma, mode="nearest")
    out = np.where(den > 1e-6, num / np.maximum(den, 1e-6), np.nan)
    return out.astype(data.dtype, copy=False)


def resample_to_projection(
    data, lat, lon, bounds, width, projection="mercator", order=1, antialias: bool = True
):
    """Resample an ascending-lat/lon raster to uniform projected rows (north at top)."""
    lons, lats, height = projection_pixel_centers(bounds, width, projection)
    dlat = float(lat[1] - lat[0])
    dlon = float(lon[1] - lon[0])
    src = data
    if antialias and order >= 1 and data.ndim == 2:
        west, _, east, _ = [float(v) for v in bounds]
        target_dlon = abs(east - west) / max(1, width)
        target_dlat = float(np.median(np.abs(np.diff(lats)))) if len(lats) > 1 else 0.0
        sy = target_dlat / abs(dlat) if dlat != 0.0 else 0.0
        sx = target_dlon / abs(dlon) if dlon != 0.0 else 0.0
        sigma_y = 0.5 * sy if sy > 1.0 else 0.0
        sigma_x = 0.5 * sx if sx > 1.0 else 0.0
        if sigma_y > 0.0 or sigma_x > 0.0:
            src = _gaussian_prefilter(src, sigma_y, sigma_x)
    yy = np.repeat(((lats - lat[0]) / dlat).astype(np.float32)[:, None], width, axis=1)
    xx = np.repeat(((lons - lon[0]) / dlon).astype(np.float32)[None, :], height, axis=0)
    warped = map_coordinates(src, [yy, xx], order=order, mode="nearest")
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


BATHY_MAX_DEPTH_M = 5556.0
BATHY_DEPTH_STOPS: tuple[tuple[int, str], ...] = (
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
)


def invert_bathymetry_rgb_to_depth(
    rgb: np.ndarray,
    alpha: np.ndarray | None = None,
    stops: tuple[tuple[int, str], ...] | list[tuple[float, str]] = BATHY_DEPTH_STOPS,
    max_depth_m: float = BATHY_MAX_DEPTH_M,
    shade_low: float = 0.90,
    shade_gain: float = 0.18,
) -> tuple[np.ndarray, np.ndarray]:
    """Invert legacy pre-baked RGB bathymetry onto ``BATHY_DEPTH_STOPS``.

    Projects each ocean pixel onto the piecewise-linear RGB polyline defined by
    ``stops`` while solving for the residual hillshade scalar
    ``factor = shade_low + shade_gain * shade`` applied by ``render_bathymetry``.

    Returns ``(u, shade)`` float32 arrays in ``[0, 1]`` where
    ``u = sqrt(-depth_m / max_depth_m)``.
    """
    arr = np.asarray(rgb, dtype=np.float32)
    h, w, _ = arr.shape
    if alpha is None:
        ocean = np.ones((h, w), dtype=bool)
    else:
        ocean = np.asarray(alpha) > 0

    u_out = np.zeros((h, w), dtype=np.float32)
    shade_out = np.full((h, w), 0.5, dtype=np.float32)
    if not ocean.any():
        return u_out, shade_out

    px = arr[ocean]  # (N, 3)
    stop_u = np.array([math.sqrt(d / max_depth_m) for d, _ in stops], dtype=np.float32)
    stop_rgb = np.array([hex_rgb(c) for _, c in stops], dtype=np.float32)

    best_err = np.full(px.shape[0], np.inf, dtype=np.float32)
    best_u = np.zeros(px.shape[0], dtype=np.float32)
    best_factor = np.ones(px.shape[0], dtype=np.float32)
    f_min = float(shade_low)
    f_max = float(shade_low + shade_gain)

    # Exact 2x2 least-squares solve in (a, b) = (f, f*t) for min ||px - (a*p0 + b*d)||^2
    # so hillshade scaling along the origin ray does not jump to neighboring stops.
    for k in range(len(stops) - 1):
        p0 = stop_rgb[k]
        dvec = stop_rgb[k + 1] - p0
        g00 = float(np.dot(p0, p0))
        g01 = float(np.dot(p0, dvec))
        g11 = float(np.dot(dvec, dvec))
        det = max(g00 * g11 - g01 * g01, 1e-6)
        r0 = px @ p0
        r1 = px @ dvec
        a = (g11 * r0 - g01 * r1) / det
        b = (-g01 * r0 + g00 * r1) / det
        f = np.clip(a, f_min, f_max)
        t = np.clip(b / f, 0.0, 1.0)
        proj = p0 + t[:, None] * dvec
        p_dot = np.sum(proj * proj, axis=1)
        f = np.clip(
            np.where(p_dot > 1e-6, np.sum(px * proj, axis=1) / np.maximum(p_dot, 1e-6), 1.0),
            f_min,
            f_max,
        )
        diff = px - np.clip(proj * f[:, None], 0.0, 255.0)
        err = np.sum(diff * diff, axis=1)
        better = err < best_err
        best_err = np.where(better, err, best_err)
        best_u = np.where(better, stop_u[k] + (stop_u[k + 1] - stop_u[k]) * t, best_u)
        best_factor = np.where(better, f, best_factor)

    u_out[ocean] = np.clip(best_u, 0.0, 1.0)
    shade_out[ocean] = np.clip((best_factor - shade_low) / max(shade_gain, 1e-6), 0.0, 1.0)
    return u_out, shade_out


def render_bathymetry_depth(
    lat,
    lon,
    alt,
    target: Path,
    width: int | None = None,
    bounds=None,
    projection: str = "mercator",
    feather_px: int = 0,
    max_depth_m: float = BATHY_MAX_DEPTH_M,
    lossless: bool = True,
    quality: int = 90,
):
    """Encode ocean depth as a compact single-channel grayscale DEM WebP.

    Stores ``R = G = B = round(sqrt(-depth_m / max_depth_m) * 255)`` and
    ``A = ocean mask`` with optional raised-cosine edge feathering for regional
    overlays. Browser shaders apply live OKLab LUTs, hillshade and isobaths.
    """
    bounds = grid_edge_bounds(lat, lon) if bounds is None else tuple(bounds)
    width = int(width or len(lon))
    alt_m, (_, _, height) = resample_to_projection(
        alt.astype(np.float32), lat, lon, bounds, width, projection, order=1
    )
    depth = np.minimum(alt_m, 0.0)
    ocean = alt_m < 0.0
    u = np.clip(np.sqrt(-depth / max_depth_m), 0.0, 1.0)
    depth_u8 = np.rint(u * 255.0).astype(np.uint8)
    # Zero RGB on land to improve WebP compression while keeping sharp ocean edges.
    depth_u8 = np.where(ocean, depth_u8, 0).astype(np.uint8)
    alpha = np.where(ocean, 255.0, 0.0)
    if feather_px > 0:
        alpha = feather_edge_alpha(alpha, margin_px=feather_px)
    alpha_u8 = np.rint(alpha).astype(np.uint8)
    rgba = np.dstack([depth_u8, depth_u8, depth_u8, alpha_u8])
    img = Image.fromarray(rgba, mode="RGBA")
    if target.suffix.lower() == ".webp":
        if lossless:
            img.save(target, lossless=True, method=6)
        else:
            img.save(target, quality=quality, method=6)
    else:
        img.save(target, optimize=True)
    print(
        f"[write-dem] {target} ({width}x{height} {projection}, "
        f"{'lossless' if lossless else f'q{quality}'}, feather={feather_px}px, "
        f"{target.stat().st_size / 1024:.1f} KB)"
    )


def render_bathymetry_depth_variants(lat, lon, alt, base_target: Path, **kwargs):
    """Render Web Mercator + projection-specific single-channel depth DEM WebPs."""
    for projection in RASTER_PROJECTIONS:
        target = projection_raster_path(base_target, projection)
        render_bathymetry_depth(lat, lon, alt, target, projection=projection, **kwargs)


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
    ramp_space: str = "rgb",
    feather_px: int = 0,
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
    alt_m, (_, lats, height) = resample_to_projection(
        alt.astype(np.float32), lat, lon, bounds, width, projection, order=1
    )
    depth = np.minimum(alt_m, 0.0)  # <= 0
    ocean = alt_m < 0.0
    # sqrt-of-depth ramp keeps the shelf and Danish straits legible instead of
    # collapsing the upper 100 m into one navy tone.
    stops = [(math.sqrt(d), c) for d, c in BATHY_DEPTH_STOPS]
    rgb = color_ramp(np.sqrt(-depth), stops, space=ramp_space)
    # Soft NW hillshade from smoothed ocean depth only: clamping land to 0
    # avoids artificial dark/bright halos along the coast. Gradient spacing is
    # corrected to physical ground meters (normalised to equatorial pixel width
    # so shade_k stays consistent across projections and latitudes).
    smooth = gaussian_filter(depth, sigma=shade_sigma)
    west, _, east, _ = [float(v) for v in bounds]
    earth_r = 6371000.0
    ref_m = earth_r * math.radians(max(abs(east - west) / max(1, width), 1e-6))
    cos_lat = np.maximum(np.cos(np.radians(lats)), 0.05)
    dx_m = (ref_m * cos_lat)[:, None]
    if height >= 2:
        dlat_rows = np.maximum(np.abs(np.gradient(lats)), 1e-6)
        dy_m = (earth_r * np.radians(dlat_rows))[:, None]
        dnorth = -np.gradient(smooth, axis=0) * (ref_m / dy_m)
    else:
        dnorth = np.zeros_like(smooth)
    if width >= 2:
        deast = np.gradient(smooth, axis=1) * (ref_m / dx_m)
    else:
        deast = np.zeros_like(smooth)
    shade = np.clip(0.5 + (-deast + dnorth) * shade_k, 0.0, 1.0)
    factor = shade_low + shade_gain * shade
    rgb = np.clip(rgb * factor[..., None], 0, 255)
    alpha = np.where(ocean, 255.0, 0.0)
    if feather_px > 0:
        alpha = feather_edge_alpha(alpha, margin_px=feather_px)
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
