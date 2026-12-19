"""Stage built Map Atlas plates into coastal-cities/atlas static showcase.

Run after building/exporting the three coastal-china specs into atlas-output/:
    python atlas-data/scripts/stage_coastal_atlas.py
"""
from pathlib import Path
import re
import shutil
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "coastal-cities" / "atlas"
OUT = ROOT / "atlas-output"
PLATES = ["coastal-china-overview", "coastal-china-people", "coastal-china-culture"]

# Clean generated subdirs only; keep the editorial index.html.
for name in ("assets", "plates", "exports", "thumbs"):
    target = BASE / name
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True, exist_ok=True)

assets_copied = False
for plate in PLATES:
    src_web = OUT / plate / "web"
    if not src_web.exists():
        raise SystemExit(f"missing build: {src_web}")
    dst = BASE / "plates" / plate
    (dst / "data").mkdir(parents=True, exist_ok=True)

    html = (src_web / "index.html").read_text(encoding="utf-8")
    html = html.replace("./assets/", "../../assets/")
    (dst / "index.html").write_text(html, encoding="utf-8", newline="\n")

    if not assets_copied:
        for asset in (src_web / "assets").iterdir():
            if asset.is_file():
                shutil.copy2(asset, BASE / "assets" / asset.name)
        assets_copied = True
    for data_file in (src_web / "data").iterdir():
        if data_file.is_file():
            shutil.copy2(data_file, dst / "data" / data_file.name)

    png = OUT / plate / "exports" / f"{plate}.png"
    if not png.exists():
        raise SystemExit(f"missing export: {png}")
    shutil.copy2(png, BASE / "exports" / png.name)
    with Image.open(png) as im:
        im = im.convert("RGB")
        im.thumbnail((1200, 675), Image.LANCZOS)
        im.save(BASE / "thumbs" / f"{plate}.jpg", "JPEG", quality=86, optimize=True, progressive=True)

    print(f"[plate] {plate}: map.json {(dst / 'data' / 'map.json').stat().st_size // 1024} KB")

total = sum(f.stat().st_size for f in BASE.rglob("*") if f.is_file())
print(f"[done] staged into {BASE} · total {total / 1024 / 1024:.2f} MB")
