#!/usr/bin/env python3
"""Stage the built global oil & gas map into `global-oil-gas/` for GitHub Pages.

Run after `atlas build` / `atlas export`:
    python atlas-data/scripts/stage_global_oil_gas.py
"""
from pathlib import Path
import shutil

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC_WEB = ROOT / "atlas-output" / "global-oil-gas" / "web"
SRC_PNG = ROOT / "atlas-output" / "global-oil-gas" / "exports" / "global-oil-gas.png"
DEST = ROOT / "global-oil-gas"

if not SRC_WEB.exists() or not SRC_PNG.exists():
    raise SystemExit("missing build; run atlas build/export for global-oil-gas first")

if DEST.exists():
    shutil.rmtree(DEST)
(DEST / "exports").mkdir(parents=True)
(DEST / "thumbs").mkdir(parents=True)

shutil.copy2(SRC_WEB / "index.html", DEST / "index.html")
shutil.copytree(SRC_WEB / "assets", DEST / "assets")
shutil.copytree(SRC_WEB / "data", DEST / "data")
shutil.copy2(SRC_PNG, DEST / "exports" / "global-oil-gas.png")
with Image.open(SRC_PNG) as im:
    im = im.convert("RGB")
    im.thumbnail((1200, 675), Image.LANCZOS)
    im.save(DEST / "thumbs" / "global-oil-gas.jpg", "JPEG", quality=86, optimize=True, progressive=True)

asset_files = [f for f in (DEST / "assets").iterdir() if f.is_file()]
asset_kb = sum(f.stat().st_size for f in asset_files) / 1024
total = sum(f.stat().st_size for f in DEST.rglob("*") if f.is_file())
print(f"[staged] {DEST} · {len(asset_files)} assets ({asset_kb:.1f} KB) · total {total / 1024 / 1024:.2f} MB")
