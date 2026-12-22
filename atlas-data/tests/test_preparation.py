import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "atlas-data/scripts"))

from lib import projections, sources
from lib.registry import entry_builders, update_registry
from lib.streamlines import build_streamlines, classify_speed


class PreparationTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def test_locked_download(self):
        url = "https://example.invalid/sample"
        target = self.root / "sample"
        lock = {
            "sample": {
                "url": url,
                "sizeBytes": 3,
                "sha256": hashlib.sha256(b"abc").hexdigest(),
            }
        }
        with (
            patch.object(sources, "CACHE", self.root),
            patch.object(sources, "LOCK", lock),
            patch.dict(os.environ, ATLAS_OFFLINE="0"),
            patch("urllib.request.urlopen") as get,
        ):
            get.return_value = io.BytesIO(b"bad")
            with self.assertRaises(ValueError):
                sources.download(url, target)
            self.assertEqual(list(self.root.iterdir()), [])
            get.return_value = io.BytesIO(b"abc")
            self.assertEqual(sources.download(url, target).read_bytes(), b"abc")
            with patch.dict(os.environ, ATLAS_OFFLINE="1"):
                self.assertEqual(sources.download(url, target), target)
                with self.assertRaises(ValueError):
                    sources.download(url + "?changed", target)
                target.write_bytes(b"bad")
                with self.assertRaises(ValueError):
                    sources.download(url, target)
                target.unlink()
                with self.assertRaises(FileNotFoundError):
                    sources.download(url, target)
            self.assertEqual(get.call_count, 2)

    def test_registry(self):
        build, raster = entry_builders("demo", "v1")
        entry = build("example", "test", "", "data.json", [], {}, {}, {}, [])
        image = raster("r", "test", "", "data.webp", [], [], "", {}, {}, [])
        self.assertEqual(
            tuple(image["projectionVariants"]), projections.PROJECTION_VARIANTS
        )
        registry = self.root / "atlas-data/registry.json"
        registry.parent.mkdir()
        registry.write_text('{"datasets":[{"id":"example"},{"id":"keep"}]}')
        data = self.root / entry["path"]
        data.parent.mkdir(parents=True)
        data.write_bytes(b"{}")
        update_registry(self.root, [entry])
        original = registry.read_bytes()
        result = json.loads(original)["datasets"]
        self.assertEqual([d["id"] for d in result], ["example", "keep"])
        self.assertEqual(
            result[0]["checksum"]["value"], hashlib.sha256(b"{}").hexdigest()
        )
        with self.assertRaises(FileNotFoundError):
            update_registry(self.root, [entry, image])
        self.assertEqual(original, registry.read_bytes())

    def test_projection_roundtrip(self):
        code = """
        import { PROJECTIONS } from './atlas-engine/src/engine/browser/projections.js';
        console.log(JSON.stringify(PROJECTIONS.filter(p => p.rasterVariant).map(({id,projection}) =>
          [id, [-85,-45,0,30,80].map(lat => {
            const xy = projection.forward([15,lat]);
            return [lat,xy[1],projection.inverse(xy)[1]];
          })])));
        """
        results = json.loads(
            subprocess.check_output(
                ["node", "--input-type=module", "-e", code], cwd=ROOT
            )
        )
        self.assertEqual(tuple(k for k, _ in results), projections.PROJECTION_VARIANTS)
        for key, values in results:
            for lat, y, inverse in values:
                self.assertAlmostEqual(projections.projection_y(lat, key), y, places=12)
                self.assertAlmostEqual(
                    projections.projection_lat(y, key), inverse, places=10
                )
                self.assertAlmostEqual(lat, inverse, places=10)
        with self.assertRaises(ValueError):
            projections.projection_y(30, "unknown")

    def test_registered_rasters_have_complete_projection_variants(self):
        registry = json.loads(
            (ROOT / "atlas-data/registry.json").read_text(encoding="utf-8")
        )
        rasters = [entry for entry in registry["datasets"] if entry["format"] == "raster"]
        self.assertTrue(rasters)
        for entry in rasters:
            variants = entry.get("projectionVariants", {})
            self.assertEqual(
                set(variants), set(projections.PROJECTION_VARIANTS), entry["id"]
            )
            for projection, relative in [
                ("mercator", entry["path"]),
                *variants.items(),
            ]:
                path = ROOT / relative
                self.assertTrue(path.exists(), path)
                with Image.open(path) as image:
                    width, height = image.size
                expected = projections.projection_pixel_centers(
                    entry["bounds"], width, projection
                )[2]
                self.assertEqual(
                    height, expected, (entry["id"], projection, width, height)
                )

    def test_night_lights_variants_are_north_up(self):
        registry = json.loads(
            (ROOT / "atlas-data/registry.json").read_text(encoding="utf-8")
        )
        entry = next(d for d in registry["datasets"] if d["id"] == "world-night-lights")
        for projection, relative in [
            ("mercator", entry["path"]),
            *entry.get("projectionVariants", {}).items(),
        ]:
            with Image.open(ROOT / relative) as image:
                alpha = np.asarray(image.convert("RGBA"), dtype=np.float64)[..., 3]
            half = alpha.shape[0] // 2
            north = alpha[:half].sum()
            south = alpha[half:].sum()
            self.assertGreater(
                north,
                south * 2.0,
                f"{projection} night lights alpha should be concentrated in the northern hemisphere",
            )

    def test_streamline_generator_follows_field_and_handles_missing_cells(self):
        lat = np.linspace(-20, 20, 9)
        lon = np.linspace(-160, -20, 15)
        u = np.ones((len(lat), len(lon)))
        v = np.zeros_like(u)
        options = dict(
            min_speed=0.1,
            speed_thresholds=[(0.5, "s1"), (1.5, "s2"), (999.0, "s3")],
            class_prefix="s",
            source_time="2026-12-23T00:00:00Z",
            id_prefix="w",
            step_deg=4.0,
            max_steps=4,
            max_lines=12,
            min_points=3,
            seed_lat_step=10.0,
            seed_lon_step=20.0,
            smooth_passes=0,
        )
        features, stats = build_streamlines(u, v, lat, lon, **options)
        self.assertGreater(len(features), 0)
        self.assertEqual(stats["lines"], len(features))
        for feature in features:
            self.assertEqual(feature["properties"]["speed_class"], "s2")
            self.assertEqual(feature["properties"]["source_time"], "2026-12-23T00:00:00Z")
            geometry = feature["geometry"]
            segments = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
            for segment in segments:
                self.assertGreaterEqual(segment[-1][0], segment[0][0])
        missing_u = np.full_like(u, np.nan)
        missing, _ = build_streamlines(
            missing_u, missing_u, lat, lon, **options
        )
        self.assertEqual(missing, [])
        self.assertEqual(classify_speed(0.4, [(0.5, "s1"), (1.5, "s2")]), "s1")
        self.assertEqual(classify_speed(2.0, [(0.5, "s1"), (1.5, "s2")]), "s2")

    def test_source_lock_covers_literal_download_targets(self):
        lock = sources.LOCK
        self.assertGreaterEqual(len(lock), 20)
        for key, record in lock.items():
            self.assertRegex(record["url"], r"^https://")
            self.assertGreater(record["sizeBytes"], 0)
            self.assertRegex(record["sha256"], r"^[0-9a-f]{64}$")
        locked_names = {key.split("/", 1)[1] for key in lock}
        text = "\n".join(
            path.read_text(encoding="utf-8")
            for path in sorted((ROOT / "atlas-data/scripts").glob("prepare_*.py"))
        )
        literals = set(re.findall(r'CACHE_DIR\s*/\s*"([^"]+)"', text))
        ignore = {"legacy-coastal-data.json", "ihfc"}
        missing = sorted(literals - ignore - locked_names)
        self.assertEqual(missing, [])
