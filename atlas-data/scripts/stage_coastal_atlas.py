"""Stage built Map Atlas plates into coastal-cities/atlas static showcase.

Run after building/exporting the three coastal-china specs into atlas-output/:
    python atlas-data/scripts/stage_coastal_atlas.py
"""
from pathlib import Path
import hashlib
import re
import shutil
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "coastal-cities" / "atlas"
OUT = ROOT / "atlas-output"
PLATES = ["coastal-china-overview", "coastal-china-people", "coastal-china-culture"]
HASHED_DATA_RE = re.compile(r"\.[a-f0-9]{16}(?:\.[a-z0-9-]+)?\.(?:webp|json)$")

# Clean generated subdirs only; keep the editorial index.html and data/dossiers.json.
for name in ("assets", "plates", "exports", "thumbs"):
    target = BASE / name
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True, exist_ok=True)
shared_dir = BASE / "data" / "shared"
if shared_dir.exists():
    shutil.rmtree(shared_dir)
shared_dir.mkdir(parents=True, exist_ok=True)

# Identify content-addressed data files shared identically across >= 2 plates.
seen_hashes: dict[str, str] = {}
seen_sources: dict[str, Path] = {}
seen_plates: dict[str, set[str]] = {}
for plate in PLATES:
    src_web = OUT / plate / "web"
    if not src_web.exists():
        raise SystemExit(f"missing build: {src_web}")
    for data_file in sorted((src_web / "data").iterdir()):
        if not data_file.is_file() or not HASHED_DATA_RE.search(data_file.name):
            continue
        digest = hashlib.sha256(data_file.read_bytes()).hexdigest()
        prev = seen_hashes.get(data_file.name)
        if prev is not None and prev != digest:
            raise SystemExit(f"conflicting content-addressed data file: {data_file.name}")
        seen_hashes[data_file.name] = digest
        seen_sources[data_file.name] = data_file
        seen_plates.setdefault(data_file.name, set()).add(plate)

shared_names = sorted(name for name, owners in seen_plates.items() if len(owners) >= 2)
saved_bytes = 0
for name in shared_names:
    src = seen_sources[name]
    shutil.copy2(src, shared_dir / name)
    saved_bytes += src.stat().st_size * (len(seen_plates[name]) - 1)

if shared_names:
    print(f"[shared] {len(shared_names)} files in data/shared/ · saved {saved_bytes / 1024:.1f} KB")

assets_copied = False
for plate in PLATES:
    src_web = OUT / plate / "web"
    dst = BASE / "plates" / plate
    (dst / "data").mkdir(parents=True, exist_ok=True)

    html = (src_web / "index.html").read_text(encoding="utf-8")
    html = html.replace("./assets/", "../../assets/")
    (dst / "index.html").write_text(html, encoding="utf-8", newline="\n")

    if not assets_copied:
        for asset in sorted((src_web / "assets").iterdir()):
            if asset.is_file():
                shutil.copy2(asset, BASE / "assets" / asset.name)
        assets_copied = True
    for data_file in sorted((src_web / "data").iterdir()):
        if not data_file.is_file():
            continue
        if data_file.name in shared_names:
            continue
        if data_file.name == "map.json":
            manifest = data_file.read_text(encoding="utf-8")
            for shared_name in shared_names:
                manifest = manifest.replace(
                    f'"./data/{shared_name}"',
                    f'"../../data/shared/{shared_name}"',
                )
            (dst / "data" / "map.json").write_text(manifest, encoding="utf-8", newline="\n")
        else:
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
