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

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "atlas-data/scripts"))

from lib import projections, sources
from lib.registry import entry_builders, update_registry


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
