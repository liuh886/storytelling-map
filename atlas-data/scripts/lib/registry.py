import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

from .projections import projection_variant_paths


def entry_builders(folder, version):
    """Bind a dataset prefix and release to the standard registry builders."""

    def geojson_entry(
        did,
        title,
        description,
        path,
        geometry_types,
        fields,
        source,
        license_obj,
        tags,
        caveats=None,
    ):
        entry = {
            "id": did,
            "title": title,
            "description": description,
            "format": "geojson",
            "path": f"atlas-data/datasets/{folder}/{path}",
            "crs": "EPSG:4326",
            "geometryTypes": geometry_types,
            "fields": fields,
            "source": source,
            "license": license_obj,
            "version": version,
            "tags": tags,
        }
        if caveats:
            entry["caveats"] = caveats
        return entry

    def raster_entry(
        did,
        title,
        description,
        path,
        bounds,
        value_range,
        unit,
        source,
        license_obj,
        tags,
        caveats=None,
    ):
        entry = {
            "id": did,
            "title": title,
            "description": description,
            "format": "raster",
            "path": f"atlas-data/datasets/{folder}/{path}",
            "crs": "EPSG:4326",
            "geometryTypes": [],
            "bounds": bounds,
            "valueRange": value_range,
            "unit": unit,
            "source": source,
            "license": license_obj,
            "version": version,
            "tags": tags,
        }
        if caveats:
            entry["caveats"] = caveats
        if str(path).endswith(".webp") and "projectionVariants" not in entry:
            entry["projectionVariants"] = projection_variant_paths(entry["path"])
        return entry

    return geojson_entry, raster_entry


def update_registry(root, entries, obsolete=()):
    path = root / "atlas-data" / "registry.json"
    registry = json.loads(path.read_text(encoding="utf-8"))
    datasets = {d["id"]: d for d in registry["datasets"]}
    if len(datasets) != len(registry["datasets"]):
        raise ValueError("Duplicate IDs in registry")
    for did in obsolete:
        datasets.pop(did, None)
    for entry in entries:
        data = (root / entry["path"]).read_bytes()
        checksum = {"algorithm": "sha256", "value": hashlib.sha256(data).hexdigest()}
        datasets[entry["id"]] = dict(entry, sizeBytes=len(data), checksum=checksum)
    registry["datasets"] = list(datasets.values())
    payload = json.dumps(registry, ensure_ascii=False, indent=2) + "\n"
    with NamedTemporaryFile(
        "w", dir=path.parent, encoding="utf-8", newline="\n", delete=False
    ) as f:
        f.write(payload)
    Path(f.name).replace(path)
    print(f"[registry] updated {len(entries)} datasets in {path}")
