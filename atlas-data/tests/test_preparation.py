import hashlib
import io
import json
import math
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
from lib.streamlines import _step_delta, _trace, build_streamlines, classify_speed
import prepare_global_oil_gas
import prepare_rivers
import refresh_ocean_weather
from scipy.io import netcdf_file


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

    def test_color_ramp_oklab_and_rgb(self):
        stops = [(0.0, "#104080"), (1.0, "#e0b040")]
        vals = np.array([0.0, 0.5, 1.0])
        rgb = projections.color_ramp(vals, stops, space="rgb")
        self.assertTrue(np.allclose(rgb[0], [16, 64, 128]))
        self.assertTrue(np.allclose(rgb[2], [224, 176, 64]))
        self.assertTrue(np.allclose(rgb[1], [120, 120, 96]))
        ok = projections.color_ramp(vals, stops, space="oklab")
        self.assertTrue(np.allclose(ok[0], [16, 64, 128], atol=0.6))
        self.assertTrue(np.allclose(ok[2], [224, 176, 64], atol=0.6))
        self.assertTrue(np.all((ok >= 0.0) & (ok <= 255.0)))
        self.assertGreater(np.linalg.norm(ok[1] - rgb[1]), 1.0)
        with self.assertRaises(ValueError):
            projections.color_ramp(vals, stops, space="hsv")

    def test_feather_edge_alpha(self):
        alpha = np.full((20, 30), 255.0)
        feathered = projections.feather_edge_alpha(alpha, margin_px=5)
        self.assertLess(feathered[0, 15], 20.0)
        self.assertLess(feathered[10, 0], 20.0)
        self.assertLess(feathered[19, 15], 20.0)
        self.assertLess(feathered[10, 29], 20.0)
        self.assertEqual(feathered[10, 15], 255.0)
        only_left = projections.feather_edge_alpha(
            np.ones((10, 12)), margin_px=4, edges=("left",)
        )
        self.assertLess(only_left[5, 0], 0.2)
        self.assertEqual(only_left[5, 11], 1.0)

    def test_resample_antialiasing_and_render_bathymetry(self):
        lat = np.linspace(50.0, 70.0, 41)
        lon = np.linspace(0.0, 20.0, 41)
        yy, xx = np.meshgrid(np.arange(len(lat)), np.arange(len(lon)), indexing="ij")
        checker = ((yy + xx) % 2).astype(np.float32) * 100.0
        bounds = projections.grid_edge_bounds(lat, lon)
        aliased, _ = projections.resample_to_projection(
            checker, lat, lon, bounds, width=12, projection="mercator", antialias=False
        )
        smooth, _ = projections.resample_to_projection(
            checker, lat, lon, bounds, width=12, projection="mercator", antialias=True
        )
        self.assertLess(float(np.std(smooth)), float(np.std(aliased)))
        # Verify latitude-corrected hillshade renders cleanly at high latitude.
        out = self.root / "bathy.webp"
        alt = -500.0 - 20.0 * xx - 10.0 * yy
        projections.render_bathymetry(
            lat, lon, alt, out, width=32, projection="equirectangular", feather_px=4
        )
        with Image.open(out) as img:
            rgba = np.asarray(img.convert("RGBA"))
        self.assertEqual(rgba.shape[1], 32)
        self.assertLess(int(rgba[0, 16, 3]), 50)

    def test_streamline_rk2_polar_heading_and_loop_guard(self):
        # At 80°N, cos(lat) ~ 0.174 -> clamped to 0.22; large NE vector triggers
        # dlon cap and must scale both dlon and dlat proportionally.
        dlat, dlon = _step_delta(1.0, 0.2, math.hypot(1.0, 0.2), 80.0, 1.0)
        self.assertAlmostEqual(abs(dlon), 3.0, places=9)
        expected_ratio = (0.2 / 1.0) * 0.22
        self.assertAlmostEqual(dlat / dlon, expected_ratio, places=9)
        # Solid-body vortex sample should curve and stop via self-loop guard.
        def vortex(qlat, qlon):
            dy = qlat
            dx = qlon
            r = math.hypot(dx, dy)
            if r < 0.2 or r > 20.0:
                return None
            return -dy, dx, r

        coords = _trace(
            vortex, 0.0, 5.0, 1,
            step_deg=1.5, max_steps=100, min_speed=0.1, coverage_cell=2.0,
        )
        self.assertGreater(len(coords), 6)
        self.assertLess(len(coords), 100)

    def test_refresh_ocean_weather_cf_unpack_and_atomic_retry(self):
        nc_path = self.root / "synth.nc"
        with netcdf_file(str(nc_path), "w") as nc:
            nc.createDimension("time", 1)
            nc.createDimension("latitude", 2)
            nc.createDimension("longitude", 2)
            tv = nc.createVariable("time", "d", ("time",))
            tv[:] = [1700000000.0]
            lv = nc.createVariable("latitude", "d", ("latitude",))
            lv[:] = [-5.0, 5.0]
            xv = nc.createVariable("longitude", "d", ("longitude",))
            xv[:] = [10.0, 20.0]
            uv = nc.createVariable("wind_u", "h", ("time", "latitude", "longitude"))
            uv._FillValue = np.int16(-32767)
            uv.missing_value = np.int16(-30000)
            uv.scale_factor = 0.01
            uv.add_offset = 1.0
            uv[:] = np.array([[[100, -32767], [-30000, 250]]], dtype=np.int16)
            vv = nc.createVariable("wind_v", "d", ("time", "latitude", "longitude"))
            vv[:] = np.zeros((1, 2, 2))
        _, _, _, u, _ = refresh_ocean_weather.load_wind(nc_path)
        self.assertAlmostEqual(float(u[0, 0]), 2.0, places=6)
        self.assertTrue(np.isnan(u[0, 1]))
        self.assertTrue(np.isnan(u[1, 0]))
        self.assertAlmostEqual(float(u[1, 1]), 3.5, places=6)

        target = self.root / "downloaded.nc"
        calls = {"n": 0}

        class Resp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def flaky(*args, **kwargs):
            calls["n"] += 1
            if calls["n"] == 1:
                raise OSError("transient")
            return Resp(b"CDF\x01payload")

        with (
            patch("urllib.request.urlopen", side_effect=flaky),
            patch("time.sleep") as sleeper,
        ):
            refresh_ocean_weather.fetch_netcdf(
                "https://example.invalid/x.nc", "a=1", target, attempts=3, base_delay=1.5
            )
        self.assertEqual(calls["n"], 2)
        sleeper.assert_called_once_with(1.5)
        self.assertEqual(target.read_bytes(), b"CDF\x01payload")
        self.assertEqual(list(self.root.glob("*.part")), [])

    def test_prepare_rivers_and_oil_gas_hygiene(self):
        from shapely.geometry import LineString
        from unittest.mock import MagicMock

        mock_geom = MagicMock()
        mock_geom.is_empty = False
        mock_geom.geom_type = "LineString"
        simplified = LineString([(0, 0), (1, 1)])
        mock_geom.simplify.return_value = simplified
        out = prepare_rivers.simplify_geometry(mock_geom, tolerance=0.01)
        mock_geom.simplify.assert_called_once_with(0.01, preserve_topology=True)
        self.assertEqual(out["type"], "LineString")
        self.assertGreaterEqual(prepare_global_oil_gas.TZ_SHALLOW_BOUNDS[0], -180.0)
        self.assertLessEqual(prepare_global_oil_gas.TZ_SHALLOW_BOUNDS[2], 180.0)
        self.assertIn("94", prepare_global_oil_gas.__doc__)
