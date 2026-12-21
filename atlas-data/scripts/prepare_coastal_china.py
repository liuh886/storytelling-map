#!/usr/bin/env python3
"""Prepare public thematic layers for the China Coastal Cities Atlas showcase.

Sources
-------
* City statistics, migration flows and labels: extracted from the existing
  `coastal-cities/index.html` topic dataset (2025 statistical bulletins /
  yearbooks; trend and age structure are graded judgements, not census values).
* Provincial boundaries: Natural Earth 1:50m Admin 1 states/provinces (Public Domain).
* Bathymetry: NOAA ETOPO1 via NOAA CoastWatch ERDDAP, 0.05° subset (Public Domain).
* Graticule: generated 2° grid (CC0).

Outputs under `atlas-data/datasets/coastal-china/`; cache under
`atlas-data/.cache/coastal-china/`. Re-run stages independently:

    python atlas-data/scripts/prepare_coastal_china.py all
    python atlas-data/scripts/prepare_coastal_china.py vectors base bathymetry dossiers registry
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

from scipy.io import netcdf_file
from shapely.geometry import LineString, Point, Polygon, box, mapping, shape

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prepare_europe_atlas as pea  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_ROOT = REPO_ROOT / "atlas-data"
OUT_DIR = DATA_ROOT / "datasets" / "coastal-china"
CACHE_DIR = DATA_ROOT / ".cache" / "coastal-china"

NE_ADM1_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/"
    "geojson/ne_50m_admin_1_states_provinces_lakes.geojson"
)
ETOPO_CHINA_URL = (
    "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.nc"
    "?altitude%5B(5):3:(50)%5D%5B(75):3:(155)%5D"
)
BATHY_BOUNDS = (74.975, 4.975, 155.025, 50.025)  # pixel edges of the 0.05° ETOPO1 grid (75–155°E, 5–50°N)
MAP_BBOX = (103.0, 14.0, 130.0, 44.0)

# Fixed atlas view used to convert pixel-authored callout positions to lon/lat.
ATLAS_VIEW = {"center": [115.5, 30.0], "zoom": 4.25, "width": 1440, "height": 900}

CITY_EN = {
    "丹东": "Dandong", "大连": "Dalian", "营口": "Yingkou", "盘锦": "Panjin", "锦州": "Jinzhou",
    "葫芦岛": "Huludao", "秦皇岛": "Qinhuangdao", "唐山": "Tangshan", "天津": "Tianjin", "沧州": "Cangzhou",
    "滨州": "Binzhou", "东营": "Dongying", "潍坊": "Weifang", "烟台": "Yantai", "威海": "Weihai",
    "青岛": "Qingdao", "日照": "Rizhao", "连云港": "Lianyungang", "盐城": "Yancheng", "南通": "Nantong",
    "上海": "Shanghai", "嘉兴": "Jiaxing", "杭州": "Hangzhou", "绍兴": "Shaoxing", "宁波": "Ningbo",
    "舟山": "Zhoushan", "台州": "Taizhou", "温州": "Wenzhou", "宁德": "Ningde", "福州": "Fuzhou",
    "莆田": "Putian", "泉州": "Quanzhou", "厦门": "Xiamen", "漳州": "Zhangzhou", "潮州": "Chaozhou",
    "汕头": "Shantou", "揭阳": "Jieyang", "汕尾": "Shanwei", "惠州": "Huizhou", "深圳": "Shenzhen",
    "东莞": "Dongguan", "广州": "Guangzhou", "中山": "Zhongshan", "珠海": "Zhuhai", "江门": "Jiangmen",
    "阳江": "Yangjiang", "茂名": "Maoming", "湛江": "Zhanjiang", "北海": "Beihai", "钦州": "Qinzhou",
    "防城港": "Fangchenggang", "海口": "Haikou", "儋州": "Danzhou", "三亚": "Sanya",
}
PROVINCE_EN = {
    "辽宁": "Liaoning", "河北": "Hebei", "天津": "Tianjin", "山东": "Shandong", "江苏": "Jiangsu",
    "上海": "Shanghai", "浙江": "Zhejiang", "福建": "Fujian", "广东": "Guangdong", "广西": "Guangxi",
    "海南": "Hainan",
}
REGION_BY_PROVINCE = {
    "辽宁": ("环渤海", "Bohai Rim"), "河北": ("环渤海", "Bohai Rim"), "天津": ("环渤海", "Bohai Rim"),
    "山东": ("环渤海", "Bohai Rim"),
    "江苏": ("长三角", "Yangtze Delta"), "上海": ("长三角", "Yangtze Delta"), "浙江": ("长三角", "Yangtze Delta"),
    "福建": ("海峡西岸", "West Strait"),
    "广东": ("粤港澳", "Greater Bay"),
    "广西": ("北部湾", "Beibu Gulf"),
    "海南": ("海南自贸港", "Hainan FTP"),
}
TREND_EN = {
    "强流入": "Strong inflow", "流入": "Inflow", "基本稳定": "Stable",
    "缓慢减少": "Slow decline", "明显减少": "Marked decline",
}
AGE_EN = {
    "年轻": "Young", "中等": "Medium", "偏老": "Ageing", "深度老龄化倾向": "Deep-ageing tendency",
}
LANG_GROUP_EN = {
    "东北官话": "NE Mandarin", "胶辽官话": "Jiao-Liao Mandarin", "冀鲁官话": "Ji-Lu Mandarin",
    "江淮官话": "Jianghuai Mandarin", "吴语": "Wu", "闽东语": "Eastern Min", "莆仙语": "Puxian Min",
    "闽南语": "Southern Min", "潮汕话": "Teochew", "客家话": "Hakka", "粤语": "Cantonese", "海南话": "Hainanese",
}
ROLE_LABEL = {
    "municipality": ("直辖市", "Municipality"),
    "capital": ("省会城市", "Provincial capital"),
    "plan_city": ("计划单列市", "Sub-provincial city"),
    "other": ("其他沿海城市", "Other coastal city"),
}
PLAN_CITIES = {"大连", "青岛", "宁波", "厦门", "深圳"}
CAPITALS = {"杭州", "福州", "广州", "海口"}
MUNICIPALITIES = {"天津", "上海"}


def lang_group(value: str) -> str:
    if "潮汕" in value or "海陆丰" in value:
        return "潮汕话"
    if value.startswith("海南话"):
        return "海南话"
    if value.startswith("儋州话"):
        return "粤语"
    if value.startswith("闽东"):
        return "闽东语"
    if value.startswith("莆仙"):
        return "莆仙语"
    if value.startswith("闽南"):
        return "闽南语"
    if value.startswith("吴语"):
        return "吴语"
    if value.startswith("江淮"):
        return "江淮官话"
    if value.startswith("胶辽"):
        return "胶辽官话"
    if value.startswith("东北"):
        return "东北官话"
    if value.startswith("冀鲁"):
        return "冀鲁官话"
    if value.startswith("客家"):
        return "客家话"
    return "粤语"



TAIWAN_AGGREGATE_NOTE = (
    "台湾为地区汇总口径（2024 年公开统计近似值），并非地级市口径；"
    "仅用于沿海图集对照展示，不代表官方统计发布。"
)
TAIWAN_AGGREGATE_NOTE_EN = (
    "Taiwan is shown as a region-level aggregate (approximate public 2024 statistics), "
    "not a prefecture-level city; for atlas comparison only, not an official statistical release."
)


def taiwan_properties() -> dict:
    """Aggregate region-level record for Taiwan (approximate public 2024 figures)."""
    return {
        "idx": 54,
        "name": "台湾",
        "name_en": "Taiwan",
        "province": "台湾",
        "province_en": "Taiwan",
        "region": "台湾",
        "region_en": "Taiwan",
        "lat": 23.75,
        "lon": 121.0,
        "population_wan": 2340,
        "area_km2": 36197,
        "gdp_yi": 56600,
        "gdp_growth_pct": 4.6,
        "primary_pct": 1.5,
        "secondary_pct": 36.5,
        "tertiary_pct": 62,
        "gdp_per_capita_wan": round(56600 / 2340, 1),
        "density_per_km2": round(2340 * 10000 / 36197),
        "language": "国语 / 闽南语 / 客家话",
        "language_group": "闽南语",
        "language_en": "Southern Min",
        "language_group_en": "Southern Min",
        "trend": "缓慢减少",
        "trend_en": TREND_EN["缓慢减少"],
        "age_structure": "深度老龄化倾向",
        "age_structure_en": AGE_EN["深度老龄化倾向"],
        "city_role": "other",
        "city_role_zh": "地区汇总",
        "city_role_en": "Regional aggregate",
        "is_hub": False,
        "hub_tier": "",
        "famous_count": 0,
        "milestone_count": 0,
        "approx": True,
        "aggregate": True,
        "aggregate_note": TAIWAN_AGGREGATE_NOTE,
        "aggregate_note_en": TAIWAN_AGGREGATE_NOTE_EN,
    }


def load_taiwan_geometry():
    """Taiwan island geometry from Natural Earth 1:50m Admin 0 (public domain)."""
    raw_path = pea.download(pea.NE_COUNTRIES_URL, CACHE_DIR / "ne_50m_admin_0_countries.geojson")
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    from shapely.geometry import shape
    for feature in raw.get("features", []):
        props = feature.get("properties") or {}
        if (props.get("ADMIN") or props.get("NAME")) in ("Taiwan", "Taiwan, Province of China"):
            geom = shape(feature["geometry"])
            if not geom.is_valid:
                geom = geom.buffer(0)
            return geom.simplify(0.02, preserve_topology=True)
    raise RuntimeError("Taiwan geometry not found in Natural Earth countries dataset")

def pixel_to_lonlat(px: float, py: float, view=ATLAS_VIEW) -> tuple[float, float]:
    world = 512 * (2 ** view["zoom"])
    cx = (view["center"][0] + 180) / 360 * world
    lat_r = math.radians(view["center"][1])
    cy = (1 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * world
    wx = px + cx - view["width"] / 2
    wy = py + cy - view["height"] / 2
    lon = wx / world * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * wy / world))))
    return round(lon, 4), round(lat, 4)


def _load_legacy():
    cache = CACHE_DIR / "legacy-coastal-data.json"
    cache.parent.mkdir(parents=True, exist_ok=True)
    script = Path(__file__).with_name("extract_legacy_coastal_data.mjs")
    subprocess.run(["node", str(script), str(cache)], check=True, cwd=str(REPO_ROOT))
    return json.loads(cache.read_text(encoding="utf-8"))


def _gdp_text(gdp_yi):
    if gdp_yi >= 10000:
        return f"{gdp_yi / 10000:.2f} 万亿元", f"¥{gdp_yi / 10000:.2f}tn"
    return f"{gdp_yi:,.0f} 亿元", f"¥{gdp_yi / 1000:.1f}bn"


def _pop_text(pop_wan):
    return f"{pop_wan:,.0f} 万人", f"{pop_wan / 100:.2f}M"


def _label_feature(lon, lat, llon, llat, text, text_en, sub, sub_en, tone="blue", fid="label"):
    return pea.feature(
        Point(lon, lat),
        {
            "id": fid,
            "text": text,
            "text_en": text_en,
            "sub": sub,
            "sub_en": sub_en,
            "tone": tone,
            "size": "sm",
            "leader": llon is not None,
            **(
                {"label_lon": llon, "label_lat": llat}
                if llon is not None
                else {}
            ),
        },
        fid,
    )


def _plain_label(px, py, text, text_en, tone="plain"):
    lon, lat = pixel_to_lonlat(px, py)
    return pea.feature(
        Point(lon, lat),
        {
            "id": f"region-{text_en.replace(' ', '-')}", "text": text, "text_en": text_en,
            "sub": "", "sub_en": "", "tone": tone, "size": "sm", "leader": False,
            "label_lon": lon, "label_lat": lat,
        },
    )


def _callout(city, px, py, sub_zh, sub_en, tone="blue"):
    lon = CITY_BY_NAME[city]["lon"]
    lat = CITY_BY_NAME[city]["lat"]
    llon, llat = pixel_to_lonlat(px, py)
    return _label_feature(
        lon, lat, llon, llat,
        city, CITY_BY_NAME[city]["name_en"],
        sub_zh, sub_en, tone=tone, fid=f"callout-{CITY_BY_NAME[city]['name_en'].lower()}",
    )


CITY_BY_NAME = {}


def stage_vectors():
    pea.ensure_dirs()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    legacy = _load_legacy()
    cities = legacy["CITIES"]
    coast = json.loads((REPO_ROOT / "coastal-cities" / "coast.geojson").read_text(encoding="utf-8"))
    coast_by_idx = {f["properties"]["idx"]: f for f in coast["features"]}

    props_by_idx = {}
    for idx, c in enumerate(cities):
        (name, province, lat, lon, pop_wan, area, gdp, growth, ind, language, trend, age,
         moat, risk, people, milestones) = c[:16]
        region_zh, region_en = REGION_BY_PROVINCE[province]
        group = lang_group(language)
        role = (
            "municipality" if name in MUNICIPALITIES
            else "capital" if name in CAPITALS
            else "plan_city" if name in PLAN_CITIES
            else "other"
        )
        role_zh, role_en = ROLE_LABEL[role]
        props = {
            "idx": idx,
            "name": name,
            "name_en": CITY_EN[name],
            "province": province,
            "province_en": PROVINCE_EN[province],
            "region": region_zh,
            "region_en": region_en,
            "lat": lat,
            "lon": lon,
            "population_wan": pop_wan,
            "area_km2": area,
            "gdp_yi": gdp,
            "gdp_growth_pct": growth,
            "primary_pct": ind[0],
            "secondary_pct": ind[1],
            "tertiary_pct": ind[2],
            "gdp_per_capita_wan": round(gdp / pop_wan, 1),
            "density_per_km2": round(pop_wan * 10000 / area),
            "language": language,
            "language_group": group,
            "language_en": LANG_GROUP_EN[group],
            "language_group_en": LANG_GROUP_EN[group],
            "trend": trend,
            "trend_en": TREND_EN[trend],
            "age_structure": age,
            "age_structure_en": AGE_EN[age],
            "city_role": role,
            "city_role_zh": role_zh,
            "city_role_en": role_en,
            "is_hub": role != "other",
            "hub_tier": role if role != "other" else "",
            "famous_count": len(people or []),
            "milestone_count": len(milestones or []),
        }
        props_by_idx[idx] = props
        CITY_BY_NAME[name] = props

    # Taiwan: region-level aggregate added so the coastal atlas covers all
    # coastal China including Taiwan (geometry from Natural Earth Admin 0).
    taiwan_props = taiwan_properties()
    CITY_BY_NAME[taiwan_props["name"]] = taiwan_props
    taiwan_geom = load_taiwan_geometry()

    # cities polygons (existing simplified coastal city boundaries enriched with stats)
    poly_features = []
    for idx in range(len(cities)):
        source = coast_by_idx.get(idx)
        if not source:
            continue
        poly_features.append(
            {"type": "Feature", "id": props_by_idx[idx]["name_en"], "geometry": source["geometry"], "properties": props_by_idx[idx]}
        )
    poly_features.append(
        {"type": "Feature", "id": taiwan_props["name_en"], "geometry": mapping(taiwan_geom), "properties": taiwan_props}
    )
    pea.write_geojson(OUT_DIR / "coastal-cities-china.geojson", poly_features)

    point_features = [
        {
            "type": "Feature",
            "id": p["name_en"],
            "geometry": {"type": "Point", "coordinates": [p["lon"], p["lat"]]},
            "properties": p,
        }
        for p in list(props_by_idx.values()) + [taiwan_props]
    ]
    pea.write_geojson(OUT_DIR / "coastal-cities-points.geojson", point_features)

    # curved migration arcs (quadratic Bezier densified to LineStrings)
    flow_features = []
    for i, (olng, olat, target_idx, weight) in enumerate(legacy["FLOWS"]):
        target = props_by_idx[target_idx]
        x1, y1, x2, y2 = olng, olat, target["lon"], target["lat"]
        dx, dy = x2 - x1, y2 - y1
        dist = math.hypot(dx, dy) or 0.001
        nx, ny = -dy / dist, dx / dist
        bow = 0.16 * dist
        cx, cy = (x1 + x2) / 2 + nx * bow, (y1 + y2) / 2 + ny * bow
        coords = []
        for k in range(25):
            t = k / 24
            u = 1 - t
            coords.append([round(u * u * x1 + 2 * u * t * cx + t * t * x2, 4), round(u * u * y1 + 2 * u * t * cy + t * t * y2, 4)])
        strength = "strong" if weight >= 2 else "moderate"
        strength_zh = {"moderate": "一般联系", "strong": "较强联系"}[strength]
        strength_en = {"moderate": "Moderate", "strong": "Strong"}[strength]
        flow_features.append(
            pea.feature(
                LineString(coords),
                {
                    "id": f"flow-{i + 1:02d}",
                    "weight": weight,
                    "strength": strength,
                    "strength_zh": strength_zh,
                    "strength_en": strength_en,
                    "target": target["name"],
                    "target_en": target["name_en"],
                    "target_name": target["name"],
                    "target_name_en": target["name_en"],
                },
                f"flow-{i + 1:02d}",
            )
        )
    pea.write_geojson(OUT_DIR / "coastal-china-flows.geojson", flow_features)

    # ---- base labels (shared by all three plates)
    base_labels = [
        _plain_label(755, 86, "环渤海", "Bohai Rim"),
        _plain_label(738, 350, "长三角", "Yangtze Delta"),
        _plain_label(744, 532, "海峡西岸", "West Strait"),
        _plain_label(620, 575, "粤港澳", "Greater Bay"),
        _plain_label(468, 676, "北部湾", "Beibu Gulf"),
        _plain_label(658, 772, "海南自贸港", "Hainan FTP"),
        _plain_label(812, 235, "渤海", "Bohai Sea", "sea"),
        _plain_label(1045, 228, "黄海", "Yellow Sea", "sea"),
        _plain_label(1135, 560, "东海", "East China Sea", "sea"),
        _plain_label(1045, 625, "台湾海峡", "Taiwan Strait", "sea"),
        _plain_label(795, 782, "南海", "South China Sea", "sea"),
        _plain_label(1220, 285, "太平洋", "Pacific Ocean", "sea"),
    ]
    base_labels.append(
        pea.feature(
            Point(121.0, 23.75),
            {
                "id": "region-Taiwan", "text": "台湾", "text_en": "Taiwan",
                "sub": "", "sub_en": "", "tone": "plain", "size": "sm", "leader": False,
                "label_lon": 121.0, "label_lat": 23.75,
            },
        )
    )
    pea.write_geojson(OUT_DIR / "coastal-china-base-labels.geojson", base_labels)

    # ---- economy callouts
    econ_cities = [
        ("上海", 1030, 386, "blue"), ("深圳", 742, 700, "blue"), ("广州", 570, 628, "blue"),
        ("杭州", 1000, 446, "slate"), ("宁波", 1025, 505, "slate"), ("天津", 635, 190, "slate"),
        ("青岛", 940, 280, "slate"), ("福州", 910, 560, "slate"), ("厦门", 905, 615, "slate"),
    ]
    econ_labels = []
    for city, px, py, tone in econ_cities:
        p = CITY_BY_NAME[city]
        gdp_zh, gdp_en = _gdp_text(p["gdp_yi"])
        sub_zh = f"GDP {gdp_zh} · 增长 +{p['gdp_growth_pct']}%"
        sub_en = f"GDP {gdp_en} · +{p['gdp_growth_pct']}%"
        econ_labels.append(_callout(city, px, py, sub_zh, sub_en, tone))
    pea.write_geojson(OUT_DIR / "coastal-china-economy-labels.geojson", econ_labels)

    # ---- people callouts: strong inflow / inflow / ageing sentinels
    people_cities = [
        ("深圳", 772, 692, "red"), ("广州", 530, 622, "red"), ("东莞", 760, 642, "red"),
        ("惠州", 735, 668, "red") if False else None,
        ("杭州", 985, 455, "red"), ("上海", 1035, 392, "blue"),
        ("厦门", 905, 612, "blue"), ("海口", 700, 800, "blue"),
        ("丹东", 1050, 98, "slate"), ("南通", 950, 345, "slate"),
    ]
    people_labels = []
    for item in people_cities:
        if not item:
            continue
        city, px, py, tone = item
        p = CITY_BY_NAME[city]
        pop_zh, pop_en = _pop_text(p["population_wan"])
        sub_zh = f"{pop_zh} · {p['trend']} · {p['age_structure']}"
        sub_en = f"{pop_en} · {p['trend_en']} · {p['age_structure_en']}"
        people_labels.append(_callout(city, px, py, sub_zh, sub_en, tone))
    pea.write_geojson(OUT_DIR / "coastal-china-people-labels.geojson", people_labels)

    # ---- culture callouts: one anchor per dialect group
    culture_cities = [
        ("丹东", 1048, 96, "slate"), ("天津", 635, 190, "blue"), ("青岛", 940, 280, "blue"),
        ("南通", 952, 342, "blue"), ("上海", 1030, 388, "blue"), ("福州", 895, 548, "blue"),
        ("莆田", 985, 585, "green"), ("厦门", 895, 627, "blue"), ("汕头", 845, 692, "red"),
        ("惠州", 705, 742, "amber"), ("广州", 530, 622, "red"), ("海口", 700, 800, "green"),
    ]
    culture_labels = []
    for city, px, py, tone in culture_cities:
        p = CITY_BY_NAME[city]
        sub_zh = p["language"]
        sub_en = p["language_group_en"]
        culture_labels.append(_callout(city, px, py, sub_zh, sub_en, tone))
    pea.write_geojson(OUT_DIR / "coastal-china-culture-labels.geojson", culture_labels)
    print(f"[vectors] {len(poly_features)} cities, {len(flow_features)} flows, labels base/econ/people/culture")


def stage_base():
    pea.ensure_dirs()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    raw_path = pea.download(NE_ADM1_URL, CACHE_DIR / "ne_50m_admin_1_states_provinces.geojson")
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    clip = box(*MAP_BBOX)
    features = []
    for f in raw["features"]:
        p = f.get("properties") or {}
        if (p.get("iso_a2") or p.get("adm0_a3")) != "CN" and p.get("admin") != "China" and p.get("adm0_a3") != "CHN":
            continue
        geom = f.get("geometry")
        if not geom:
            continue
        try:
            shp = shape(geom)
            if not shp.is_valid:
                shp = shp.buffer(0)
            clipped = shp.intersection(clip)
            if clipped.is_empty:
                continue
            simplified = clipped.simplify(0.015, preserve_topology=True)
            features.append(
                pea.feature(
                    simplified,
                    {
                        "name": p.get("name_en") or p.get("name") or "",
                        "name_zh": p.get("name_zh") or p.get("name") or "",
                        "name_en": p.get("name_en") or p.get("name") or "",
                        "iso_3166_2": p.get("iso_3166_2") or "",
                    },
                    p.get("iso_3166_2") or None,
                )
            )
        except Exception as exc:  # pragma: no cover
            print(f"[skip province] {p.get('name')}: {exc}")
    taiwan_geom = load_taiwan_geometry()
    features.append(
        pea.feature(
            taiwan_geom,
            {"name": "Taiwan", "name_zh": "台湾", "name_en": "Taiwan", "iso_3166_2": "TW"},
            "TW",
        )
    )
    pea.write_geojson(OUT_DIR / "china-provinces-50m.geojson", features)

    west, south, east, north = MAP_BBOX
    lines = []
    for lon in range(int(math.ceil(west / 2) * 2), int(east) + 1, 2):
        lines.append(pea.feature(LineString([(lon, south), (lon, north)]), {"axis": "meridian", "value": lon}, f"meridian-{lon}"))
    for lat in range(int(math.ceil(south / 2) * 2), int(north) + 1, 2):
        lines.append(pea.feature(LineString([(west, lat), (east, lat)]), {"axis": "parallel", "value": lat}, f"parallel-{lat}"))
    pea.write_geojson(OUT_DIR / "china-coast-graticule-2deg.geojson", lines)


def stage_bathymetry():
    pea.ensure_dirs()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    nc_path = pea.download(ETOPO_CHINA_URL, CACHE_DIR / "etopo1-china-coast-005deg.nc")
    nc = netcdf_file(str(nc_path), "r", mmap=False)
    lat = nc.variables["latitude"].data.astype(float)
    lon = nc.variables["longitude"].data.astype(float)
    alt = nc.variables["altitude"].data.astype(float)
    nc.close()
    pea.render_bathymetry_variants(lat, lon, alt, OUT_DIR / "bathymetry-china-coast.webp")


def geojson_entry(did, title, description, path, geometry_types, fields, source, license_obj, tags, caveats=None):
    entry = {
        "id": did,
        "title": title,
        "description": description,
        "format": "geojson",
        "path": f"atlas-data/datasets/coastal-china/{path}",
        "crs": "EPSG:4326",
        "geometryTypes": geometry_types,
        "fields": fields,
        "source": source,
        "license": license_obj,
        "version": "2026-12-19",
        "tags": tags,
    }
    if caveats:
        entry["caveats"] = caveats
    return entry


def raster_entry(did, title, description, path, bounds, value_range, unit, source, license_obj, tags, caveats=None):
    entry = {
        "id": did,
        "title": title,
        "description": description,
        "format": "raster",
        "path": f"atlas-data/datasets/coastal-china/{path}",
        "crs": "EPSG:4326",
        "geometryTypes": [],
        "bounds": bounds,
        "valueRange": value_range,
        "unit": unit,
        "source": source,
        "license": license_obj,
        "version": "2026-12-19",
        "tags": tags,
    }
    if caveats:
        entry["caveats"] = caveats
    if str(path).endswith(".webp"):
        entry["projectionVariants"] = pea.projection_variant_paths(entry["path"])
    return entry


def stage_dossiers():
    """Build the rich city dossier data for the editorial atlas page.

    Preserves the original legacy dossier content (stats, industries and
    representative enterprises, moat, risk, 111 figures with stories and 125
    milestones with stories) while adding English labels / names where the
    source has them. Narrative prose stays in its original Chinese wording.
    """
    legacy = _load_legacy()
    cities = legacy["CITIES"]
    ind_map = legacy["IND"]
    rank_map = legacy["RANK"]
    stories_map = legacy["STORIES"]
    extra_map = legacy["EXTRA_MILES"]
    fig_stories = legacy["FIG_STORIES"]
    anchors = legacy["ANCHOR"]
    approx_names = {"秦皇岛", "沧州", "北海", "钦州"}

    def role_of(name):
        if name in MUNICIPALITIES:
            return "municipality"
        if name in CAPITALS:
            return "capital"
        if name in PLAN_CITIES:
            return "plan_city"
        return "other"

    out_cities = []
    total_figures = 0
    total_milestones = 0
    for idx, c in enumerate(cities):
        (name, province, lat, lon, pop_wan, area, gdp, growth, sectors, language, trend, age,
         moat, risk, people, milestones) = c[:16]
        region_zh, region_en = REGION_BY_PROVINCE[province]
        group = lang_group(language)
        role = role_of(name)
        role_zh, role_en = ROLE_LABEL[role]
        rank = rank_map.get(name) or [[], []]

        def rank_items(items):
            return [
                {"name": it[0], "metric": it[1], "company": it[2]}
                for it in (items or [])
            ]

        ind = ind_map.get(name) or ["", "", "", "", "", ""]
        figures = []
        for f in people or []:
            fname, years, summary = f[0], f[1], f[2]
            story = fig_stories.get(f"{name}|{fname}") or summary
            figures.append({"name": fname, "years": years, "summary": summary, "story": story})

        city_stories = stories_map.get(name) or {}
        merged_miles = []
        for m in milestones or []:
            merged_miles.append({
                "year": str(m[0]),
                "event": m[1],
                "story": city_stories.get(m[0], ""),
                "important": False,
            })
        for m in extra_map.get(name) or []:
            merged_miles.append({
                "year": str(m[0]),
                "event": m[1],
                "story": m[2] if len(m) > 2 else "",
                "important": bool(m[3]) if len(m) > 3 else False,
            })
        def year_key(m):
            digits = "".join(ch for ch in str(m["year"])[:4] if ch.isdigit())
            return int(digits) if digits else 0
        merged_miles.sort(key=year_key)

        total_figures += len(figures)
        total_milestones += len(merged_miles)
        out_cities.append({
            "idx": idx,
            "name": name,
            "name_en": CITY_EN[name],
            "province": province,
            "province_en": PROVINCE_EN[province],
            "region": region_zh,
            "region_en": region_en,
            "lat": lat,
            "lon": lon,
            "population_wan": pop_wan,
            "area_km2": area,
            "gdp_yi": gdp,
            "gdp_growth_pct": growth,
            "approx": name in approx_names,
            "sectors": sectors,
            "gdp_per_capita_wan": round(gdp / pop_wan, 1),
            "density_per_km2": round(pop_wan * 10000 / area),
            "language": language,
            "language_en": LANG_GROUP_EN[group],
            "language_group": group,
            "language_group_en": LANG_GROUP_EN[group],
            "trend": trend,
            "trend_en": TREND_EN[trend],
            "age_structure": age,
            "age_structure_en": AGE_EN[age],
            "role": {"key": role, "zh": role_zh, "en": role_en},
            "anchor_note": anchors.get(name),
            "moat": moat,
            "risk": risk,
            "fastest": rank_items(rank[0]),
            "slowest": rank_items(rank[1]),
            "context": {"name": ind[0], "metric": ind[1], "company": ind[2]},
            "context_slow": {"name": ind[3], "metric": ind[4], "company": ind[5]},
            "figures": figures,
            "milestones": merged_miles,
        })

    tw = taiwan_properties()
    out_cities.append({
        "idx": tw["idx"],
        "name": tw["name"],
        "name_en": tw["name_en"],
        "province": tw["province"],
        "province_en": tw["province_en"],
        "region": tw["region"],
        "region_en": tw["region_en"],
        "lat": tw["lat"],
        "lon": tw["lon"],
        "population_wan": tw["population_wan"],
        "area_km2": tw["area_km2"],
        "gdp_yi": tw["gdp_yi"],
        "gdp_growth_pct": tw["gdp_growth_pct"],
        "approx": True,
        "aggregate": True,
        "aggregate_note": TAIWAN_AGGREGATE_NOTE,
        "aggregate_note_en": TAIWAN_AGGREGATE_NOTE_EN,
        "sectors": [tw["primary_pct"], tw["secondary_pct"], tw["tertiary_pct"]],
        "gdp_per_capita_wan": tw["gdp_per_capita_wan"],
        "density_per_km2": tw["density_per_km2"],
        "language": tw["language"],
        "language_en": tw["language_en"],
        "language_group": tw["language_group"],
        "language_group_en": tw["language_group_en"],
        "trend": tw["trend"],
        "trend_en": tw["trend_en"],
        "age_structure": tw["age_structure"],
        "age_structure_en": tw["age_structure_en"],
        "role": {"key": "other", "zh": "地区汇总", "en": "Regional aggregate"},
        "anchor_note": TAIWAN_AGGREGATE_NOTE,
        "moat": "台湾是区域级汇总展示单元：半导体、电子零组件与精密制造构成核心产业集群，产业结构以服务业和高技术制造业为主。此处不展开城市级护城河研判，仅作地图覆盖与统计对照。",
        "risk": "人口已进入缓慢减少与深度老龄化阶段，产业高度集中于少数电子与半导体环节，外部需求与地缘变化会放大波动。以上为图集口径的概括性提示，不构成投资或政策判断。",
        "fastest": [],
        "slowest": [],
        "context": {"name": "", "metric": "", "company": ""},
        "context_slow": {"name": "", "metric": "", "company": ""},
        "figures": [],
        "milestones": [],
    })

    regions = []
    for prov in ["辽宁", "河北", "天津", "山东", "江苏", "上海", "浙江", "福建", "广东", "广西", "海南"]:
        r = REGION_BY_PROVINCE[prov]
        if not any(x["zh"] == r[0] for x in regions):
            regions.append({"zh": r[0], "en": r[1], "provinces": []})
    for reg in regions:
        provs = [prov for prov in PROVINCE_EN if REGION_BY_PROVINCE[prov][1] == reg["en"]]
        reg["provinces"] = [{"zh": pv, "en": PROVINCE_EN[pv]} for pv in provs]
    regions.append({"zh": "台湾", "en": "Taiwan", "provinces": [{"zh": "台湾", "en": "Taiwan"}]})

    payload = {
        "generated": "2026-12-19",
        "counts": {
            "cities": len(out_cities),
            "figures": total_figures,
            "milestones": total_milestones,
            "provinces": len(PROVINCE_EN) + 1,
            "regions": len(regions),
        },
        "regions": regions,
        "cities": out_cities,
    }
    target = REPO_ROOT / "coastal-cities" / "atlas" / "data" / "dossiers.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    dossier_features = [
        {
            "type": "Feature",
            "id": city["name_en"],
            "geometry": {"type": "Point", "coordinates": [city["lon"], city["lat"]]},
            "properties": city,
        }
        for city in out_cities
    ]
    pea.write_geojson(OUT_DIR / "coastal-cities-dossiers.geojson", dossier_features)
    print(f"[dossiers] {len(out_cities)} cities, {total_figures} figures, {total_milestones} milestones -> {target} ({target.stat().st_size // 1024} KB)")


def registry_definitions():
    coastal_source = {
        "title": "中国沿海城市专题公开资料汇编（coastal-cities 既有数据集）",
        "publisher": "Storytelling Map / coastal-cities",
        "url": "https://github.com/liuh886/storytelling-map/tree/main/coastal-cities",
        "accessedAt": "2026-12-19",
    }
    coastal_license = {
        "name": "Project public dataset (existing coastal-cities page)",
        "url": "https://github.com/liuh886/storytelling-map/tree/main/coastal-cities",
        "attribution": "中国沿海城市专题 · Storytelling Map",
        "redistributable": True,
        "notes": "沿用仓库既有沿海城市专题公开页面汇编的 2025 年统计公报/年鉴数据；趋势与年龄结构为研判分级，非普查数值。",
    }
    ne_source = {
        "title": "Natural Earth 1:50m Admin 1 states/provinces (China clip)",
        "publisher": "Natural Earth",
        "url": NE_ADM1_URL,
        "accessedAt": "2026-12-19",
    }
    etopo_source = {
        "title": "NOAA ETOPO1 0.05° relief subset — China coast (75–155°E, 5–50°N)",
        "publisher": "NOAA National Centers for Environmental Information",
        "url": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180",
        "accessedAt": "2026-12-19",
    }
    city_fields = {
        "name": {"type": "string"}, "name_en": {"type": "string"},
        "province": {"type": "string"}, "province_en": {"type": "string"},
        "region": {"type": "string"}, "region_en": {"type": "string"},
        "lat": {"type": "number"}, "lon": {"type": "number"},
        "population_wan": {"type": "number", "unit": "10k people"},
        "area_km2": {"type": "number", "unit": "km²"},
        "gdp_yi": {"type": "number", "unit": "100 million CNY"},
        "gdp_growth_pct": {"type": "number", "unit": "%"},
        "primary_pct": {"type": "number", "unit": "%"},
        "secondary_pct": {"type": "number", "unit": "%"},
        "tertiary_pct": {"type": "number", "unit": "%"},
        "gdp_per_capita_wan": {"type": "number", "unit": "10k CNY/person"},
        "density_per_km2": {"type": "number", "unit": "people/km²"},
        "language": {"type": "string"}, "language_group": {"type": "string"}, "language_group_en": {"type": "string"},
        "trend": {"type": "string"}, "trend_en": {"type": "string"},
        "age_structure": {"type": "string"}, "age_structure_en": {"type": "string"},
        "city_role": {"type": "string"}, "city_role_zh": {"type": "string"}, "city_role_en": {"type": "string"},
        "is_hub": {"type": "boolean"},
    }
    label_fields = {
        "id": {"type": "string"}, "text": {"type": "string"}, "text_en": {"type": "string"},
        "sub": {"type": "string"}, "sub_en": {"type": "string"}, "tone": {"type": "string"},
        "size": {"type": "string"}, "leader": {"type": "boolean"},
        "label_lon": {"type": "number"}, "label_lat": {"type": "number"},
    }
    return [
        geojson_entry(
            "coastal-china-cities",
            "China coastal cities — polygons with 2025 statistics",
            "54 coastal prefecture-level city polygons (existing coastal-cities boundaries) joined to population, GDP, industry, dialect group, population trend, age structure, coastal region and hub role, with `_en` fields for bilingual switching.",
            "coastal-cities-china.geojson",
            ["Polygon", "MultiPolygon"], city_fields, coastal_source, coastal_license,
            ["coastal-china", "cities", "polygons", "showcase"],
            ["Trend and age structure are graded judgements from the legacy topic dataset, not census values; city boundaries are simplified illustrative cartography."],
        ),
        geojson_entry(
            "coastal-china-points",
            "China coastal cities — point anchors with statistics",
            "54 city centre points carrying the same enriched statistics; used for population bubbles, hub symbols and callout anchors.",
            "coastal-cities-points.geojson",
            ["Point"], city_fields, coastal_source, coastal_license,
            ["coastal-china", "cities", "points", "showcase"],
        ),
        geojson_entry(
            "coastal-china-flows",
            "China coastal cities — illustrative migration corridors (curved arcs)",
            "18 curved flow lines from the legacy FLOWS table (origin lon/lat → coastal destination city, weight 1–3) densified as quadratic Bezier LineStrings.",
            "coastal-china-flows.geojson",
            ["LineString"],
            {"id": {"type": "string"}, "weight": {"type": "number"}, "strength": {"type": "string"}, "strength_zh": {"type": "string"}, "strength_en": {"type": "string"}, "target": {"type": "string"}, "target_en": {"type": "string"}},
            coastal_source, coastal_license,
            ["coastal-china", "flows", "lines", "showcase"],
            ["Illustrative migration-inflow corridors from the legacy topic page, not OD survey data."],
        ),
        geojson_entry(
            "coastal-china-base-labels",
            "China coastal cities — region and sea labels",
            "Plain-text labels for the six coastal regions and adjacent seas, authored in pixel space for the fixed atlas view and stored as lon/lat.",
            "coastal-china-base-labels.geojson", ["Point"], label_fields,
            coastal_source, coastal_license, ["coastal-china", "labels", "base"],
        ),
        geojson_entry(
            "coastal-china-economy-labels",
            "China coastal cities — economy callouts",
            "Leader callouts for nine leading coastal cities with GDP and growth text in Chinese and English.",
            "coastal-china-economy-labels.geojson", ["Point"], label_fields,
            coastal_source, coastal_license, ["coastal-china", "labels", "economy"],
        ),
        geojson_entry(
            "coastal-china-people-labels",
            "China coastal cities — population callouts",
            "Leader callouts for inflow, ageing and shrinking coastal cities with population, trend and age structure.",
            "coastal-china-people-labels.geojson", ["Point"], label_fields,
            coastal_source, coastal_license, ["coastal-china", "labels", "people"],
        ),
        geojson_entry(
            "coastal-china-culture-labels",
            "China coastal cities — dialect callouts",
            "Leader callouts anchoring the twelve Chinese dialect groups along the coast.",
            "coastal-china-culture-labels.geojson", ["Point"], label_fields,
            coastal_source, coastal_license, ["coastal-china", "labels", "culture"],
        ),
        geojson_entry(
            "china-coast-graticule-2deg",
            "China coast 2° graticule lines",
            "2° meridian/parallel grid for the coastal atlas extent; reusable cartographic line layer.",
            "china-coast-graticule-2deg.geojson", ["LineString"],
            {"axis": {"type": "string"}, "value": {"type": "number"}},
            {
                "title": "Map Atlas generated graticule",
                "publisher": "Storytelling Map / Map Atlas",
                "url": "https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_coastal_china.py",
                "accessedAt": "2026-12-19",
            },
            pea.CURATED_LICENSE, ["graticule", "china", "coastal", "reusable"],
        ),
        raster_entry(
            "china-coast-bathymetry",
            "China coast bathymetry raster (ETOPO1 0.05°, Web Mercator rows, sqrt-depth ramp)",
            "Offline ocean-depth raster for the China coastal seas rendered from a 0.05° ETOPO1 subset and pre-warped to Web Mercator row spacing so shelves align with vector coastlines; ocean only (land transparent), with hillshade and sqrt-depth ramp.",
            "bathymetry-china-coast.webp", list(BATHY_BOUNDS), [-7000, 0], "m",
            etopo_source, pea.ETOPO_LICENSE, ["raster", "bathymetry", "china", "coastal", "showcase", "web-mercator"],
            ["0.05° (~5.5 km) overview grid pre-warped to Web Mercator rows; display ramp illustrative, not for navigation or engineering siting."],
        ),
        geojson_entry(
            "coastal-china-dossiers",
            "China coastal cities — interactive dossier cards (54 cities + Taiwan aggregate)",
            "Point records carrying the full city dossier used by the interactive map city card: statistics, sectors, fastest/slowest industries, moat, risk, notable figures and milestones; includes a region-level Taiwan aggregate with an explicit caveat.",
            "coastal-cities-dossiers.geojson",
            ["Point"],
            {"name": {"type": "string"}, "name_en": {"type": "string"}, "province": {"type": "string"}, "region": {"type": "string"},
             "population_wan": {"type": "number"}, "gdp_yi": {"type": "number"}, "gdp_growth_pct": {"type": "number"},
             "moat": {"type": "string"}, "risk": {"type": "string"}},
            coastal_source, coastal_license, ["coastal-china", "cities", "dossiers", "cards", "showcase"],
            ["Narrative text is the original Chinese research compilation; Taiwan is an approximate region-level aggregate for atlas coverage, not a prefecture-level city or official statistical release."],
        ),
        geojson_entry(
            "china-provinces-50m",
            "Natural Earth 1:50m China provinces — coastal clip",
            "Provincial-level boundaries of China clipped to the atlas extent (103–130°E, 14–44°N), simplified for offline basemaps; includes Taiwan island from Natural Earth Admin 0.",
            "china-provinces-50m.geojson", ["Polygon", "MultiPolygon"],
            {"name": {"type": "string"}, "name_zh": {"type": "string"}, "name_en": {"type": "string"}, "iso_3166_2": {"type": "string"}},
            ne_source, pea.NE_LICENSE, ["basemap", "china", "provinces", "natural-earth"],
            ["Generalised 1:50m geometry; simplified tolerance 0.015°."],
        ),
    ]


def stage_registry():
    import hashlib

    registry_path = DATA_ROOT / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    defs = registry_definitions()
    by_id = {entry["id"]: i for i, entry in enumerate(registry["datasets"])}
    for entry in defs:
        file_path = REPO_ROOT / entry["path"]
        if not file_path.exists():
            raise FileNotFoundError(f"dataset file missing, run preparation first: {entry['path']}")
        data = file_path.read_bytes()
        entry["sizeBytes"] = len(data)
        entry["checksum"] = {"algorithm": "sha256", "value": hashlib.sha256(data).hexdigest()}
        if entry["id"] in by_id:
            registry["datasets"][by_id[entry["id"]]] = entry
        else:
            by_id[entry["id"]] = len(registry["datasets"])
            registry["datasets"].append(entry)
    registry_path.write_text(json.dumps(registry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[registry] updated {len(defs)} coastal-china datasets in {registry_path}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("stages", nargs="+", help="any of: vectors, base, bathymetry, dossiers, registry, all")
    args = ap.parse_args()
    stages = set(args.stages)
    if "all" in stages:
        stages = {"vectors", "base", "bathymetry", "dossiers", "registry"}
    if "vectors" in stages:
        stage_vectors()
    if "base" in stages:
        stage_base()
    if "bathymetry" in stages:
        stage_bathymetry()
    if "dossiers" in stages:
        stage_dossiers()
    if "registry" in stages:
        stage_registry()


if __name__ == "__main__":
    main()
