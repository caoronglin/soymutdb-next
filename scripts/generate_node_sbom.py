#!/usr/bin/env python3
"""Generate a CycloneDX 1.5 JSON SBOM from pnpm-lock.yaml (supports multi-document pnpm v10+/v12 lockfiles)."""

from __future__ import annotations

import argparse
import base64
import datetime
import json
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import quote

import yaml

ROOT = Path(__file__).resolve().parents[1]


def _parse_pkg_key(key: str) -> tuple[str, str]:
    # Keys look like: "antd@6.7.2(...)" or "@ant-design/icons@6.3.4(...)"
    base = key.split("(", 1)[0]
    idx = base.rfind("@")
    if idx <= 0:
        return base, "0.0.0"
    return base[:idx], base[idx + 1 :]


def _sri_to_cdx_hash(integrity: str | None) -> list[dict[str, str]]:
    if not integrity or "-" not in integrity:
        return []
    algo, b64 = integrity.split("-", 1)
    algo_map = {"sha512": "SHA-512", "sha256": "SHA-256", "sha1": "SHA-1"}
    cdx_algo = algo_map.get(algo.lower())
    if not cdx_algo:
        return []
    try:
        hex_val = base64.b64decode(b64).hex()
        return [{"alg": cdx_algo, "content": hex_val}]
    except Exception:
        return []


def _purl(name: str, version: str) -> str:
    if name.startswith("@") and "/" in name:
        scope, pkg = name.split("/", 1)
        return f"pkg:npm/{quote(scope, safe='')}/{pkg}@{version}"
    return f"pkg:npm/{name}@{version}"


def build_sbom(repo_root: Path) -> dict[str, Any]:
    lock_path = repo_root / "pnpm-lock.yaml"
    docs = [d for d in yaml.safe_load_all(lock_path.read_text(encoding="utf-8")) if isinstance(d, dict)]
    lock = max(docs, key=lambda d: len(d.get("importers") or {}))
    packages = lock.get("packages") or {}

    root_pkg = json.loads((repo_root / "package.json").read_text(encoding="utf-8"))
    components: list[dict[str, Any]] = []
    seen_bom_refs: set[str] = set()

    for key, meta in sorted(packages.items()):
        name, version = _parse_pkg_key(str(key))
        purl = _purl(name, version)
        if purl in seen_bom_refs:
            continue
        seen_bom_refs.add(purl)
        entry: dict[str, Any] = {
            "type": "library",
            "bom-ref": purl,
            "name": name,
            "version": version,
            "purl": purl,
        }
        resolution = meta.get("resolution") if isinstance(meta, dict) else None
        if isinstance(resolution, dict):
            hashes = _sri_to_cdx_hash(resolution.get("integrity"))
            if hashes:
                entry["hashes"] = hashes
        components.append(entry)

    return {
        "$schema": "http://cyclonedx.org/schema/bom-1.5.schema.json",
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "serialNumber": f"urn:uuid:{uuid.uuid4()}",
        "version": 1,
        "metadata": {
            "timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "component": {
                "type": "application",
                "name": str(root_pkg.get("name", "soymutdb-next")),
                "version": str(root_pkg.get("version", "0.0.0")),
            },
        },
        "components": components,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", "-o", required=True)
    args = parser.parse_args()
    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    sbom = build_sbom(ROOT)
    out.write_text(json.dumps(sbom, indent=2) + "\n", encoding="utf-8")
    print(f"Generated Node CycloneDX 1.5 SBOM with {len(sbom['components'])} components -> {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
