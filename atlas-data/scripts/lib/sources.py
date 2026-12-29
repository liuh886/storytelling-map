"""Verify remote inputs against the reviewed local snapshot before use."""

import hashlib
import json
import os
import shutil
import time
import urllib.request
from pathlib import Path
from tempfile import NamedTemporaryFile

CACHE = Path(__file__).resolve().parents[2] / ".cache"
LOCK = json.loads(
    Path(__file__).with_name("sources.lock.json").read_text(encoding="utf-8")
)
NE_COUNTRIES_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/"
    "geojson/ne_50m_admin_0_countries.geojson"
)


def snapshot(url, target):
    key = target.relative_to(CACHE).as_posix()
    record = LOCK.get(key)
    if not record or record["url"] != url:
        raise ValueError(
            f"Unknown or changed input URL for {key}. Review sources.lock.json."
        )
    return record


def _sha256_file(path: Path, chunk_size: int = 1024 * 1024) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(chunk_size):
            digest.update(chunk)
    return digest.hexdigest()


def verify(path, record):
    if (
        path.stat().st_size != record["sizeBytes"]
        or _sha256_file(path) != record["sha256"]
    ):
        raise ValueError(f"Input differs from sources.lock.json: {path}")
    return path


def download(url: str, target: Path, attempts: int = 3) -> Path:
    record = snapshot(url, target)
    if target.exists():
        return verify(target, record)
    if os.environ.get("ATLAS_OFFLINE") == "1":
        raise FileNotFoundError(f"Missing offline input: {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(
        url, headers={"User-Agent": "storytelling-map-atlas/1"}
    )
    for attempt in range(attempts):
        with NamedTemporaryFile(dir=target.parent, suffix=".part", delete=False) as fh:
            tmp = Path(fh.name)
        try:
            with (
                urllib.request.urlopen(request, timeout=180) as response,
                tmp.open("wb") as out,
            ):
                shutil.copyfileobj(response, out)
            verify(tmp, record).replace(target)
            return target
        except ValueError:
            raise
        except Exception:
            if attempt + 1 >= attempts:
                raise
            time.sleep(2 * (attempt + 1))
        finally:
            tmp.unlink(missing_ok=True)
    raise ValueError("attempts must be positive")


if __name__ == "__main__":
    for key, record in LOCK.items():
        verify(CACHE / key, record)
    print(f"Verified {len(LOCK)} cached inputs")
