#!/usr/bin/env python3
"""
Batch 2 ingestion from D:\\map_source into storytelling-map:
  1. GEM Global Wind Power Tracker (June 2024) — Offshore Wind Projects (GeoJSON)
  2. IMF / World Bank AIS Vessel Density Rasters (global, oilgas, fishing)
     - Reads built-in pyramid overview frame 5 (2251x1063) for fast processing.
     - Applies log1p stretch & percentile normalization with crisp transparent RGBA ramps.
     - Outputs pre-warped WebP variants for Mercator, Equirectangular, and Equal-area
       projections with exact pixel-edge bounds [-180, -85, 180, 85].
  3. Updates atlas-data/registry.json and atlas-layers/registry.json cleanly.
"""
from __future__ import annotations

import csv
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None

MAP_SOURCE = Path(r"D:\map_source")
REPO_ROOT = Path(r"D:\Documents\GitHub\storytelling-map")
OUT_DIR = REPO_ROOT / "atlas-data" / "datasets" / "maritime-energy"
DATA_REGISTRY = REPO_ROOT / "atlas-data" / "registry.json"
LAYER_REGISTRY = REPO_ROOT / "atlas-layers" / "registry.json"

TARGET_BOUNDS = (-180.0, -85.0, 180.0, 85.0)
OUT_W, OUT_H = 2048, 1024
SRC_WEST, SRC_NORTH = -180.015311275, 85.002647937
SRC_EAST, SRC_SOUTH = SRC_WEST + 72006 * 0.005, SRC_NORTH - 33998 * 0.005
GALL_PETERS_STD_COS = math.cos(math.pi / 4)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def upsert_by_id(items: list[dict], new_entries: list[dict]) -> list[dict]:
    index = {entry["id"]: i for i, entry in enumerate(items)}
    for entry in new_entries:
        if entry["id"] in index:
            items[index[entry["id"]]] = entry
        else:
            index[entry["id"]] = len(items)
            items.append(entry)
    return items


# ---------------------------------------------------------------------------
# 1. Global Offshore Wind Projects (GEM June 2024)
# ---------------------------------------------------------------------------

def build_offshore_wind() -> dict:
    csv_path = MAP_SOURCE / "wind" / "Global-Wind-Power-Tracker-June-2024.csv"
    features: list[dict] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for idx, row in enumerate(reader):
            inst_type = (row.get("Installation Type") or "").strip()
            if "offshore" not in inst_type.lower():
                continue
            try:
                lat = float((row.get("Latitude") or "").strip())
                lon = float((row.get("Longitude") or "").strip())
            except ValueError:
                continue
            if not (math.isfinite(lat) and math.isfinite(lon) and -180 <= lon <= 180 and -85 <= lat <= 85):
                continue

            status_raw = (row.get("Status") or "").strip().lower()
            if status_raw == "operating":
                category = "operating"
            elif status_raw in ("construction", "pre-construction", "announced"):
                category = "development"
            else:
                category = "inactive"

            it_lower = inst_type.lower()
            if "floating" in it_lower:
                mount = "floating"
            elif "hard mount" in it_lower:
                mount = "fixed"
            else:
                mount = "unknown"

            cap_raw = (row.get("Capacity (MW)") or "").strip()
            try:
                cap_mw = round(float(cap_raw), 1)
                if cap_mw.is_integer():
                    cap_mw = int(cap_mw)
            except ValueError:
                cap_mw = None

            phase = (row.get("Phase Name") or "").strip()
            proj = (row.get("Project Name") or "").strip()
            name = f"{proj} ({phase})" if phase and phase != "--" else (proj or f"Offshore Wind {idx + 1}")
            start_yr = (row.get("Start year") or "").strip()
            start_year = int(start_yr) if start_yr.isdigit() else None

            features.append({
                "type": "Feature",
                "properties": {
                    "id": (row.get("GEM phase ID") or "").strip() or f"GEM-OW-{idx + 1}",
                    "name": name,
                    "country": (row.get("Country/Area") or "").strip(),
                    "operator": (row.get("Operator") or "").strip(),
                    "owner": (row.get("Owner") or "").strip(),
                    "category": category,
                    "mount_type": mount,
                    "status": status_raw or "unknown",
                    "capacity_mw": cap_mw,
                    "start_year": start_year,
                    "accuracy": (row.get("Location accuracy") or "").strip(),
                },
                "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
            })

    out_path = OUT_DIR / "world-offshore-wind.geojson"
    payload = json.dumps(
        {"type": "FeatureCollection", "features": features},
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    out_path.write_bytes(payload)
    return {
        "count": len(features),
        "sizeBytes": len(payload),
        "sha256": sha256_bytes(payload),
    }


# ---------------------------------------------------------------------------
# 2. Vessel Density Rasters (IMF / WBG AIS Density GeoTIFFs)
# ---------------------------------------------------------------------------

def mercator_y(lat_deg: np.ndarray | float):
    rad = np.deg2rad(np.clip(lat_deg, -85.051129, 85.051129))
    return np.log(np.tan(np.pi / 4.0 + rad / 2.0))


def mercator_lat(y: np.ndarray) -> np.ndarray:
    return np.rad2deg(2.0 * np.arctan(np.exp(y)) - np.pi / 2.0)


def equal_area_y(lat_deg: float) -> float:
    return math.sin(math.radians(max(-90.0, min(90.0, lat_deg)))) / GALL_PETERS_STD_COS


def equal_area_lat(y: np.ndarray) -> np.ndarray:
    return np.rad2deg(np.arcsin(np.clip(y * GALL_PETERS_STD_COS, -1.0, 1.0)))


def warp_array(src: np.ndarray, projection: str, out_w: int = OUT_W, out_h: int = OUT_H) -> np.ndarray:
    sh, sw = src.shape
    west, south, east, north = TARGET_BOUNDS

    lons = np.linspace(west, east, out_w, dtype=np.float32)
    xs = np.clip(((lons - SRC_WEST) / (SRC_EAST - SRC_WEST)) * (sw - 1), 0, sw - 1)

    t = (np.arange(out_h, dtype=np.float64) + 0.5) / out_h
    if projection == "mercator":
        yn, ys = mercator_y(north), mercator_y(south)
        lats = mercator_lat(yn - t * (yn - ys))
    elif projection == "equal-area":
        yn, ys = equal_area_y(north), equal_area_y(south)
        lats = equal_area_lat(yn - t * (yn - ys))
    else:  # equirectangular
        lats = north - t * (north - south)

    ys_idx = np.clip(((SRC_NORTH - lats) / (SRC_NORTH - SRC_SOUTH)) * (sh - 1), 0, sh - 1).astype(np.float32)

    # Bilinear interpolation (pure numpy, clean & fast)
    x0 = np.floor(xs).astype(np.int32)
    x1 = np.minimum(x0 + 1, sw - 1)
    fx = (xs - x0)[None, :]

    y0 = np.floor(ys_idx).astype(np.int32)
    y1 = np.minimum(y0 + 1, sh - 1)
    fy = (ys_idx - y0)[:, None]

    v00 = src[y0[:, None], x0[None, :]]
    v01 = src[y0[:, None], x1[None, :]]
    v10 = src[y1[:, None], x0[None, :]]
    v11 = src[y1[:, None], x1[None, :]]

    top = v00 * (1.0 - fx) + v01 * fx
    bot = v10 * (1.0 - fx) + v11 * fx
    return top * (1.0 - fy) + bot * fy


def colorize_density(norm: np.ndarray, stops: list[tuple[float, tuple[int, int, int, int]]]) -> np.ndarray:
    h, w = norm.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    ts = np.array([s[0] for s in stops], dtype=np.float32)
    colors = np.array([s[1] for s in stops], dtype=np.float32)
    for c in range(4):
        rgba[:, :, c] = np.clip(np.interp(norm, ts, colors[:, c]), 0, 255).astype(np.uint8)
    # Fully transparent for zero/near-zero noise floor
    rgba[norm <= 0.015, 3] = 0
    return rgba


RAMPS = {
    "global": [
        (0.00, (8, 47, 73, 0)),
        (0.12, (14, 116, 144, 70)),
        (0.35, (34, 211, 238, 165)),
        (0.65, (251, 191, 36, 220)),
        (0.90, (255, 247, 237, 248)),
        (1.00, (255, 255, 255, 255)),
    ],
    "oilgas": [
        (0.00, (6, 78, 59, 0)),
        (0.15, (20, 184, 166, 95)),
        (0.45, (245, 158, 11, 185)),
        (0.80, (251, 146, 60, 230)),
        (1.00, (255, 237, 213, 255)),
    ],
    "fishing": [
        (0.00, (6, 78, 59, 0)),
        (0.14, (16, 185, 129, 85)),
        (0.42, (132, 204, 22, 175)),
        (0.78, (250, 204, 21, 225)),
        (1.00, (254, 249, 195, 255)),
    ],
}


def process_vessel_density(tif_name: str, key: str, out_stem: str) -> dict:
    p = MAP_SOURCE / "Vessel_Density" / tif_name
    with Image.open(p) as im:
        im.seek(5)  # built-in overview 2251x1063
        raw = np.asarray(im, dtype=np.float32)

    # Mask GDAL_NODATA (2147483647) and non-positive values
    raw[(raw <= 0) | (raw >= 2_000_000_000)] = 0.0
    log_arr = np.log1p(raw)
    pos = log_arr[log_arr > 0]
    p_hi = float(np.percentile(pos, 99.6)) if pos.size else 1.0
    p_lo = float(np.percentile(pos, 5.0)) if pos.size else 0.0
    denom = max(1e-6, p_hi - p_lo)
    norm_src = np.clip((log_arr - p_lo) / denom, 0.0, 1.0)
    norm_src[raw == 0] = 0.0

    stats = {
        "nonzero_pct": round(100.0 * pos.size / raw.size, 2),
        "p996_raw": round(math.expm1(p_hi), 1),
        "max_raw": round(float(raw.max()), 1),
    }

    variant_info: dict[str, dict] = {}
    for proj, suffix in [("mercator", ""), ("equirectangular", ".equirectangular"), ("equal-area", ".equal-area")]:
        warped = warp_array(norm_src, proj)
        rgba = colorize_density(warped, RAMPS[key])
        out_path = OUT_DIR / f"{out_stem}{suffix}.webp"
        Image.fromarray(rgba, mode="RGBA").save(out_path, format="WEBP", quality=86, method=4)
        data = out_path.read_bytes()
        variant_info[proj] = {
            "relPath": f"atlas-data/datasets/maritime-energy/{out_stem}{suffix}.webp",
            "sizeBytes": len(data),
            "sha256": sha256_bytes(data),
        }

    return {"stats": stats, "variants": variant_info}


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Offshore Wind GeoJSON
    wind = build_offshore_wind()
    print(f"[GEOJSON] world-offshore-wind: {wind['count']:,} features, {wind['sizeBytes']/1024:.1f} KB")

    # 2. Vessel Density Rasters
    densities = {}
    for key, tif, stem in [
        ("global", "shipdensity_global.tif", "vessel-density-global"),
        ("oilgas", "shipdensity_oilgas_geotiff.tif", "vessel-density-oilgas"),
        ("fishing", "shipdensity_fishing.tif", "vessel-density-fishing"),
    ]:
        res = process_vessel_density(tif, key, stem)
        densities[stem] = res
        m = res["variants"]["mercator"]
        print(f"[RASTER]  {stem}: merc={m['sizeBytes']/1024:.1f} KB, nonzero={res['stats']['nonzero_pct']}%, p99.6={res['stats']['p996_raw']}")

    # 3. Update atlas-data/registry.json
    reg = json.loads(DATA_REGISTRY.read_text(encoding="utf-8"))
    new_datasets = [
        {
            "id": "world-offshore-wind",
            "title": "全球海上风电项目（GEM 2024-06）",
            "description": "1,801 offshore wind project phases worldwide from Global Energy Monitor Global Wind Power Tracker (June 2024): fixed-bottom (820), floating (381), and mount-unknown (600), with capacity (MW), operator, status, and start year.",
            "format": "geojson",
            "path": "atlas-data/datasets/maritime-energy/world-offshore-wind.geojson",
            "crs": "EPSG:4326",
            "geometryTypes": ["Point"],
            "featureIdField": "id",
            "fields": {
                "id": {"type": "string"},
                "name": {"type": "string"},
                "country": {"type": "string"},
                "operator": {"type": "string"},
                "owner": {"type": "string"},
                "category": {"type": "string", "description": "operating / development / inactive"},
                "mount_type": {"type": "string", "description": "fixed / floating / unknown"},
                "status": {"type": "string"},
                "capacity_mw": {"type": "number", "unit": "MW"},
                "start_year": {"type": "integer"},
                "accuracy": {"type": "string"}
            },
            "source": {
                "title": "Global Energy Monitor — Global Wind Power Tracker (June 2024)",
                "publisher": "Global Energy Monitor (GEM)",
                "url": "https://globalenergymonitor.org/projects/global-wind-power-tracker/",
                "accessedAt": "2026-12-29"
            },
            "license": {
                "name": "CC BY 4.0",
                "url": "https://creativecommons.org/licenses/by/4.0/",
                "attribution": "Global Energy Monitor — Global Wind Power Tracker, June 2024 (CC BY 4.0).",
                "redistributable": True
            },
            "version": "gem-wind-2024-06",
            "checksum": {"algorithm": "sha256", "value": wind["sha256"]},
            "sizeBytes": wind["sizeBytes"],
            "caveats": [
                "Filtered to Offshore installation types (hard mount, floating, mount unknown); onshore wind excluded.",
                "Location accuracy varies between exact and approximate as reported by GEM."
            ],
            "tags": ["wind", "offshore", "renewable", "global", "gem"]
        }
    ]

    raster_meta = [
        (
            "vessel-density-global",
            "全球船舶 AIS 活动密度（IMF / WBG 2015–2021）",
            "Log-stretched global ship density raster (all vessel categories combined, 2015–2021 hourly AIS positions) pre-warped to Mercator, Equirectangular and Equal-area rows.",
            ["global", "ais", "shipping", "density", "raster"],
        ),
        (
            "vessel-density-oilgas",
            "全球油气海工活动密度（IMF / WBG 2015–2021）",
            "Log-stretched Oil & Gas AIS density raster (platforms, rigs, FPSOs, 2015–2021) pre-warped to Mercator, Equirectangular and Equal-area rows.",
            ["global", "ais", "oil-gas", "offshore", "density", "raster"],
        ),
        (
            "vessel-density-fishing",
            "全球渔船 AIS 活动密度（IMF / WBG 2015–2021）",
            "Log-stretched fishing vessel AIS density raster (2015–2021) pre-warped to Mercator, Equirectangular and Equal-area rows.",
            ["global", "ais", "fishing", "density", "raster"],
        ),
    ]

    for ds_id, title, desc, tags in raster_meta:
        info = densities[ds_id]
        m = info["variants"]["mercator"]
        new_datasets.append({
            "id": ds_id,
            "title": title,
            "description": desc,
            "format": "raster",
            "path": m["relPath"],
            "crs": "EPSG:4326",
            "geometryTypes": [],
            "bounds": list(TARGET_BOUNDS),
            "valueRange": [0, 1],
            "unit": "log-normalized AIS density",
            "source": {
                "title": "IMF World Seaborne Trade Monitoring System / WBG Offshore Wind Development Program — Global Ship Density",
                "publisher": "International Monetary Fund (IMF) & World Bank Group",
                "url": "https://datacatalog.worldbank.org/search/dataset/0037580/Global-Shipping-Traffic-Density",
                "accessedAt": "2026-12-29"
            },
            "license": {
                "name": "CC BY 4.0",
                "url": "https://creativecommons.org/licenses/by/4.0/",
                "attribution": "Global Shipping Traffic Density — IMF / World Bank Group (2015–2021 AIS, CC BY 4.0).",
                "redistributable": True
            },
            "version": "imf-wbg-2015-2021-log1p",
            "checksum": {"algorithm": "sha256", "value": m["sha256"]},
            "sizeBytes": m["sizeBytes"],
            "projectionVariants": {
                "equirectangular": info["variants"]["equirectangular"]["relPath"],
                "equal-area": info["variants"]["equal-area"]["relPath"],
            },
            "caveats": [
                "Derived from hourly AIS positions Jan 2015–Feb 2021 (overview resampled to ~0.16° and log1p-stretched to p99.6 for corridor visibility); historical baseline only, not real-time traffic."
            ],
            "tags": tags,
        })

    reg["datasets"] = upsert_by_id(reg["datasets"], new_datasets)
    DATA_REGISTRY.write_text(json.dumps(reg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 4. Update atlas-layers/registry.json
    lreg = json.loads(LAYER_REGISTRY.read_text(encoding="utf-8"))
    new_layers = [
        {
            "id": "global-offshore-wind",
            "catalogGroup": "global-energy",
            "title": {"zh": "全球海上风电项目（GEM 2024）", "en": "Global offshore wind projects (GEM 2024)"},
            "description": {
                "zh": "Global Energy Monitor 2024-06 全球 1,801 个海上风电项目分期（固定式 820、漂浮式 381、未知基础 600），按投运 / 在建开发 / 暂停取消分类。",
                "en": "1,801 offshore wind project phases from GEM Global Wind Power Tracker (June 2024): fixed-bottom (820), floating (381), unknown (600)."
            },
            "recipe": "symbols",
            "data": {"dataset": "world-offshore-wind"},
            "params": {
                "categoryField": "category",
                "categories": {
                    "operating": {
                        "label": {"zh": "已投运海上风电", "en": "Operating offshore wind"},
                        "color": "#34d399",
                        "shape": "circle",
                        "sizePx": 5.0,
                        "strokeColor": "#064e3b",
                        "strokeWidth": 0.65
                    },
                    "development": {
                        "label": {"zh": "在建 / 拟建 / 规划", "en": "Construction / pre-const. / announced"},
                        "color": "#a7f3d0",
                        "shape": "diamond",
                        "sizePx": 4.8,
                        "strokeColor": "#047857",
                        "strokeWidth": 0.65
                    },
                    "inactive": {
                        "label": {"zh": "搁置 / 取消 / 退役", "en": "Shelved / cancelled / retired"},
                        "color": "#94a3b8",
                        "shape": "ring",
                        "sizePx": 4.0,
                        "strokeColor": "#e2e8f0",
                        "strokeWidth": 0.55
                    }
                }
            },
            "toggleable": True,
            "legend": {"title": {"zh": "全球海上风电（GEM 2024-06）", "en": "Offshore wind (GEM 2024-06)"}},
            "tooltip": [
                {"field": "name", "label": {"zh": "项目名称", "en": "Project"}},
                {"field": "country", "label": {"zh": "国家/地区", "en": "Country"}},
                {"field": "capacity_mw", "label": {"zh": "容量（MW）", "en": "Capacity (MW)"}},
                {"field": "mount_type", "label": {"zh": "基础类型", "en": "Foundation"}},
                {"field": "status", "label": {"zh": "状态", "en": "Status"}},
                {"field": "operator", "label": {"zh": "作业者", "en": "Operator"}}
            ],
            "tags": ["wind", "offshore", "renewable", "global", "gem"],
            "scope": "global"
        },
        {
            "id": "vessel-density-global",
            "catalogGroup": "global-energy",
            "title": {"zh": "全球船舶密度热力图（AIS 2015–2021）", "en": "Global ship traffic density (AIS 2015–2021)"},
            "description": {
                "zh": "IMF / 世界银行 2015–2021 全球全船型 AIS 密度对数拉伸热力图，直观凸显全球主干航道与港口热点。",
                "en": "Log-stretched IMF / World Bank global AIS ship density raster (2015–2021), highlighting major shipping corridors and hubs."
            },
            "recipe": "raster",
            "data": {"dataset": "vessel-density-global"},
            "params": {"opacity": 0.85},
            "toggleable": True,
            "legend": {
                "title": {"zh": "全球船舶密度（对数色带）", "en": "Global ship density (log scale)"},
                "items": [
                    {"label": {"zh": "低密度航迹", "en": "Low density"}, "color": "#0e7490", "shape": "square"},
                    {"label": {"zh": "主干航道", "en": "Main corridor"}, "color": "#22d3ee", "shape": "square"},
                    {"label": {"zh": "高密度热点", "en": "High density hub"}, "color": "#fbbf24", "shape": "square"}
                ]
            },
            "tags": ["ais", "shipping", "density", "raster", "global"],
            "scope": "global"
        },
        {
            "id": "vessel-density-oilgas",
            "catalogGroup": "global-energy",
            "title": {"zh": "油气作业船密度热力图（AIS）", "en": "Oil & gas vessel density (AIS)"},
            "description": {
                "zh": "IMF / 世界银行 2015–2021 海洋油气平台、钻井平台与 FPSO 相关 AIS 活动密度（对数拉伸）。",
                "en": "Log-stretched AIS density for offshore platforms, rigs and FPSOs (IMF / World Bank, 2015–2021)."
            },
            "recipe": "raster",
            "data": {"dataset": "vessel-density-oilgas"},
            "params": {"opacity": 0.88},
            "toggleable": True,
            "legend": {
                "title": {"zh": "油气海工密度（对数色带）", "en": "Oil & gas AIS density (log scale)"},
                "items": [
                    {"label": {"zh": "稀疏作业", "en": "Sparse"}, "color": "#14b8a6", "shape": "square"},
                    {"label": {"zh": "密集作业区", "en": "Active cluster"}, "color": "#f59e0b", "shape": "square"}
                ]
            },
            "tags": ["ais", "oil-gas", "offshore", "density", "raster", "global"],
            "scope": "global"
        },
        {
            "id": "vessel-density-fishing",
            "catalogGroup": "global-energy",
            "title": {"zh": "全球渔船密度热力图（AIS）", "en": "Global fishing vessel density (AIS)"},
            "description": {
                "zh": "IMF / 世界银行 2015–2021 全球渔船 AIS 活动密度（对数拉伸），用于辅助评估海上施工作业干扰。",
                "en": "Log-stretched fishing vessel AIS density raster (IMF / World Bank, 2015–2021) for offshore survey planning context."
            },
            "recipe": "raster",
            "data": {"dataset": "vessel-density-fishing"},
            "params": {"opacity": 0.82},
            "toggleable": True,
            "legend": {
                "title": {"zh": "渔船活动密度（对数色带）", "en": "Fishing AIS density (log scale)"},
                "items": [
                    {"label": {"zh": "中低强度", "en": "Moderate"}, "color": "#10b981", "shape": "square"},
                    {"label": {"zh": "高强度作业区", "en": "Intensive"}, "color": "#a3e635", "shape": "square"}
                ]
            },
            "tags": ["ais", "fishing", "density", "raster", "global"],
            "scope": "global"
        }
    ]
    lreg["layers"] = upsert_by_id(lreg["layers"], new_layers)
    LAYER_REGISTRY.write_text(json.dumps(lreg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Updated atlas-data/registry.json and atlas-layers/registry.json (Batch 2).")


if __name__ == "__main__":
    main()
