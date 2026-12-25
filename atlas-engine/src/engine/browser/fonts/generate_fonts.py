#!/usr/bin/env python3
"""Generate an offline subsetted Noto Serif SC WOFF2 webfont for Map Atlas.

Harvests all unique characters used across specs, engine source, layer/style
registries, coastal-china datasets, and showcase HTML pages, plus printable
ASCII and common CJK/scientific/currency punctuation. Compares variable
`wght=400:700` against static `wght=700` and writes the variable subset when
it fits within 600 KB (614,400 bytes), otherwise writes the static 700 subset.

Usage:
    python atlas-engine/src/engine/browser/fonts/generate_fonts.py
"""
from __future__ import annotations

import argparse
import os
import tempfile
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[4]
DEFAULT_SOURCE = Path(r"C:\Windows\Fonts\NotoSerifSC-VF.ttf")
DEFAULT_OUTPUT = HERE / "noto-serif-sc-sub.woff2"
VARIABLE_SIZE_LIMIT_BYTES = 600 * 1024  # 600 KiB = 614,400 bytes

SCAN_DIRS = (
    "atlas-engine/specs",
    "atlas-engine/src",
    "atlas-layers",
    "atlas-styles",
    "atlas-data/datasets/coastal-china",
)
SCAN_FILES = (
    "coastal-cities/atlas/index.html",
    "map-atlas/index.html",
    "index.html",
)
TEXT_EXTS = {
    ".json",
    ".geojson",
    ".js",
    ".mjs",
    ".css",
    ".html",
    ".md",
    ".txt",
    ".svg",
    ".csv",
    ".py",
}
EXTRA_SYMBOLS = (
    "·—–•…、。，．：；！？（）【】「」『』《》〈〉"
    "°′″±×÷≈≥≤→←↑↓％‰℃㎡²³₀₁₂₃₄₅₆₇₈₉¥$€£"
)


def harvest_chars(repo_root: Path) -> tuple[set[int], int]:
    chars: set[str] = {chr(cp) for cp in range(0x20, 0x7F)}
    chars.update(EXTRA_SYMBOLS)
    files_scanned = 0
    fonts_dir = HERE.resolve()

    def scan_file(path: Path) -> None:
        nonlocal files_scanned
        if not path.is_file():
            return
        if path.resolve().is_relative_to(fonts_dir):
            return
        text = path.read_text(encoding="utf-8", errors="ignore")
        chars.update(text)
        files_scanned += 1

    for rel_dir in SCAN_DIRS:
        root_dir = repo_root / rel_dir
        if not root_dir.exists():
            continue
        for path in sorted(root_dir.rglob("*")):
            if path.is_file() and path.suffix.lower() in TEXT_EXTS:
                scan_file(path)

    for rel_file in SCAN_FILES:
        scan_file(repo_root / rel_file)

    # Drop control characters (keep space 0x20 and above).
    codepoints = {ord(ch) for ch in chars if ord(ch) >= 0x20}
    return codepoints, files_scanned


def subset_base_ttf(
    source_path: Path,
    codepoints: set[int],
    output_path: Path,
) -> None:
    font = TTFont(source_path)
    options = subset.Options()
    options.flavor = None
    options.layout_features = ["*"]
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 8, 11, 13, 14]
    options.name_legacy = False
    options.name_languages = [0x0409]
    options.notdef_outline = True
    options.hinting = False
    options.drop_tables += ["DSIG"]

    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=sorted(codepoints))
    subsetter.subset(font)
    font.save(output_path)


def instance_to_woff2(
    subset_ttf: Path,
    *,
    axis_limits: dict[str, tuple[float, float] | float],
    output_path: Path,
) -> int:
    font = TTFont(subset_ttf)
    instancer.instantiateVariableFont(font, axis_limits, inplace=True)
    font.flavor = "woff2"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    font.save(output_path)
    return output_path.stat().st_size


def verify_license(source_path: Path) -> dict[str, str]:
    font = TTFont(source_path)
    info: dict[str, str] = {}
    for rec in font["name"].names:
        if rec.platformID == 3 and rec.langID == 1033:
            if rec.nameID in (1, 4, 5, 8, 11, 13, 14):
                info[str(rec.nameID)] = rec.toUnicode()
    if "fvar" in font:
        info["axes"] = ", ".join(
            f"{a.axisTag}={a.minValue:g}..{a.maxValue:g} (default {a.defaultValue:g})"
            for a in font["fvar"].axes
        )
    cmap = font.getBestCmap() or {}
    info["source_glyphs"] = str(len(cmap))
    return info


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        default=Path(os.environ.get("ATLAS_SOURCE_FONT", str(DEFAULT_SOURCE))),
        help="Path to NotoSerifSC-VF.ttf",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Destination WOFF2 path",
    )
    args = parser.parse_args()

    if not args.source.is_file():
        raise SystemExit(f"Source font not found: {args.source}")

    license_info = verify_license(args.source)
    print(f"[source] {args.source} ({args.source.stat().st_size / 1024 / 1024:.2f} MB)")
    print(f"[family] {license_info.get('4')} | {license_info.get('5')}")
    print(f"[axes]   {license_info.get('axes', 'static')}")
    print(f"[license] {license_info.get('13', 'unknown')}")
    print(f"[ofl-url] {license_info.get('14', 'unknown')}")

    codepoints, files_scanned = harvest_chars(REPO_ROOT)
    source_cmap = TTFont(args.source).getBestCmap() or {}
    covered = sum(1 for cp in codepoints if cp in source_cmap)
    print(
        f"[corpus] scanned {files_scanned} text files | "
        f"{len(codepoints)} unique chars harvested | {covered} present in source cmap"
    )

    with tempfile.TemporaryDirectory(prefix="atlas-font-") as tmp:
        tmp_dir = Path(tmp)
        subset_ttf = tmp_dir / "subset-vf.ttf"
        var_path = tmp_dir / "var-400-700.woff2"
        static_path = tmp_dir / "static-700.woff2"

        subset_base_ttf(args.source, codepoints, subset_ttf)
        var_bytes = instance_to_woff2(
            subset_ttf,
            axis_limits={"wght": (400, 700)},
            output_path=var_path,
        )
        static_bytes = instance_to_woff2(
            subset_ttf,
            axis_limits={"wght": 700},
            output_path=static_path,
        )

        print(f"[size]   variable wght=400:700 -> {var_bytes} bytes ({var_bytes / 1024:.2f} KiB / {var_bytes / 1000:.2f} KB)")
        print(f"[size]   static   wght=700     -> {static_bytes} bytes ({static_bytes / 1024:.2f} KiB / {static_bytes / 1000:.2f} KB)")

        if var_bytes <= VARIABLE_SIZE_LIMIT_BYTES:
            chosen_path, chosen_label, chosen_bytes = var_path, "variable wght=400:700", var_bytes
        else:
            chosen_path, chosen_label, chosen_bytes = static_path, "static wght=700", static_bytes

        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(chosen_path.read_bytes())

    out_font = TTFont(args.output)
    out_cmap = out_font.getBestCmap() or {}
    has_fvar = "fvar" in out_font
    print(
        f"[emit]   {args.output} | mode={chosen_label} | "
        f"{chosen_bytes} bytes ({chosen_bytes / 1024:.2f} KiB) | "
        f"cmap={len(out_cmap)} codepoints | glyphs={len(out_font.getGlyphOrder())} | "
        f"variable={has_fvar}"
    )


if __name__ == "__main__":
    main()
