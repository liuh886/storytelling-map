"""Convert bathymetry WebP rasters to single-channel grayscale depth DEM WebPs.

Encodes normalized sqrt-depth (R = G = B = round(sqrt(-depth_m / 5556) * 255),
A = ocean mask with raised-cosine edge feathering on regional rasters only)
from local ETOPO1 NetCDF caches (or via exact 2x2 inversion of legacy RGB WebPs
when ``--from-webp`` is given).

Usage:
    python atlas-data/scripts/convert_bathymetry_depth.py --dry-run
    python atlas-data/scripts/convert_bathymetry_depth.py --apply --quality 86
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.io import netcdf_file

SCRIPT_DIR = Path(__file__).resolve().parent
DATA_ROOT = SCRIPT_DIR.parent
REPO_ROOT = DATA_ROOT.parent
REGISTRY_PATH = DATA_ROOT / "registry.json"

sys.path.insert(0, str(SCRIPT_DIR))
from lib.projections import (  # noqa: E402
    BATHY_MAX_DEPTH_M,
    RASTER_PROJECTIONS,
    feather_edge_alpha,
    grid_edge_bounds,
    invert_bathymetry_rgb_to_depth,
    projection_raster_path,
    resample_to_projection,
)

SPECS = (
    {
        "dataset_id": "china-coast-bathymetry",
        "base_path": DATA_ROOT / "datasets/coastal-china/bathymetry-china-coast.webp",
        "nc_loader": "china",
        "bounds": None,
        "width": None,
        "regional": True,
        "title": "China coast bathymetry depth DEM (ETOPO1 0.05°, Web Mercator rows)",
        "description": (
            "Single-channel grayscale ocean-depth DEM raster for China coastal seas "
            "from a 0.05° ETOPO1 subset (R=G=B=sqrt(-depth/5556)*255, ocean-only alpha "
            "with raised-cosine edge feathering), pre-warped to projected row spacing "
            "for live OKLab LUT styling, Sobel hillshade and isobath rendering."
        ),
    },
    {
        "dataset_id": "europe-bathymetry",
        "base_path": DATA_ROOT / "datasets/europe/bathymetry-europe.webp",
        "nc_loader": "europe",
        "bounds": None,
        "width": None,
        "regional": True,
        "title": "Europe bathymetry depth DEM (ETOPO1 1′, Web Mercator rows)",
        "description": (
            "Single-channel grayscale ocean-depth DEM raster from NOAA ETOPO1 1′ cells "
            "(R=G=B=sqrt(-depth/5556)*255, ocean-only alpha with raised-cosine edge "
            "feathering), pre-warped to projected row spacing for live OKLab LUT styling, "
            "Sobel hillshade and isobath rendering."
        ),
    },
    {
        "dataset_id": "world-bathymetry",
        "base_path": DATA_ROOT / "datasets/europe/bathymetry-world.webp",
        "nc_loader": "world",
        "bounds": (-180.05, -80.05, 180.05, 84.05),
        "width": 3601,
        "regional": False,
        "title": "World bathymetry depth DEM (ETOPO1 0.1°, Web Mercator rows)",
        "description": (
            "Global single-channel grayscale ocean-depth DEM raster from a 0.1° ETOPO1 "
            "subset (four longitude tiles, 80°S–84°N; R=G=B=sqrt(-depth/5556)*255, "
            "ocean-only alpha), pre-warped to projected row spacing for live OKLab LUT "
            "styling, Sobel hillshade and isobath rendering."
        ),
    },
)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _load_nc(path: Path):
    nc = netcdf_file(str(path), "r", mmap=False)
    lat = np.asarray(nc.variables["latitude"].data, dtype=np.float64)
    lon = np.asarray(nc.variables["longitude"].data, dtype=np.float64)
    alt = np.asarray(nc.variables["altitude"].data, dtype=np.float32)
    nc.close()
    return lat, lon, alt


def load_etopo_cache(kind: str):
    cache = DATA_ROOT / ".cache"
    if kind == "china":
        return _load_nc(cache / "coastal-china/etopo1-china-coast-005deg.nc")
    if kind == "europe":
        return _load_nc(cache / "europe-atlas/etopo1-europe-1min.nc")
    if kind == "world":
        parts, lat, lon = [], None, None
        for i in range(4):
            tl, to, ta = _load_nc(cache / f"europe-atlas/etopo1-world-bathy-01deg-lon{i}.nc")
            if i == 0:
                lat, lon = tl, to
                parts.append(ta)
            else:
                if not np.allclose(tl, lat):
                    raise ValueError(f"ETOPO world tile {i} latitude mismatch")
                parts.append(ta[:, 1:])
                lon = np.concatenate([lon, to[1:]])
        return lat, lon, np.concatenate(parts, axis=1)
    raise ValueError(f"Unknown ETOPO loader: {kind}")


def encode_depth_webp_bytes(
    u: np.ndarray,
    alpha: np.ndarray,
    ocean: np.ndarray,
    lossless: bool,
    quality: int,
    method: int,
) -> bytes:
    d_u8 = np.where(ocean, np.rint(np.clip(u, 0.0, 1.0) * 255.0), 0).astype(np.uint8)
    a_u8 = np.rint(np.clip(alpha, 0.0, 255.0)).astype(np.uint8)
    img = Image.fromarray(np.dstack([d_u8, d_u8, d_u8, a_u8]), mode="RGBA")
    buf = io.BytesIO()
    if lossless:
        img.save(buf, format="WEBP", lossless=True, method=method)
    else:
        img.save(buf, format="WEBP", quality=quality, method=method)
    return buf.getvalue()


def measure_roundtrip(blob: bytes, u_ref: np.ndarray, ocean: np.ndarray) -> dict:
    dec = np.asarray(Image.open(io.BytesIO(blob)).convert("RGBA"))
    r = dec[..., 0].astype(np.float32)
    g = dec[..., 1].astype(np.float32)
    b = dec[..., 2].astype(np.float32)
    err_u = np.abs(r / 255.0 - u_ref)[ocean]
    drg = np.abs(r - g)[ocean]
    dgb = np.abs(g - b)[ocean]
    gray_pct = float(((drg <= 3) & (dgb <= 3)).mean() * 100.0) if ocean.any() else 100.0
    return {
        "rmse_u": float(np.sqrt(np.mean(err_u * err_u))) if err_u.size else 0.0,
        "p95_u": float(np.percentile(err_u, 95)) if err_u.size else 0.0,
        "max_drg": int(max(drg.max() if drg.size else 0, dgb.max() if dgb.size else 0)),
        "gray_le3_pct": gray_pct,
    }


def update_registry(updates: dict[str, dict]):
    registry = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    for entry in registry.get("datasets", []):
        upd = updates.get(entry.get("id"))
        if not upd:
            continue
        entry["title"] = upd["title"]
        entry["description"] = upd["description"]
        entry["sizeBytes"] = upd["sizeBytes"]
        entry["checksum"] = {"algorithm": "sha256", "value": upd["sha256"]}
    REGISTRY_PATH.write_text(json.dumps(registry, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Write converted WebPs and update registry.json")
    parser.add_argument("--dry-run", action="store_true", help="Measure only without modifying files")
    parser.add_argument("--from-webp", action="store_true", help="Invert existing RGB WebPs instead of reading ETOPO1 caches")
    parser.add_argument("--lossless", action="store_true", help="Encode lossless VP8L WebP")
    parser.add_argument("--quality", type=int, default=86, help="Lossy WebP quality (default: 86)")
    parser.add_argument("--method", type=int, default=6, help="WebP compression method 0-6 (default: 6)")
    parser.add_argument("--feather-px", type=int, default=28, help="Raised-cosine border feather for regional rasters")
    args = parser.parse_args()
    do_apply = args.apply and not args.dry_run

    total_orig = 0
    total_new = 0
    results = []
    reg_updates = {}

    for spec in SPECS:
        feather = args.feather_px if spec["regional"] else 0
        nc_data = None if args.from_webp else load_etopo_cache(spec["nc_loader"])
        staged: list[tuple[Path, bytes]] = []

        for proj in RASTER_PROJECTIONS:
            target = projection_raster_path(spec["base_path"], proj)
            orig_bytes = target.stat().st_size
            total_orig += orig_bytes

            if nc_data is not None:
                lat, lon, alt = nc_data
                bounds = grid_edge_bounds(lat, lon) if spec["bounds"] is None else spec["bounds"]
                width = int(spec["width"] or len(lon))
                alt_m, _ = resample_to_projection(alt, lat, lon, bounds, width, proj, order=1)
                ocean = alt_m < 0.0
                u_ref = np.clip(np.sqrt(-np.minimum(alt_m, 0.0) / BATHY_MAX_DEPTH_M), 0.0, 1.0).astype(np.float32)
                alpha = np.where(ocean, 255.0, 0.0)
            else:
                orig_rgba = np.asarray(Image.open(target).convert("RGBA"))
                alpha = orig_rgba[..., 3].astype(np.float64)
                ocean = alpha > 0
                u_ref, _ = invert_bathymetry_rgb_to_depth(orig_rgba[..., :3], orig_rgba[..., 3])

            if feather > 0:
                alpha = feather_edge_alpha(alpha, margin_px=feather)

            blob = encode_depth_webp_bytes(
                u_ref, alpha, ocean,
                lossless=args.lossless,
                quality=args.quality,
                method=args.method,
            )
            new_bytes = len(blob)
            total_new += new_bytes
            stats = measure_roundtrip(blob, u_ref, ocean)
            delta_pct = (new_bytes - orig_bytes) / orig_bytes * 100.0
            print(
                f"[{proj:15s}] {target.name}: {orig_bytes/1024:6.1f}KB -> {new_bytes/1024:6.1f}KB "
                f"({delta_pct:+5.1f}%) | feather={feather:2d}px | "
                f"rmse_u={stats['rmse_u']:.5f} p95_u={stats['p95_u']:.5f} "
                f"max|dRGB|={stats['max_drg']} gray<=3={stats['gray_le3_pct']:.2f}%"
            )
            results.append((target, orig_bytes, new_bytes, stats))
            staged.append((target, blob))

        if do_apply:
            for target, blob in staged:
                target.write_bytes(blob)
            base_path = spec["base_path"]
            reg_updates[spec["dataset_id"]] = {
                "title": spec["title"],
                "description": spec["description"],
                "sizeBytes": base_path.stat().st_size,
                "sha256": sha256_file(base_path),
            }

    total_delta = (total_new - total_orig) / total_orig * 100.0
    print(f"TOTAL: {total_orig/1024:.1f}KB -> {total_new/1024:.1f}KB ({total_delta:+.1f}%)")
    if do_apply:
        update_registry(reg_updates)
        print(f"[registry] Updated {len(reg_updates)} bathymetry entries in {REGISTRY_PATH}")
    else:
        print("[dry-run] No files modified.")


if __name__ == "__main__":
    main()
