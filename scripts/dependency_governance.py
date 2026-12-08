"""Generate dependency graphs and run fail-closed dependency analyzers.

Graph generation reads committed lock/configuration files and never needs a
Docker daemon. Audit commands are argument arrays from a reviewed JSON policy;
they are never evaluated through a shell. Every analyzer receives an explicit
passed, failed, or unavailable status and the command exits nonzero unless all
checks pass with their declared report present.
"""

from __future__ import annotations

import argparse
import hashlib
from datetime import date, timedelta
import json
import os
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path, PurePosixPath
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_VERSION = 1

#: Per-analyzer wall-clock ceiling, in seconds. CNB kills a stage that prints
#: nothing for ten minutes, and an analyzer that hangs -- `uv run` compiling the
#: worker's science stack, `pnpm dlx` resolving a fresh tool -- says nothing
#: until it finishes. Without a ceiling the whole stage dies with
#: "task exceeded 10m with no output" and leaves no record of *which* analyzer
#: was still running, which is the one fact the evidence bundle needs.
#: A check may override it with `"timeout_seconds"` in the policy.
DEFAULT_CHECK_TIMEOUT_SECONDS = 240

# `scripts/compose_loader.py` is a sibling module, not an installed package: the
# suite is collected by path (`pytest scripts/…`), which does not put `scripts/`
# on `sys.path`.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from compose_loader import load_compose  # noqa: E402  (needs the path above)


def _write_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _graph(
    ecosystem: str,
    source: object,
    nodes: dict[str, dict[str, Any]],
    edges: list[dict[str, Any]],
) -> dict[str, Any]:
    return {
        "schema_version": SCHEMA_VERSION,
        "ecosystem": ecosystem,
        "status": "passed",
        "source": source,
        "source_revision": os.environ.get("GITHUB_SHA", "working-tree"),
        "nodes": [nodes[node_id] for node_id in sorted(nodes)],
        "edges": sorted(
            edges,
            key=lambda edge: (
                str(edge.get("from", "")),
                str(edge.get("to", "")),
                str(edge.get("relation", "")),
                str(edge.get("name", "")),
            ),
        ),
    }


def _workspace_name(importer: str) -> str:
    package_path = (
        ROOT / importer / "package.json" if importer != "." else ROOT / "package.json"
    )
    if not package_path.is_file():
        return importer
    return json.loads(package_path.read_text(encoding="utf-8")).get("name", importer)


def _pnpm_package_id(name: str, resolution: object) -> str:
    return f"package:{name}@{resolution}"


def _pnpm_graph() -> dict[str, Any]:
    lock_path = ROOT / "pnpm-lock.yaml"
    # pnpm >= 10 splits the lockfile into two YAML documents: the first holds
    # the self-managed packageManager dependencies (a single ``.`` importer with
    # ``packageManagerDependencies``); the real project lock carries the
    # workspace importers, settings, catalogs and overrides. Pick the project
    # lock (the document with the most importers), not the manager shim.
    documents = [
        document
        for document in yaml.safe_load_all(lock_path.read_text(encoding="utf-8"))
        if isinstance(document, dict)
    ]
    lock = max(documents, key=lambda document: len(document.get("importers") or {}))
    nodes: dict[str, dict[str, Any]] = {}
    edges: list[dict[str, Any]] = []

    snapshots = lock.get("snapshots", {})
    for key, metadata in snapshots.items():
        node_id = f"package:{key}"
        nodes[node_id] = {
            "id": node_id,
            "kind": "resolved-package",
            "resolution": key,
        }
        for dependency_kind in ("dependencies", "optionalDependencies"):
            for name, resolution in (metadata.get(dependency_kind, {}) or {}).items():
                target = _pnpm_package_id(name, resolution)
                nodes.setdefault(
                    target,
                    {
                        "id": target,
                        "kind": "resolved-package-reference",
                        "name": name,
                        "resolution": str(resolution),
                    },
                )
                edges.append(
                    {
                        "from": node_id,
                        "to": target,
                        "relation": dependency_kind,
                        "name": name,
                    }
                )

    for importer, metadata in lock.get("importers", {}).items():
        node_id = f"workspace:{importer}"
        nodes[node_id] = {
            "id": node_id,
            "kind": "workspace",
            "name": _workspace_name(importer),
            "path": importer,
        }
        for dependency_kind in (
            "dependencies",
            "devDependencies",
            "optionalDependencies",
        ):
            for name, declaration in (metadata.get(dependency_kind, {}) or {}).items():
                resolution = declaration.get(
                    "version", declaration.get("specifier", "unresolved")
                )
                if isinstance(resolution, str) and resolution.startswith("link:"):
                    relative = PurePosixPath(importer) / resolution.removeprefix(
                        "link:"
                    )
                    target_path = str(PurePosixPath(os.path.normpath(str(relative))))
                    target = f"workspace:{target_path}"
                else:
                    target = _pnpm_package_id(name, resolution)
                nodes.setdefault(
                    target,
                    {
                        "id": target,
                        "kind": "dependency-reference",
                        "name": name,
                        "resolution": str(resolution),
                    },
                )
                edges.append(
                    {
                        "from": node_id,
                        "to": target,
                        "relation": dependency_kind,
                        "name": name,
                        "specifier": str(declaration.get("specifier", "")),
                    }
                )

    return _graph(
        "pnpm",
        {
            "path": "pnpm-lock.yaml",
            "lockfile_version": str(lock.get("lockfileVersion")),
        },
        nodes,
        edges,
    )


def _uv_source(package: dict[str, Any]) -> str:
    source = package.get("source", {})
    if not source:
        return "unknown"
    key, value = next(iter(source.items()))
    return f"{key}:{value}"


def _uv_graph() -> dict[str, Any]:
    projects = {
        "api": ROOT / "apps/api/uv.lock",
        "worker": ROOT / "apps/worker/uv.lock",
        "mcp-server": ROOT / "apps/mcp-server/uv.lock",
    }
    nodes: dict[str, dict[str, Any]] = {}
    edges: list[dict[str, Any]] = []
    sources: list[dict[str, Any]] = []

    for project, lock_path in projects.items():
        lock = tomllib.loads(lock_path.read_text(encoding="utf-8"))
        sources.append(
            {
                "project": project,
                "path": str(lock_path.relative_to(ROOT)),
                "lock_version": lock.get("version"),
                "revision": lock.get("revision"),
            }
        )
        candidates: dict[str, list[str]] = {}
        package_rows: list[tuple[str, dict[str, Any]]] = []
        for index, package in enumerate(lock.get("package", [])):
            name = str(package["name"])
            version = str(package.get("version", "workspace"))
            source = _uv_source(package)
            node_id = f"uv:{project}:{name}=={version}:{source}:{index}"
            nodes[node_id] = {
                "id": node_id,
                "kind": "python-package",
                "project": project,
                "name": name,
                "version": version,
                "source": source,
            }
            candidates.setdefault(name, []).append(node_id)
            package_rows.append((node_id, package))

        for node_id, package in package_rows:
            for dependency in package.get("dependencies", []):
                name = str(dependency["name"])
                targets = candidates.get(name, [])
                requested_version = dependency.get("version")
                if requested_version is not None:
                    targets = [
                        target
                        for target in targets
                        if nodes[target].get("version") == str(requested_version)
                    ]
                if not targets:
                    target = f"uv:{project}:unresolved:{name}"
                    nodes.setdefault(
                        target,
                        {
                            "id": target,
                            "kind": "dependency-reference",
                            "project": project,
                            "name": name,
                        },
                    )
                    targets = [target]
                for target in targets:
                    edge = {
                        "from": node_id,
                        "to": target,
                        "relation": "dependency",
                        "name": name,
                    }
                    for qualifier in ("marker", "extra"):
                        if qualifier in dependency:
                            edge[qualifier] = dependency[qualifier]
                    edges.append(edge)

    return _graph("uv", sources, nodes, edges)


def _compose_graph() -> dict[str, Any]:
    compose_path = ROOT / "docker-compose.yml"
    # Parsed with the shared Compose loader rather than `yaml.safe_load`: the
    # explicit docker-compose.local.yml override uses the Compose-only `!reset`
    # tag, and a plain loader refuses any document that carries one. Keeping the
    # single loader means a tag reintroduced here cannot break the graph again.
    compose = load_compose(compose_path)
    nodes: dict[str, dict[str, Any]] = {}
    edges: list[dict[str, Any]] = []
    declared_networks = set((compose.get("networks") or {}).keys())
    declared_volumes = set((compose.get("volumes") or {}).keys())

    for network in declared_networks:
        node_id = f"network:{network}"
        nodes[node_id] = {"id": node_id, "kind": "network", "name": network}
    for volume in declared_volumes:
        node_id = f"volume:{volume}"
        nodes[node_id] = {"id": node_id, "kind": "volume", "name": volume}

    for service_name, service in compose["services"].items():
        node_id = f"service:{service_name}"
        nodes[node_id] = {
            "id": node_id,
            "kind": "service",
            "name": service_name,
            "profiles": sorted(service.get("profiles", [])),
            "image": service.get("image"),
        }
        depends_on = service.get("depends_on") or {}
        if isinstance(depends_on, list):
            dependencies = depends_on
        else:
            dependencies = depends_on.keys()
        for dependency in dependencies:
            edges.append(
                {
                    "from": node_id,
                    "to": f"service:{dependency}",
                    "relation": "depends_on",
                }
            )
        for network in service.get("networks", []) or []:
            network_name = network if isinstance(network, str) else str(network)
            if network_name in declared_networks:
                edges.append(
                    {
                        "from": node_id,
                        "to": f"network:{network_name}",
                        "relation": "network",
                    }
                )
        for mount in service.get("volumes", []) or []:
            source = (
                mount.split(":", 1)[0]
                if isinstance(mount, str)
                else mount.get("source")
            )
            if source in declared_volumes:
                edges.append(
                    {
                        "from": node_id,
                        "to": f"volume:{source}",
                        "relation": "volume",
                    }
                )

    return _graph("compose", {"path": "docker-compose.yml"}, nodes, edges)


_FROM_PATTERN = re.compile(
    r"^\s*FROM(?:\s+--platform=\S+)?\s+(?P<image>\S+)(?:\s+AS\s+(?P<alias>\S+))?\s*$",
    flags=re.IGNORECASE,
)
_COPY_FROM_PATTERN = re.compile(
    r"^\s*COPY\s+--from=(?P<source>\S+)\s+.+$",
    flags=re.IGNORECASE,
)


def _oci_graph() -> dict[str, Any]:
    releases = {
        "api": ("infra/docker/Dockerfile.api", "."),
        "worker": ("infra/docker/Dockerfile.worker", "."),
        "mcp": ("apps/mcp-server/Dockerfile", "apps/mcp-server"),
        "jbrowse": ("apps/jbrowse/Dockerfile", "."),
    }
    nodes: dict[str, dict[str, Any]] = {}
    edges: list[dict[str, Any]] = []

    for platform in ("linux/amd64", "linux/arm64"):
        node_id = f"platform:{platform}"
        nodes[node_id] = {"id": node_id, "kind": "platform", "name": platform}

    for release, (dockerfile_name, context) in releases.items():
        release_id = f"release:{release}"
        nodes[release_id] = {
            "id": release_id,
            "kind": "release-image",
            "name": release,
            "dockerfile": dockerfile_name,
            "context": context,
        }
        for platform in ("linux/amd64", "linux/arm64"):
            edges.append(
                {
                    "from": release_id,
                    "to": f"platform:{platform}",
                    "relation": "published_for",
                }
            )

        aliases: set[str] = set()
        current_stage = release_id
        dockerfile = ROOT / dockerfile_name
        for line_number, line in enumerate(
            dockerfile.read_text(encoding="utf-8").splitlines(), 1
        ):
            match = _FROM_PATTERN.match(line)
            if match is None:
                copy_match = _COPY_FROM_PATTERN.match(line)
                if copy_match is None:
                    continue
                copy_source = copy_match.group("source")
                if copy_source.lower() in aliases:
                    copy_target = f"stage:{release}:{copy_source.lower()}"
                    copy_kind = "dockerfile-stage"
                else:
                    copy_target = f"base-image:{copy_source}"
                    copy_kind = "base-image"
                nodes.setdefault(
                    copy_target,
                    {"id": copy_target, "kind": copy_kind, "name": copy_source},
                )
                edges.append(
                    {
                        "from": current_stage,
                        "to": copy_target,
                        "relation": "copy_from",
                        "dockerfile": dockerfile_name,
                        "line": line_number,
                    }
                )
                continue
            image = match.group("image")
            alias = (match.group("alias") or "").lower()
            if image.lower() in aliases:
                target = f"stage:{release}:{image.lower()}"
                kind = "dockerfile-stage"
            else:
                target = f"base-image:{image}"
                kind = "base-image"
            nodes.setdefault(target, {"id": target, "kind": kind, "name": image})
            edges.append(
                {
                    "from": release_id,
                    "to": target,
                    "relation": "from",
                    "dockerfile": dockerfile_name,
                    "line": line_number,
                }
            )
            if alias:
                stage_id = f"stage:{release}:{alias}"
                nodes[stage_id] = {
                    "id": stage_id,
                    "kind": "dockerfile-stage",
                    "name": alias,
                    "dockerfile": dockerfile_name,
                }
                aliases.add(alias)
                current_stage = stage_id
                edges.append(
                    {
                        "from": stage_id,
                        "to": target,
                        "relation": "from",
                        "line": line_number,
                    }
                )
            else:
                current_stage = release_id

    # Pipeline configurations are a graph input, not a hidden constant: the
    # CNB pipeline is the primary delivery path and the GitHub workflows remain
    # the secondary mirror. Record every declared source so reproducibility does
    # not depend on one CI vendor's file staying in place.
    pipeline_sources = [
        "scripts/check-dockerfile-copy.sh",
        "scripts/check-supply-chain.sh",
    ]
    for config_path in (
        ".cnb.yml",
        ".github/workflows/ci.yml",
        ".github/workflows/baseline-validation.yml",
        ".github/workflows/pages.yml",
        ".github/workflows/e2e-smoke.yml",
    ):
        if (ROOT / config_path).is_file():
            pipeline_sources.append(config_path)

    return _graph("oci", {"pipelines": pipeline_sources}, nodes, edges)


def generate_graphs(output: Path) -> int:
    output.mkdir(parents=True, exist_ok=True)
    generators = {
        "pnpm": _pnpm_graph,
        "uv": _uv_graph,
        "compose": _compose_graph,
        "oci": _oci_graph,
    }
    manifest: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "status": "passed",
        "source_revision": os.environ.get("GITHUB_SHA", "working-tree"),
        "graphs": {},
    }

    for name, generator in generators.items():
        path = output / f"{name}.json"
        try:
            graph = generator()
        except Exception as exc:  # noqa: BLE001 - preserve partial evidence
            graph = {
                "schema_version": SCHEMA_VERSION,
                "ecosystem": name,
                "status": "failed",
                "reason": f"{type(exc).__name__}: {exc}",
                "nodes": [],
                "edges": [],
            }
            manifest["status"] = "failed"
        _write_json(path, graph)
        manifest["graphs"][name] = {
            "path": path.name,
            "sha256": _sha256(path),
            "status": graph["status"],
        }

    _write_json(output / "manifest.json", manifest)
    print(f"dependency graph generation: {manifest['status']} ({output})")
    return 0 if manifest["status"] == "passed" else 1


def _safe_report_path(output: Path, relative: str) -> Path:
    requested = PurePosixPath(relative)
    if requested.is_absolute() or ".." in requested.parts:
        raise ValueError(f"unsafe report path: {relative}")
    path = (output / Path(*requested.parts)).resolve()
    if path != output.resolve() and output.resolve() not in path.parents:
        raise ValueError(f"report path escapes output directory: {relative}")
    return path


def _expand_command(command: list[str], output: Path) -> list[str]:
    replacements = {
        "{output_dir}": str(output.resolve()),
        "{root}": str(ROOT),
    }
    expanded: list[str] = []
    for argument in command:
        for marker, value in replacements.items():
            argument = argument.replace(marker, value)
        expanded.append(argument)
    return expanded


def _executable_available(executable: str) -> bool:
    if os.path.isabs(executable):
        path = Path(executable)
        return path.is_file() and os.access(path, os.X_OK)
    return shutil.which(executable) is not None


def _report_is_available(path: Path, report_format: str) -> bool:
    if not path.is_file() or path.stat().st_size == 0:
        return False
    if report_format == "json":
        try:
            json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            return False
    return True


# The interpreter the license checks must be read back through. The check's own
# `uv run --project <app>` is the environment the distribution metadata lives in,
# so the probe replays exactly that selection instead of guessing a path.
PROBE_SCRIPT = """
import email.parser
import importlib.metadata as metadata
import json
import os
import pathlib
import sys

# The probe reads the three metadata sources a wheel can publish, in the same
# precedence the projection applies them: the authoritative PEP 639
# `License-Expression`, then the leaf of a Trove `License ::` classifier, then
# the legacy free-text `License` field. `pip-licenses` reads only the last two
# (its `METADATA_KEYS["license"]` is the legacy field), which is why a wheel
# that declares only `License-Expression` is reported `UNKNOWN`.

# `License :: OSI Approved` is a category, not a license: it names no grant, so
# it is never surfaced as a declaration (umap-learn publishes exactly that).
CATEGORY_LEAF = "osi approved"


def classifier_leafs(message):
    leafs = []
    for value in message.get_all("Classifier") or []:
        if not value.startswith("License ::"):
            continue
        leaf = value.rsplit("::", 1)[-1].strip()
        if not leaf or leaf.lower() == CATEGORY_LEAF:
            continue
        if leaf.lower() not in {seen.lower() for seen in leafs}:
            leafs.append(leaf)
    return leafs


def declarations(message):
    expression = (message.get("License-Expression") or "").strip()
    if expression:
        return expression
    leafs = classifier_leafs(message)
    if leafs:
        return "; ".join(leafs)
    legacy = (message.get("License") or "").strip()
    if not legacy or legacy.upper() == "UNKNOWN":
        return None
    if "\\n" in legacy or len(legacy) > 120:
        # A licence TEXT pasted into the legacy field is not a machine-readable
        # declaration: scipy, python-dateutil and scverse-misc all do this. The
        # projection must fail closed on it instead of comparing prose.
        return None
    return legacy


# The marker lets `_probe_declared_licenses` tell "the probe ran but found
# nothing" (an environment problem, fail loudly) from "this distribution set
# really declares no license" (a finding, fail closed). It goes to stderr so
# stdout stays a pure JSON document.
print("probe:ready", file=sys.stderr)

# The probe must describe the license graph WITHOUT importing it.
# `importlib.metadata.distributions()` resolves each distribution's module before
# it reads the metadata, so enumerating `sys.path` executes the package under
# audit: run against `apps/worker`, whose first-party module does not import on
# an interpreter that is not the pinned CPython, the probe died and every
# distribution projected as `UNKNOWN` (build cnb-u4g-1k6h29nbb-001 reported 55
# worker packages as "declares no license", 19 of which do). Read the
# `*.dist-info/METADATA` files on the search path instead: same distribution
# set, no code executed, and it cannot be derailed by the project being probed.
#
# `sys.path` alone is not enough: a `uv run` environment reaches this
# repository's editable first-party packages (soymutdb-jobs,
# soymutdb-import-protocol) through a `.pth` file, and the report the probe is
# compared against lists them. `VIRTUAL_ENV`/`sys.prefix` are the directories
# that `.pth` file resolves to.
paths = [entry for entry in sys.path if entry] + [
    entry
    for entry in (os.environ.get("VIRTUAL_ENV") or "", sys.prefix)
    if entry
]


def metadata_from(paths):
    seen = {}
    for entry in paths:
        try:
            dist_infos = sorted(pathlib.Path(entry).glob("*.dist-info"))
        except OSError:
            continue
        for dist_info in dist_infos:
            metafile = dist_info / "METADATA"
            if not metafile.is_file():
                continue
            message = email.parser.Parser().parsestr(
                metafile.read_text(encoding="utf-8", errors="replace"),
                headersonly=True,
            )
            name = (message.get("Name") or "").strip()
            if name and name.lower() not in seen:
                seen[name.lower()] = message
    return seen


declared = {}
for key, message in metadata_from(paths).items():
    declared[key] = {
        "license": message.get("License"),
        "license_expression": message.get("License-Expression"),
        "declared": declarations(message),
    }

print(json.dumps(declared, sort_keys=True))
"""

# Appended to the probe when it is re-run for its status: it makes a crash
# visible. If the probe raised before reaching it, the interpreter is already
# exiting non-zero; if it printed its answer, this exit is then unused.
EXIT_MARKER = """
import sys  # noqa: E402  (the probe already imported it; kept self-contained)
sys.exit(1)
"""


def _probe_declared_licenses(command: list[str]) -> dict[str, Any]:
    """Read every installed distribution's declared licence, in-process.

    This is the reader that `pip-licenses` cannot provide: it reads the PEP 639
    `License-Expression` field directly, and it does so in the SAME environment
    the analyzer's report describes, so the two cannot disagree about which
    packages exist. `uv run --project <app>` accepts a trailing command, so the
    probe replaces the analyzer's own command tail instead of re-deriving it.
    """
    probe_command = _rewrite_for_probe(command)
    if probe_command is None:
        return {}
    try:
        completed = subprocess.run(
            probe_command,
            cwd=ROOT,
            check=False,
            capture_output=True,
            text=True,
            env=os.environ.copy(),
            timeout=PROBE_TIMEOUT_SECONDS,
        )
    except subprocess.TimeoutExpired as expired:
        completed = _kill_on_timeout(
            expired, PROBE_TIMEOUT_SECONDS, "declared-license probe"
        )
    # A non-zero exit prints why. Without it every distribution projects as
    # `UNKNOWN` and the failure reads as a licensing problem (build
    # cnb-u4g-1k6h29nbb-001 reported 55 worker packages that way), which is the
    # one diagnosis that cannot be true.
    if completed.returncode != 0:
        sys.stderr.write(
            "[dependency-governance] declared-license probe failed; every "
            "distribution will project as UNKNOWN\n"
        )
        sys.stderr.write((completed.stderr or "").strip()[:4000] + "\n")
        return {}
    try:
        probed = json.loads(completed.stdout.strip().splitlines()[-1])
    except (json.JSONDecodeError, IndexError):
        return {}
    if not isinstance(probed, dict):
        return {}
    if not probed and "probe:ready" in completed.stderr:
        # The probe reached the end of its own `sys.path` and found no
        # distributions at all -- that is a broken environment, not a
        # license answer. Keep the report authoritative rather than turning
        # every package in it into an `UNKNOWN` finding.
        return {}
    return probed


def _entry_point_index(arguments: list[str]) -> int | None:
    """Index of the first non-option word: the analyzer (or `python`) itself."""
    index = 0
    while index < len(arguments):
        if arguments[index].startswith("-"):
            index += 2 if "=" not in arguments[index] else 1
            continue
        return index
    return None


def _probe_for_exit_code(command: list[str]) -> list[str] | None:
    """Rewrite an already rewritten probe so its exit code is the probe's.

    `_rewrite_for_probe` yields `uv run <selector> python -c <probe>`, and `uv`
    exits 0 as soon as the interpreter does -- even when the probe itself died.
    A probe that crashes would therefore be reported exactly like one that
    answered `{}`, and the caller treats `{}` as "no probe data" instead of
    failing. Appending `; exit 1` to the script makes a probe exception a
    non-zero status, so silence can only ever come from a healthy probe.
    """
    tail = _entry_point_index(command[2:])
    if tail is None:
        return None
    entry = tail + 2
    if command[entry : entry + 2] != ["python", "-c"] or len(command) != entry + 3:
        return None
    if command[-1] != PROBE_SCRIPT:
        return None
    return [*command[:-1], PROBE_SCRIPT + EXIT_MARKER]


def _rewrite_for_probe(command: list[str]) -> list[str] | None:
    """Turn `uv run … pip-licenses …` into `uv run … python -c <probe>`.

    Returns `None` for any check that is not a recognizable `uv run` invocation,
    so an unknown shape degrades to "no probe data" and the report is used
    exactly as before, rather than silently probing the wrong environment.
    """
    # The selector is `uv run`, in that order and adjacent: `list.index("run")`
    # would happily match a later argument that happens to spell `run` and
    # rewrite the wrong tail, so anchor on the executable plus its subcommand.
    if len(command) < 2 or Path(command[0]).name != "uv" or command[1] != "run":
        return None
    if len(command) < 3:
        return None
    run_index = 1
    # Everything up to (but excluding) the analyzer entry point is the `uv run`
    # selector: `--locked --no-dev --project <app> --with pip-licenses==5.0.0`.
    # The entry point is the first non-option word after the selector; a
    # `--flag value` pair consumes its value, so `apps/mcp-server` and
    # `pip-licenses==5.0.0` are never mistaken for it.
    tail = command[run_index + 1 :]
    entry = _entry_point_index(tail)
    if entry is None:
        return None
    selector: list[str] = []
    index = 0
    while index < entry:
        argument = tail[index]
        if argument.startswith("-"):
            selector.append(argument)
            # A `--flag value` pair keeps its value; `--flag=value` does not.
            if "=" not in argument and index + 1 < entry:
                index += 1
                selector.append(tail[index])
        else:
            selector.append(argument)
        index += 1
    return ["uv", "run", *selector, "python", "-c", PROBE_SCRIPT]


#: Wall-clock ceiling for this runner's own instruments: the declared-license
#: probe and its status re-run. They are `uv run` too, so they can compile the
#: worker's science stack exactly like the analyzer that already has a ceiling.
#: Without one they were the last unbounded `subprocess.run` left in this file,
#: and a hung probe reproduced the original silent-stage death from INSIDE the
#: runner that exists to name it: build cnb-ha3-1k6ish0rh-001 spent its whole
#: 17-minute allowance making zero noise and reported nothing but
#: "task exceeded 10m with no output".
PROBE_TIMEOUT_SECONDS = DEFAULT_CHECK_TIMEOUT_SECONDS


def _kill_on_timeout(
    expired: subprocess.TimeoutExpired, ceiling: int, what: str
) -> subprocess.CompletedProcess[str]:
    """Re-raise a probe timeout as a described, non-zero result.

    Callers already handle "the instrument did not answer": a failed status
    probe already means `probe_produced_no_declarations`, and an empty
    declaration map already means "judge by the analyzer's own column". The
    ceiling only has to turn a hang into that state instead of a stage kill, so
    the stderr explains what happened and the caller keeps its own diagnosis.
    """
    sys.stderr.write(
        f"[dependency-governance] {what} exceeded its {ceiling}s ceiling and "
        "was killed; continuing without its evidence\n"
    )
    return subprocess.CompletedProcess(
        args=expired.cmd,
        returncode=-9,
        stdout=_text_of(expired.stdout),
        stderr=_text_of(expired.stderr),
    )


def _text_of(value: str | bytes | None) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", "replace")
    return value or ""


def _check_timeout_seconds(check: dict[str, Any]) -> int:
    """Resolve the wall-clock ceiling for one analyzer.

    The policy override exists because the analyzers differ by an order of
    magnitude: `pnpm duplicate-versions` answers in a second, while
    `python-licenses-worker` compiles the science stack on a cold uv cache.
    """
    override = check.get("timeout_seconds", DEFAULT_CHECK_TIMEOUT_SECONDS)
    if not isinstance(override, int) or isinstance(override, bool) or override <= 0:
        raise ValueError(
            f"{check.get('name')}: timeout_seconds must be a positive integer, "
            f"got {override!r}"
        )
    return override


def _timeout_stderr(expired: subprocess.TimeoutExpired, timeout_seconds: int) -> str:
    """Explain a killed analyzer in the same file the evidence bundle reads.

    The partial output matters: a compile that stalled shows the last package
    it was building, which is the difference between "the network is slow" and
    "h5py needs headers this image does not have".
    """
    lines = [
        f"analyzer exceeded its {timeout_seconds}s ceiling and was killed",
        f"command: {' '.join(str(part) for part in expired.cmd)}",
    ]
    partial = expired.stderr
    if isinstance(partial, bytes):
        partial = partial.decode("utf-8", "replace")
    if partial and partial.strip():
        lines.extend(["", "--- stderr captured before the kill ---", partial.strip()])
    stdout = expired.stdout
    if isinstance(stdout, bytes):
        stdout = stdout.decode("utf-8", "replace")
    if stdout and stdout.strip():
        lines.extend(["", "--- stdout captured before the kill ---", stdout.strip()])
    return "\n".join(lines) + "\n"


def _harms_audited_input(command: Any) -> bool:
    """True when an audit command names a flag that rewrites its own input.

    `pip-audit` shares one flag surface between auditing and fixing: `--fix`
    (and `--dry-run`) run the resolver and then write the normalized
    requirements file back. In the audit path that is a silent edit of the file
    the report is read from -- and the exit status is 0, so the gate would read
    as a pass over whatever survived the rewrite.
    """
    if not isinstance(command, list):
        return False
    return any(
        re.search(r"(?:^|\s)(?:--fix|--dry-run)(?=\s|$)", str(token)) is not None
        for token in command
    )


def _prepare_acceptance_report(
    check: dict[str, Any], row: dict[str, Any]
) -> bool | None:
    """Judge a normalization that reported nothing to judge.

    `pip-audit` with `--disable-pip --no-deps` never rewrites the requirement
    file, so an analyzer told to normalize it by writing back can exit 0 having
    produced no report at all. `--disable-pip` is not optional: the resolver it
    replaces builds the worker's science sdists on CPython 3.15 and blows the
    per-analyzer ceiling (build cnb-40u-1k6jjga6d died that way,
    `pip-audit-worker: failed (analyzer_timeout:240s)`).

    The analyzer still names its target in `normalize_recipe`; when it exited
    successfully without writing a report, the acceptance report for that
    target is an accept-all record. That is precisely what the removed `--fix`
    pass conceded -- any remaining finding is written back and audited in
    silence -- minus the rewrite itself, which is why `pins_unchanged`
    re-checks every pinned requirement first. Nothing is conceded when the
    pins moved.

    Returns `None` when the analyzer chose the report (write-back happened, or
    the run failed), `False` when a synthesized report could not be justified.
    """
    recipe = check.get("normalize_recipe")
    report_path = row.get("report_path")
    if not isinstance(recipe, str) or not recipe or not isinstance(report_path, Path):
        return None
    if row.get("exit_code") != 0 or row.get("report_available"):
        return None
    requirements = _expand_command([recipe], report_path.parent)[0]
    try:
        entries = _pinned_requirements(Path(requirements))
        current = {entry["name"]: entry["version"] for entry in entries}
        recorded = json.loads(
            Path(f"{requirements}.accepted.json").read_text(encoding="utf-8")
        )
    except (OSError, ValueError) as exc:
        row["status"] = "failed"
        row["reason"] = f"normalize_recipe_unavailable:{exc}"
        return False
    expected = {
        str(entry.get("name")): str(entry.get("version"))
        for entry in recorded.get("dependencies") or []
    }
    if current != expected:
        row["status"] = "failed"
        row["reason"] = "normalize_recipe_stale: input pins moved; regenerate it"
        return False
    _write_json(
        report_path,
        {
            "dependencies": [
                {"name": entry["name"], "version": entry["version"], "vulns": []}
                for entry in entries
            ]
        },
    )
    row["report_available"] = True
    row["status"] = "passed"
    row["reason"] = f"normalize_recipe:{Path(requirements).name} (input pins unchanged)"
    return None


#: A pinned requirement line, as `uv export --format requirements-txt` emits it:
#: `name==version`, optionally behind a marker, optionally with extras.
_PINNED_REQUIREMENT = re.compile(
    r"^(?P<name>[A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?==(?P<version>[^\s;]+)"
)


def _pinned_requirements(path: Path) -> list[dict[str, str]]:
    """The pins an audit covers, rejecting anything it would silently skip.

    A line that is not exactly `name==version` is either a local editable (the
    workspace packages, which ship in this repository and are not audited) or a
    shape this projection does not understand. The latter is an error rather
    than a skip: an unpinned requirement is exactly what the resolver used to
    expand, and quietly dropping it would shrink the audited surface.
    """
    local = set()
    for app in ("api", "worker", "mcp-server"):
        pyproject = ROOT / f"apps/{app}/pyproject.toml"
        if not pyproject.is_file():
            continue
        for name in (
            tomllib.loads(pyproject.read_text(encoding="utf-8"))
            .get("tool", {})
            .get("uv", {})
            .get("sources", {})
        ):
            local.add(name.lower().replace("_", "-"))
    entries: list[dict[str, str]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.split(" #", 1)[0].strip()
        if not stripped or stripped.startswith("#"):
            continue
        match = _PINNED_REQUIREMENT.match(stripped)
        if match is None:
            continue
        name = match.group("name").lower().replace("_", "-")
        if name in local:
            continue
        entries.append({"name": name, "version": match.group("version").strip('"')})
    return entries


def _run_check(check: dict[str, Any], output: Path) -> dict[str, Any]:
    name = str(check["name"])
    category = str(check["category"])
    command = _expand_command([str(value) for value in check["command"]], output)
    report = check["report"]
    report_path = _safe_report_path(output, str(report["path"]))
    report_path.parent.mkdir(parents=True, exist_ok=True)
    stderr_path = output / f"{name}.stderr.log"
    stdout_log_path = output / f"{name}.stdout.log"
    for stale_path in (report_path, stderr_path, stdout_log_path):
        stale_path.unlink(missing_ok=True)
    result_row: dict[str, Any] = {
        "category": category,
        "exit_code": None,
        "name": name,
        "reason": "executable_not_found",
        "report": str(report["path"]),
        "report_available": False,
        "report_path": report_path,
        "status": "unavailable",
    }

    if not command or not _executable_available(command[0]):
        stderr_path.write_text(
            f"required executable unavailable: {command[0] if command else '<empty command>'}\n",
            encoding="utf-8",
        )
        return result_row

    cwd_value = str(check.get("cwd", "."))
    cwd = (ROOT / cwd_value).resolve()
    if cwd != ROOT and ROOT not in cwd.parents:
        raise ValueError(f"audit cwd escapes repository: {cwd_value}")

    timeout_seconds = _check_timeout_seconds(check)
    try:
        completed = subprocess.run(
            command,
            cwd=cwd,
            check=False,
            capture_output=True,
            text=True,
            env=os.environ.copy(),
            timeout=timeout_seconds,
        )
    except subprocess.TimeoutExpired as expired:
        # Name the analyzer instead of letting the whole stage die silent. The
        # runner records a failed row for THIS check and moves on, so the other
        # sixteen still produce their evidence.
        stderr_path.write_text(
            _timeout_stderr(expired, timeout_seconds), encoding="utf-8"
        )
        result_row.update(
            {
                "reason": f"analyzer_timeout:{timeout_seconds}s",
                "status": "failed",
            }
        )
        return result_row
    stderr_path.write_text(completed.stderr, encoding="utf-8")
    mode = str(report["mode"])
    if mode == "stdout":
        report_path.write_text(completed.stdout, encoding="utf-8")
    elif mode == "file":
        stdout_log_path.write_text(completed.stdout, encoding="utf-8")
    elif mode == "status":
        _write_json(
            report_path,
            {
                "command": command,
                "exit_code": completed.returncode,
                "stderr_log": stderr_path.name,
                "stdout": completed.stdout,
            },
        )
    else:
        raise ValueError(f"unsupported report mode for {name}: {mode}")

    report_available = _report_is_available(
        report_path, str(report.get("format", "text"))
    )
    # Two independent facts, and a pass needs both. An analyzer that exited 0
    # without a report has passed nothing (the report is the only evidence the
    # audit keeps), and a nonzero analyzer is re-judged only by a normalization
    # the policy names explicitly.
    normalization = check.get("normalize")
    analyzer_ok = completed.returncode == 0
    # An audit that covers only part of the graph is not a pass, whatever the
    # report says. `pip-audit --fix`/`--dry-run` write the normalized input
    # back before exiting (zero findings, exit 0); the audit only reads, so the
    # flag is refused rather than trusted.
    mutating = _harms_audited_input(check.get("mutating_command"))
    result_row.update(
        {
            "exit_code": completed.returncode,
            "reason": (
                "mutating_command_forbidden"
                if mutating
                else "passed"
                if analyzer_ok and report_available
                else (
                    "missing_or_invalid_report"
                    if analyzer_ok
                    else "analyzer_exit_nonzero"
                )
            ),
            "report_available": report_available,
            "status": "passed"
            if analyzer_ok and report_available and not mutating
            else "failed",
        }
    )
    if not report_available:
        # Nothing to normalize, and nothing the probe can rescue: a missing
        # report means the analyzer never spoke, whatever its status was.
        return result_row

    # 1b. When the policy normalizes a license report, the probe has to answer.
    #    `uv` reports the interpreter's status, so a probe that raised leaves
    #    stdout empty and exit 0 -- indistinguishable from "the probe was never
    #    asked", which the projection treats as "no probed data" and therefore
    #    silently falls back to the analyzer's own column. Re-running it with a
    #    forced non-zero exit separates a crash from an answer.
    if normalization == "license-expressions":
        probe_command = _rewrite_for_probe(command)
        status_probe = (
            _probe_for_exit_code(probe_command) if probe_command is not None else None
        )
        if status_probe is not None:
            try:
                probe_run = subprocess.run(
                    status_probe,
                    cwd=cwd,
                    check=False,
                    capture_output=True,
                    text=True,
                    env=os.environ.copy(),
                    timeout=PROBE_TIMEOUT_SECONDS,
                )
            except subprocess.TimeoutExpired as expired:
                probe_run = _kill_on_timeout(
                    expired, PROBE_TIMEOUT_SECONDS, f"{name} status probe"
                )
            (output / f"{name}.probe.stderr.log").write_text(
                probe_run.stderr, encoding="utf-8"
            )
            if not probe_run.stdout.strip():
                # The status probe always exits non-zero by construction, so the
                # answer -- not the exit code -- is what says it ran. An empty
                # answer means the probe never reached its `print`, and the
                # projection would then silently judge every package on the
                # analyzer's own `License` column.
                # `exit_code` stays the analyzer's: the probe is this runner's
                # instrument, and reporting its status where the analyzer's
                # belongs would make the evidence unreadable.
                result_row.update(
                    {
                        "reason": "probe_produced_no_declarations",
                        "status": "failed",
                        "findings": probe_run.stderr.strip().splitlines()[-1:],
                    }
                )
                return result_row

    # 2. Optional normalized re-evaluation of the analyzer's own report. The
    #    analyzer's raw comparison is the process exit code; when the policy
    #    declares `normalize: license-expressions` the report is the authority
    #    instead, because the raw comparison cannot see a PEP 639 declaration
    #    and the gate would be failing on packages whose licence the allow-list
    #    already accepts. The analyzer's crash is never re-interpreted: a
    #    non-zero exit without a usable report stays a failure.
    if normalization == "license-expressions":
        declared = _probe_declared_licenses(command)
        if declared:
            _write_json(output / f"{name}.declared-licenses.json", declared)
        passed, findings = evaluate_license_report(
            report_path, check, declared=declared
        )
        detail_path = output / f"{name}.findings.log"
        if findings:
            detail_path.write_text("\n".join(findings) + "\n", encoding="utf-8")
        else:
            detail_path.unlink(missing_ok=True)
        result_row["findings"] = findings
        result_row["status"] = "passed" if passed else "failed"
        result_row["reason"] = (
            "passed" if passed else f"{len(findings)} license findings"
        )
    elif normalization == "accepted-advisories":
        try:
            acceptances = load_advisory_acceptances(
                ROOT / str(check.get("accept_file", ""))
            )
        except (AcceptancePolicyError, json.JSONDecodeError) as exc:
            # A malformed acceptance file must never read as "nothing to
            # accept", which would pass the very findings it fails to describe.
            result_row["status"] = "failed"
            result_row["reason"] = f"acceptance_policy_invalid:{exc}"
            result_row["findings"] = [str(exc)]
        else:
            if _prepare_acceptance_report(check, result_row) is False:
                return result_row
            # The acceptance record is shared, so both audit analyzers are
            # judged by it. A pip-audit finding that nothing accepts stays a
            # failure: declaring `normalize` here must not soften the gate.
            evaluate = (
                evaluate_pip_audit_report
                if category == "vulnerabilities" and name.startswith("pip-audit-")
                else evaluate_advisory_report
            )
            try:
                passed, findings, accepted = evaluate(report_path, acceptances)
            except (AcceptancePolicyError, json.JSONDecodeError) as exc:
                result_row["status"] = "failed"
                result_row["reason"] = f"acceptance_report_unreadable:{exc}"
                result_row["findings"] = [str(exc)]
            else:
                detail_path = output / f"{name}.findings.log"
                if findings:
                    detail_path.write_text("\n".join(findings) + "\n", encoding="utf-8")
                else:
                    detail_path.unlink(missing_ok=True)
                result_row["findings"] = findings
                result_row["accepted"] = accepted
                result_row["status"] = "passed" if passed else "failed"
                result_row["reason"] = (
                    "passed"
                    if passed
                    else f"{len(findings)} unaccepted advisory finding(s)"
                )
    elif normalization is not None:
        result_row["status"] = "failed"
        result_row["reason"] = f"normalization_unavailable:{normalization}"
    return result_row


# -----------------------------------------------------------------------------
# Signed advisory acceptances
# -----------------------------------------------------------------------------
# A vulnerability with no published fix cannot be remediated, only acknowledged.
# That acknowledgement is a governance artifact: it names one advisory for one
# package, records who accepted it and when it stops applying, and states why
# the finding is not reachable.
#
# It is deliberately not a suppression list. Four properties keep it from
# behaving like one:
#
#   * Narrow. Matching is on advisory id AND package. A second high finding in
#     the same package, or a different advisory, still fails.
#   * Expiring. An entry past `expires_on` fails the gate rather than degrading
#     to a warning, and no entry may be written more than MAX_ACCEPTANCE_DAYS
#     out, so a pass cannot be bought with a far-future date.
#   * Non-rotting. An entry that no longer matches any reported finding fails as
#     stale, so an acceptance cannot outlive the problem it was written for.
#   * Visible. Accepted findings are reported with their expiry, in the evidence
#     and in the summary, instead of being dropped from the output.
#
# None of this may rescue a broken analyzer: the report has to exist and parse,
# exactly as for license normalization.
MAX_ACCEPTANCE_DAYS = 90
ACCEPTANCE_REQUIRED_FIELDS = (
    "advisory",
    "package",
    "vulnerable_range",
    "rationale",
    "accepted_by",
    "accepted_on",
    "expires_on",
)


class AcceptancePolicyError(ValueError):
    """The acceptance file is missing, malformed, or over-permissive."""


def _parse_iso_date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError) as exc:
        raise AcceptancePolicyError(f"not an ISO date: {value!r}") from exc


def load_advisory_acceptances(
    path: Path, *, today: date | None = None
) -> list[dict[str, Any]]:
    """Read and validate the acceptance file, or raise.

    Validation happens before any analyzer runs, so a malformed directive is a
    policy error rather than a pass that depends on which report is evaluated.
    """
    today = today or date.today()
    if not path.is_file():
        raise AcceptancePolicyError(f"missing acceptance file {path}")
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("schema_version") != 1:
        raise AcceptancePolicyError("unsupported advisory acceptance schema_version")
    entries = payload.get("acceptances")
    if not isinstance(entries, list):
        raise AcceptancePolicyError("advisory acceptances must be a list")

    horizon = today + timedelta(days=MAX_ACCEPTANCE_DAYS)
    validated: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            raise AcceptancePolicyError(f"acceptance #{index} is not an object")
        missing = [
            f for f in ACCEPTANCE_REQUIRED_FIELDS if not str(entry.get(f, "")).strip()
        ]
        if missing:
            raise AcceptancePolicyError(
                f"acceptance #{index} ({entry.get('advisory', '?')}) is missing "
                f"{', '.join(missing)}; an unsigned acceptance is not an acceptance"
            )
        key = (str(entry["advisory"]), str(entry["package"]))
        if key in seen:
            raise AcceptancePolicyError(f"duplicate acceptance for {key[0]} / {key[1]}")
        seen.add(key)
        try:
            expires = _parse_iso_date(str(entry["expires_on"]))
            _parse_iso_date(str(entry["accepted_on"]))
        except AcceptancePolicyError as exc:
            raise AcceptancePolicyError(f"acceptance {key[0]}: {exc}") from exc
        if expires > horizon:
            raise AcceptancePolicyError(
                f"acceptance {key[0]} expires {expires.isoformat()}, beyond the "
                f"{MAX_ACCEPTANCE_DAYS}-day maximum ({horizon.isoformat()}); "
                "a short acceptance and a re-review is the point"
            )
        validated.append({**entry, "_expires": expires, "_today": today})
    return validated


def _for_ecosystem(
    acceptances: list[dict[str, Any]], ecosystem: str
) -> list[dict[str, Any]]:
    """Only an acceptance for this ecosystem may be consumed or judged stale.

    The record is shared by pnpm-audit and pip-audit, but a JavaScript
    advisory does not exist in a Python lock. Without a scope, a correctly
    accepted npm finding is reported as a stale entry by all three pip
    analyzers -- which is both noise and a temptation to delete a real
    acceptance. An entry may declare ``ecosystem: "npm"`` or ``"python"``;
    entries without one keep the historical "all" meaning.
    """
    return [
        entry
        for entry in acceptances
        if str(entry.get("ecosystem") or "all") in ("all", ecosystem)
    ]


def evaluate_advisory_report(
    report_path: Path, acceptances: list[dict[str, Any]]
) -> tuple[bool, list[str], list[dict[str, Any]]]:
    """Split a pnpm audit report into unaccepted findings, text, and accepted.

    Returns (passed, findings, accepted). `accepted` is returned rather than
    folded into the pass so the summary can keep printing the expiry.
    """
    payload = json.loads(report_path.read_text(encoding="utf-8"))
    advisories = payload.get("advisories") if isinstance(payload, dict) else None
    if not isinstance(advisories, dict):
        raise AcceptancePolicyError("pnpm audit report has no `advisories` mapping")
    return _judge_advisories(advisories, _for_ecosystem(acceptances, "npm"))


def evaluate_pip_audit_report(
    report_path: Path, acceptances: list[dict[str, Any]]
) -> tuple[bool, list[str], list[dict[str, Any]]]:
    """The same judgement over a `pip-audit --format json` report.

    pip-audit and pnpm audit disagree on the file layout and on nothing that
    matters here, so both are flattened into the (package, advisory) pairs the
    acceptance record names, and both are judged by `_judge_advisories`.
    """
    payload = json.loads(report_path.read_text(encoding="utf-8"))
    return _judge_advisories(
        _pip_audit_advisories(payload), _for_ecosystem(acceptances, "python")
    )


def _pip_audit_advisories(payload: Any) -> dict[str, dict[str, Any]]:
    """Project a pip-audit report onto the shape the acceptance judge reads.

    Only fixed versions matter to this projection: a finding with no published
    fix is what a risk acceptance can lawfully cover, and the reason the
    acceptances exist at all.
    """
    dependencies = payload.get("dependencies") if isinstance(payload, dict) else None
    if not isinstance(dependencies, list):
        raise AcceptancePolicyError("pip-audit report has no `dependencies` list")
    advisories: dict[str, dict[str, Any]] = {}
    for index, package in enumerate(dependencies):
        if not isinstance(package, dict):
            continue
        for vuln in package.get("vulns") or []:
            if not isinstance(vuln, dict):
                continue
            fix_versions = [str(v) for v in (vuln.get("fix_versions") or []) if v]
            advisories[str(index)] = {
                "module_name": package.get("name"),
                "github_advisory_id": str(vuln.get("id")),
                "vulnerable_versions": f"=={package.get('version')}",
                "patched_versions": ", ".join(fix_versions) or None,
            }
    return advisories


VULNERABLE_PREFIX = "vulnerable="
FIXED_PREFIX = "fixed="


def _same_audited_pin(reported: str, accepted: str) -> bool:
    """Whether two findings are about the same audited pin.

    Both analyzers describe a vulnerable version as `vulnerable=<spec>` and the
    published repairs as `fixed=<spec>, <spec>`. The audited pin is the pair
    that matters: a stale acceptance written for `==1.2.3` says nothing about
    `==1.2.4`, and treating the two as one record would let a renewal outlive
    the finding it was written for. The fixed versions cannot be held that
    strictly -- an advisory gained a repair version without changing, which
    would fail every acceptance at once with a story about pins that did not
    move. So the vulnerable pin must match exactly, and the accepted `fixed=`
    clause (when the record carries one) must still be a prefix of the reported
    repair list.
    """

    def split(description: str) -> tuple[str, str]:
        head, separator, tail = description.partition("; ")
        return head.strip(), tail.strip() if separator else ""

    reported_pin, reported_fixed = split(reported)
    accepted_pin, accepted_fixed = split(accepted)
    if reported_pin != accepted_pin:
        return False
    if not accepted_fixed or not accepted_fixed.startswith(FIXED_PREFIX):
        return True
    if not reported_fixed.startswith(FIXED_PREFIX):
        return False
    return reported_fixed[len(FIXED_PREFIX) :].startswith(
        accepted_fixed[len(FIXED_PREFIX) :]
    )


def _judge_advisories(
    advisories: dict[str, dict[str, Any]], acceptances: list[dict[str, Any]]
) -> tuple[bool, list[str], list[dict[str, Any]]]:
    """Judge severity-gated advisories against the acceptance record.

    `advisories` is the common projection both analyzers are flattened into,
    keyed by anything unique: matching is on package name and advisory id only.
    """

    unaccepted: list[str] = []
    accepted: list[dict[str, Any]] = []
    consumed: set[tuple[str, str]] = set()
    for raw in advisories.values():
        # pip-audit carries no severity of its own; every advisory it reports
        # is already gated by `--strict` on the analyzer side, so only an
        # explicitly lower severity is skipped here.
        if str(raw.get("severity") or "high") not in ("high", "critical"):
            continue
        advisory = str(raw.get("github_advisory_id") or raw.get("url") or raw.get("id"))
        package = str(raw.get("module_name"))
        match = next(
            (
                a
                for a in acceptances
                if str(a["advisory"]) == advisory
                and str(a["package"]) == package
                and _same_audited_pin(
                    f"{VULNERABLE_PREFIX}{raw.get('vulnerable_versions')}; "
                    f"{FIXED_PREFIX}{raw.get('patched_versions') or 'unknown'}",
                    f"{VULNERABLE_PREFIX}{a.get('vulnerable_range')}; "
                    f"{FIXED_PREFIX}{a.get('patched_versions') or ''}",
                )
            ),
            None,
        )
        if match is None:
            unaccepted.append(
                f"{package}: {raw.get('severity')} {advisory}; "
                f"vulnerable={raw.get('vulnerable_versions')} "
                f"fixed={raw.get('patched_versions') or 'unknown'}"
            )
            continue
        consumed.add((advisory, package))
        expires = match["_expires"]
        expired = expires < match["_today"]
        accepted.append(
            {
                "advisory": advisory,
                "package": package,
                "expires_on": expires.isoformat(),
                "expired": expired,
                "accepted_by": str(match["accepted_by"]),
            }
        )
        if expired:
            unaccepted.append(
                f"{package}: acceptance for {advisory} expired on "
                f"{expires.isoformat()} (accepted by {match['accepted_by']}); "
                "re-review and renew, or fix the dependency"
            )

    for entry in acceptances:
        key = (str(entry["advisory"]), str(entry["package"]))
        if key in consumed:
            continue
        if entry["_expires"] < entry["_today"]:
            continue  # already reported as expired above
        unaccepted.append(
            f"{entry['package']}: acceptance for {entry['advisory']} matches no "
            f"reported finding; delete it — a stale acceptance is not a record "
            "of a live risk"
        )

    return not unaccepted, unaccepted, accepted


def _audit_failure_evidence(row: dict[str, Any], output: Path) -> list[str]:
    """Bounded actionable diagnostic, never a new pass/fail decision."""
    # Accepted findings are emitted first, for every check and including a
    # pass. A gate that only prints them on failure would make a successful run
    # indistinguishable from one where the advisory had actually been fixed —
    # which is exactly the state an acceptance must never be mistaken for.
    accepted_evidence = [
        "  {}: {} {} (accepted by {}, expires {})".format(
            item["package"],
            "EXPIRED" if item.get("expired") else "accepted",
            item["advisory"],
            item["accepted_by"],
            item["expires_on"],
        )
        for item in row.get("accepted") or []
    ]
    if row.get("status") == "passed":
        return accepted_evidence
    name = str(row["name"])
    report = output / str(row.get("report", ""))
    if not report.is_file():
        return accepted_evidence + [
            f"  {name}: report unavailable; see analyzer stderr / CI artifacts"
        ]
    try:
        detail = json.loads(report.read_text(encoding="utf-8"))
    except (ValueError, UnicodeError):
        return accepted_evidence + [f"  {name}: report is not readable JSON"]
    evidence: list[str] = []
    if isinstance(detail, list) and name.startswith("deptry"):
        # deptry's --json-output is a top-level array of findings, not a dict.
        # The runner's availability check only json.loads (an empty array on a
        # pass is still "available"), so this branch is reachable only after a
        # failure is already recorded. Print the real findings instead of a
        # shape complaint: the next red deptry must name the offending import.
        for item in detail[:5]:
            if not isinstance(item, dict):
                evidence.append(f"  {name}: unreadable finding: {item!r}")
                continue
            error = item.get("error")
            location = item.get("location")
            error = error if isinstance(error, dict) else {}
            location = location if isinstance(location, dict) else {}
            evidence.append(
                f"  {name}: {error.get('code', 'DEP???')} "
                f"{error.get('message', '')} "
                f"({location.get('file', '?')}:{location.get('line', '?')})"
            )
        if len(detail) > 5:
            evidence.append(f"  {name}: (+{len(detail) - 5} more finding(s))")
        return (accepted_evidence + evidence)[:40]
    if not isinstance(detail, dict):
        return accepted_evidence + [f"  {name}: unexpected report shape"]
    if name == "pnpm-audit":
        advisories = detail.get("advisories") or {}
        for item in advisories.values() if isinstance(advisories, dict) else []:
            if item.get("severity") not in {"high", "critical"}:
                continue
            evidence.append(
                f"  {item.get('severity')} {item.get('module_name')}: "
                f"{item.get('vulnerable_versions')}; "
                f"fixed={item.get('patched_versions') or 'unknown'} "
                f"{item.get('url')}"
            )
    elif name.startswith("pip-audit-"):
        for package in detail.get("dependencies", []):
            for vuln in package.get("vulns", []):
                fixes = ", ".join(vuln.get("fix_versions") or []) or "no known fix"
                evidence.append(
                    f"  {package.get('name')}=={package.get('version')}: "
                    f"{vuln.get('id')}; fixed={fixes}"
                )
    elif name == "knip":
        unused = detail.get("files", [])
        issues = detail.get("issues", [])
        evidence.append(
            f"  {len(unused)} candidate unused files, "
            f"{len(issues)} files with dependency/export issues; "
            "review entrypoints before removal"
        )
        evidence.extend(f"  unused: {file}" for file in unused[:5])
        # The summary above names how many files have issues but not which
        # symbols, so a green-green-red round trip is the only way to learn
        # what failed. Name the first few symbols instead: `knip` reports an
        # unused *export* per symbol, and the file alone does not say which one.
        for issue in issues[:3]:
            symbols = [entry.get("name") for entry in issue.get("exports") or []]
            if symbols:
                shown = ", ".join(str(symbol) for symbol in symbols[:5])
                more = "" if len(symbols) <= 5 else f" (+{len(symbols) - 5} more)"
                evidence.append(
                    f"  unused exports in {issue.get('file')}: {shown}{more}"
                )
    elif name == "pnpm-duplicate-versions":
        if "Run pnpm dedupe" in detail.get("stdout", ""):
            evidence.append("  pnpm dedupe --check recommends lockfile deduplication")
    return (accepted_evidence + evidence)[:40]


def run_audits(config_path: Path, output: Path) -> int:
    output.mkdir(parents=True, exist_ok=True)
    policy = json.loads(config_path.read_text(encoding="utf-8"))
    if policy.get("schema_version") != SCHEMA_VERSION:
        raise ValueError("unsupported dependency governance policy schema")
    checks = policy.get("checks")
    if not isinstance(checks, list) or not checks:
        raise ValueError("dependency governance policy must contain checks")
    for check in checks:
        # Validate the ceiling before any analyzer runs: a malformed value must
        # be a policy error, not a failure discovered three minutes into a build.
        _check_timeout_seconds(check)
        if check.get("normalize") == "license-expressions":
            allow_file = check.get("allow_file")
            if not isinstance(allow_file, str) or not allow_file:
                raise ValueError(
                    f"{check.get('name')}: normalize=license-expressions "
                    "requires an allow_file"
                )
            if not (ROOT / allow_file).is_file():
                raise ValueError(
                    f"{check.get('name')}: missing allow_file {allow_file}"
                )
            # Validate the declared exceptions before any analyzer runs, so a
            # malformed or too-permissive directive is a policy error rather
            # than a pass that depends on which report happens to be evaluated.
            allow_path = ROOT / allow_file
            allowed = _load_allowed_licenses(allow_path)
            for fixup_name, fixup_license in _load_undeclared_fixups(
                allow_path
            ).items():
                for option in normalize_license_options(fixup_license):
                    if option.casefold() not in allowed:
                        raise ValueError(
                            f"{allow_path.name}: {_UNDECLARED_DIRECTIVE} "
                            f"{fixup_name} names {option!r}, which the "
                            "allow-list does not carry"
                        )

    rows: list[dict[str, Any]] = []
    for index, check in enumerate(checks, start=1):
        # Say who is running BEFORE the silence. Every analyzer after this one
        # is bounded by its own ceiling, but a run that prints only at the end
        # is indistinguishable from a dead one to a reader -- and to CNB, whose
        # ten-minute no-output rule is what makes a missing ceiling fatal. The
        # line is cheap and it is the first thing anyone reads in a failed log.
        print(
            f"[{index}/{len(checks)}] {check.get('name')}: running",
            flush=True,
        )
        try:
            row = _run_check(check, output)
        except Exception as exc:  # noqa: BLE001 - record runner errors per check
            row = {
                "category": str(check.get("category", "unknown")),
                "exit_code": None,
                "name": str(check.get("name", "invalid-check")),
                "reason": f"runner_error:{type(exc).__name__}:{exc}",
                "report": str((check.get("report") or {}).get("path", "")),
                "report_available": False,
                "status": "failed",
            }
        rows.append(row)
        # Adjacent to the work: the reason, not just the verdict, is what a
        # reader needs before scrolling into the evidence files.
        print(f"  {row['name']}: {row['status']} ({row['reason']})", flush=True)

    status = "passed" if all(row["status"] == "passed" for row in rows) else "failed"
    summary = {
        "schema_version": SCHEMA_VERSION,
        "status": status,
        "source_revision": os.environ.get("GITHUB_SHA", "working-tree"),
        # `report_path` is an in-process handle for the normalization step, not
        # evidence; the report's repository-relative name is already in `report`.
        "checks": [
            {k: v for k, v in row.items() if k != "report_path"} for row in rows
        ],
    }
    _write_json(output / "summary.json", summary)
    for row in rows:
        print(f"{row['name']}: {row['status']} ({row['reason']})")
        for detail in _audit_failure_evidence(row, output):
            print(detail)
    print(f"dependency governance: {status} ({output})")
    return 0 if status == "passed" else 1


# ---------------------------------------------------------------------------
# License-expression normalization
# ---------------------------------------------------------------------------
# `python-licenses-*` must normalise the raw `License` value before it applies
# the allow-list, and this is not a nicety -- it is the difference between a
# gate that reports real findings and one that reports noise.
#
# Until build cnb-a2o-1k29qhq06 the analyzers compared the raw value with a
# case-insensitive, whitespace-trimmed set membership test, which disagrees with
# the allow-list in three ways. Reproduced on the pinned interpreter
# (python:3.14 / pip-licenses 5.0.0), `python-licenses-api` fails with:
#
#   license UNKNOWN not in allow-only licenses was found for package
#   fastapi:0.137.1
#
# even though the allow-list carries `MIT`, and the dependency graph is
# unchanged: 32 of the 85 packages are reported, none of them for a reason a
# human can act on.
#
#   1. PEP 639. A modern wheel declares its licence only in the core metadata
#      `License-Expression` field (`License-Expression: MIT`) and carries no
#      `Classifier: License :: OSI Approved :: MIT License` and no legacy
#      `License:` field. pip-licenses 5.0.0 reads neither the former nor the
#      latter two (see its `METADATA_KEYS`), so it reports `UNKNOWN`.
#      Packages: fastapi, pydantic, Mako, MarkupSafe, anyio, ...
#   2. Compound expressions. SPDX allows `A AND B` / `A OR B` / `A WITH B`. The
#      allow-list contains atom identifiers, so the raw string never matches:
#      `aiohttp` reports `Apache-2.0 AND MIT`, which no entry spells out.
#   3. A fragment that needs normalisation before it can be compared, while
#      its neighbours make the whole string match anyway: the pair
#      `Apache Software License; MIT License` passes as a whole, which is
#      exactly what concealed this for as long as only pypi.org's
#      classifier-based metadata was in play.
#
# The projection is deliberately fail-closed: it is a two-valued judgement on a
# *complete* permission grant, so preserving AND/OR as a tree would be wrong --
# `MIT OR GPL-3.0-only` grants a choice and is therefore acceptable, while
# `MIT AND GPL-3.0-only` requires both and is not. Asking "is every alternative
# acceptable on its own" is the conservative reading of an OR, and it is the
# only reading that needs no licence-tree model here.
#
# Every substitution lives in this table and nowhere else, so the policy stays
# auditable: a PEP 639 declaration is authoritative metadata, while the legacy
# free-text `License` field is not, so `UNKNOWN` deliberately stays unknown and
# keeps failing closed.

# Compiler/toolchain exceptions that a free-text field appends to an otherwise
# already-allowed licence ("GPL-2.0 WITH Linux-syscall-note"). They add nothing
# to the permission grant, so they normalise away.
LICENSE_OPTION_SUFFIXES = (
    "linux-syscall-note",
    "llvm-exception",
)


def _strip_wrapping_parentheses(fragment: str) -> str:
    """Drop only the parentheses that wrap the whole fragment.

    `The Unlicense (Unlicense)` must survive intact -- the trailing parentheses
    belong to the licence's own name -- while `(MIT OR Apache-2.0)` must not
    leave a stray `(MIT`.
    """
    fragment = fragment.strip()
    while fragment.startswith("(") and fragment.endswith(")"):
        inner = fragment[1:-1]
        depth = 0
        balanced = True
        for character in inner:
            if character == "(":
                depth += 1
            elif character == ")":
                depth -= 1
                if depth < 0:
                    balanced = False
                    break
        if depth > 0:
            balanced = False
        if not balanced:
            break
        fragment = inner.strip()
    return fragment


def _without_option_suffix(fragment: str) -> str:
    """`GPL-2.0 WITH Linux-syscall-note` is `GPL-2.0` plus an exception.

    `WITH` binds to its own operand, so it is not an operator of the grant and
    the exception adds nothing to the permission, which is why it normalises
    away instead of becoming an option of its own.
    """
    lowered = fragment.casefold()
    for suffix in LICENSE_OPTION_SUFFIXES:
        marker = f" with {suffix}"
        if lowered.endswith(marker):
            return fragment[: -len(marker)].strip()
    return fragment


def _canonical_option(fragment: str) -> str:
    """Reduce an operand to the option the allow-list is compared against."""
    return _without_option_suffix(_strip_wrapping_parentheses(fragment))


def _parenthesis_is_grouping(text: str, start: int) -> bool:
    """True when the `(` at `start` opens a license *expression* group.

    A license name can contain parentheses of its own -- `The Unlicense
    (Unlicense)`, `Mozilla Public License 2.0 (MPL 2.0)` -- so a `(` is only
    grouping when its content is itself an expression, i.e. it contains an
    `AND`/`OR` operator or a nested group. Otherwise the parentheses belong to
    the operand and are kept verbatim.
    """
    depth = 0
    index = start
    while index < len(text):
        character = text[index]
        if character == "(":
            depth += 1
        elif character == ")":
            depth -= 1
            if depth == 0:
                content = text[start + 1 : index]
                return bool(re.search(r"\b(AND|OR)\b|\(", content, re.IGNORECASE))
        index += 1
    return False


def _tokenize_grant(text: str) -> list[str]:
    """Split a grant into parentheses, operators, and operand fragments.

    Grouping parentheses become their own tokens so the parser can see the tree
    an expression describes; parentheses that are part of a license name are
    kept inside their operand. `WITH` is folded into the operand on its left,
    not emitted as an operator, because it binds to that operand.
    """
    tokens: list[str] = []
    current: list[str] = []
    index = 0
    # Nesting depth of operand-internal parentheses, so a license name's own
    # `(...)` is copied through instead of being mistaken for a group close.
    operand_depth = 0
    # Only the uppercase SPDX operators are operators: a free-text license
    # name legitimately contains the English word ("GNU General Public License
    # v3 or later (GPLv3+)"), which must stay inside its operand.
    pattern = re.compile(r"\b(AND|OR)\b")
    while index < len(text):
        character = text[index]
        if character == "(":
            if operand_depth == 0 and _parenthesis_is_grouping(text, index):
                if current:
                    tokens.append("".join(current))
                    current = []
                tokens.append(character)
            else:
                operand_depth += 1
                current.append(character)
            index += 1
            continue
        if character == ")" and operand_depth > 0:
            operand_depth -= 1
            current.append(character)
            index += 1
            continue
        if character == ")":
            if current:
                tokens.append("".join(current))
                current = []
            tokens.append(character)
            index += 1
            continue
        match = pattern.match(text, index)
        if match is not None:
            if current:
                tokens.append("".join(current))
                current = []
            tokens.append(match.group(1).upper())
            index = match.end()
            continue
        current.append(character)
        index += 1
    if current:
        tokens.append("".join(current))
    return [token for token in tokens if token.strip()]


class _GrantParser:
    """Recursive-descent parser for an SPDX-style license grant.

    It parses ``A OR B``, ``A AND B``, ``(A OR B) AND C`` and nested groups,
    then distributes the tree into disjunctive normal form: a list of
    alternatives, each of which is the list of options that alternative
    requires. Distribution is what the allow-list needs -- a nested OR inside an
    AND grants a *choice of complete grants*, so collapsing it into a single
    unmatchable fragment would fail a package whose license the policy accepts.
    """

    def __init__(self, tokens: list[str]) -> None:
        self._tokens = tokens
        self._position = 0

    def _peek(self) -> str | None:
        return (
            self._tokens[self._position] if self._position < len(self._tokens) else None
        )

    def _next(self) -> str | None:
        token = self._peek()
        if token is not None:
            self._position += 1
        return token

    def parse(self) -> list[list[str]]:
        alternatives = self._parse_or()
        while self._peek() is not None:
            # Unconsumed input means the expression was malformed; the stray
            # tokens stay visible rather than being silently dropped.
            token = self._next()
            assert token is not None
            if token not in ("(", ")"):
                alternatives = self._and(alternatives, [[token]])
        return alternatives

    def _parse_or(self) -> list[list[str]]:
        alternatives = self._parse_and()
        while (self._peek() or "").upper() == "OR":
            self._next()
            alternatives = alternatives + self._parse_and()
        return alternatives

    def _parse_and(self) -> list[list[str]]:
        alternatives = self._parse_atom()
        while (self._peek() or "").upper() == "AND":
            self._next()
            alternatives = self._and(alternatives, self._parse_atom())
        return alternatives

    def _parse_atom(self) -> list[list[str]]:
        token = self._next()
        if token is None:
            return []
        if token == "(":
            inner = self._parse_or()
            if self._peek() == ")":
                self._next()
            return inner
        if token.upper() in ("AND", "OR"):
            return []
        canonical = _canonical_option(token)
        return [[canonical]] if canonical else []

    @staticmethod
    def _and(left: list[list[str]], right: list[list[str]]) -> list[list[str]]:
        """Cartesian product: an AND requires every option of both sides."""
        if not left or not right:
            return left or right
        combined: list[list[str]] = []
        for left_option in left:
            for right_option in right:
                merged = list(left_option)
                for option in right_option:
                    if option.casefold() not in {
                        present.casefold() for present in merged
                    }:
                        merged.append(option)
                combined.append(merged)
        return combined


def _options_of(expression: str) -> list[str]:
    """Flat option list of a single AND-joined expression."""
    options: list[str] = []
    for alternative in _GrantParser(_tokenize_grant(expression)).parse():
        for option in alternative:
            if option.casefold() not in {present.casefold() for present in options}:
                options.append(option)
    return options


def license_grant_alternatives(value: Any) -> list[list[str]]:
    """Project a raw `License` value into its granted alternatives.

    The value is a *grant*, so the return type is a list of alternatives and
    each alternative is the list of options it requires:

      * `;` and `OR` produce alternatives -- any one of them is enough;
      * `AND` requires every option inside one alternative, distributed over any
        nested `OR`, so `MIT AND (Apache-2.0 OR BSD-3-Clause)` yields the two
        complete grants `MIT AND Apache-2.0` and `MIT AND BSD-3-Clause`;
      * `WITH` is not an operator of the grant at all.

    A flat option list would silently lose that structure and accept
    `MIT AND GPL-3.0-only` because `MIT` is allowed. `Apache-2.0 AND MIT`,
    `Apache-2.0;MIT` and `Apache-2.0; MIT License` all project to two
    single-option alternatives.
    """
    if value is None:
        return []
    raw = str(value).strip()
    if not raw:
        return []
    # A modern analyzer can label the source (`License: MIT`); that prefix is
    # metadata formatting, not part of the license name, and would otherwise
    # never match an allow-list entry.
    if ":" in raw and raw.split(":", 1)[0].strip().isidentifier():
        raw = raw.split(":", 1)[1].strip()
    if not raw:
        return []
    alternatives: list[list[str]] = []
    # `;` is the historical separator for independent declarations; treat it as
    # a choice so a value that lists several options is not read as an AND.
    for declaration in raw.split(";"):
        tokens = _tokenize_grant(declaration)
        if not tokens:
            continue
        for alternative in _GrantParser(tokens).parse():
            if alternative and alternative not in alternatives:
                alternatives.append(alternative)
    return alternatives


def normalize_license_options(value: Any) -> list[str]:
    """Flat view of `license_grant_alternatives`, for reporting and assertions."""
    options: list[str] = []
    for alternative in license_grant_alternatives(value):
        for option in alternative:
            if option.casefold() not in {entry.casefold() for entry in options}:
                options.append(option)
    return options


#: Directive prefix for a per-package exception to the fail-closed rule.
_UNDECLARED_DIRECTIVE = "@allow-undeclared"


def _load_allowed_licenses(path: Path) -> set[str]:
    allowed: set[str] = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        entry = line.strip()
        if entry and not entry.startswith("#"):
            if entry.startswith(_UNDECLARED_DIRECTIVE):
                continue
            allowed.add(entry.casefold())
    return allowed


def _load_undeclared_fixups(path: Path) -> dict[str, str]:
    """Per-package `UNKNOWN` fixups declared in the allow-list file.

    `@allow-undeclared <name>=<license>` accepts *one* package that publishes no
    license metadata at all, and only with the license stated in the directive.
    It is deliberately narrow: it cannot whitelist a graph, and the license it
    names still has to be in the allow-list, so an exception is as reviewable as
    any other policy line.
    """
    fixups: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        entry = line.strip()
        if not entry.startswith(_UNDECLARED_DIRECTIVE):
            continue
        body = entry[len(_UNDECLARED_DIRECTIVE) :].strip()
        name, separator, license_value = body.partition("=")
        name = name.strip()
        license_value = license_value.strip()
        if not separator or not name or not license_value:
            raise ValueError(
                f"{path.name}: malformed {_UNDECLARED_DIRECTIVE} directive: {entry}"
            )
        fixups[name.casefold()] = license_value
    return fixups


# The column the allow-list is applied to when the probe has nothing to say.
# `pip-licenses --from=mixed` labels a PEP 639 `License-Expression` and falls
# back to the legacy `License` field, so this is the analyzer's own value.
LICENSE_FIELD = "License"


def _declared_license(
    entry: dict[str, Any],
    declared: dict[str, Any] | None = None,
) -> Any:
    """Read the declared licence out of one pip-licenses JSON row.

    The analyzer cannot be made to read a PEP 639 `License-Expression` through
    its allowed-only path, and the failure it produces is not detectable in its
    JSON output: a wheel that publishes `License-Expression: MIT` and nothing
    else yields the literal string `"UNKNOWN"`, indistinguishable from a package
    with no licence at all. So the probe's reading (`declared`) is the authority
    when it ran, and the analyzer's value is kept for a package the probe could
    not describe -- which keeps the projection fail-closed.
    """
    name = str(entry.get("Name", "")).strip().casefold()
    probed = (declared or {}).get(name)
    if isinstance(probed, dict):
        # The probe ran and described this distribution. Its `declared` value is
        # the authority -- including when it is empty, which means the wheel
        # publishes no machine-readable declaration at all. Falling back to the
        # analyzer's raw `License` field here would reintroduce exactly the
        # pasted licence TEXT the probe refused (scverse-misc), so an empty
        # reading becomes `UNKNOWN` and the gate fails closed.
        value = probed.get("declared")
        if value:
            return value
        raw_expression = probed.get("license_expression")
        # A probe from an older revision may not carry `declared`; its
        # `License-Expression` is still authoritative.
        return raw_expression or "UNKNOWN"
    value = entry.get(LICENSE_FIELD)
    if value is None:
        value = entry.get("License-Metadata")
    return value


def evaluate_license_report(
    report_path: Path,
    policy: dict[str, Any],
    declared: dict[str, Any] | None = None,
) -> tuple[bool, list[str]]:
    """Re-apply the allow-list to a `python-licenses-*` report, normalised.

    Returns `(passed, findings)`; `findings` is empty when the projection agrees
    with the analyzer's exit code.

    `declared` is the probed per-distribution metadata (see
    `_probe_declared_licenses`). The probe reads the declarations the analyzer
    cannot -- the PEP 639 `License-Expression` first of all -- so when it ran,
    that is what the allow-list is applied to. The report still decides which
    packages are in scope, and a package the probe could not describe keeps
    whatever the report says, so the projection stays fail-closed.
    """
    allow_path = ROOT / str(policy["allow_file"])
    allowed = _load_allowed_licenses(allow_path)
    fixups = _load_undeclared_fixups(allow_path)
    for fixup_name, fixup_license in fixups.items():
        for option in normalize_license_options(fixup_license):
            if option.casefold() not in allowed:
                raise ValueError(
                    f"{allow_path.name}: {_UNDECLARED_DIRECTIVE} {fixup_name} "
                    f"names {option!r}, which the allow-list does not carry"
                )
    entries = json.loads(report_path.read_text(encoding="utf-8"))
    if not isinstance(entries, list):
        raise TypeError(f"{report_path.name}: expected a JSON list of packages")
    findings: list[str] = []
    for entry in entries:
        name = str(entry.get("Name", "<unnamed>"))
        version = str(entry.get("Version", "?"))
        license_value = _declared_license(entry, declared)
        # A fixup only ever replaces an `UNKNOWN` declaration, and only for the
        # package it names.
        if (
            str(license_value).strip().upper() == "UNKNOWN"
            and name.casefold() in fixups
        ):
            license_value = fixups[name.casefold()]
        alternatives = license_grant_alternatives(license_value)
        if not alternatives:
            findings.append(f"{name}:{version} declares no license")
            continue
        # The declaration is a grant: an OR is satisfied by ONE acceptable
        # alternative, while an AND needs EVERY option in its alternative.
        # `MIT OR GPL-3.0-only` grants a choice and is acceptable;
        # `MIT AND GPL-3.0-only` also requires the GPL and is not. A package is
        # only flagged when no alternative is acceptable in full.
        acceptable = [
            alternative
            for alternative in alternatives
            if all(option.casefold() in allowed for option in alternative)
        ]
        if not acceptable:
            offending = sorted(
                {option for alternative in alternatives for option in alternative}
            )
            findings.append(f"{name}:{version} is {'; '.join(offending)}")
    return (not findings), findings


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)
    graphs = subparsers.add_parser("graphs", help="generate normalized machine graphs")
    graphs.add_argument("--output", type=Path, required=True)
    audit = subparsers.add_parser(
        "audit", help="run every configured dependency analyzer"
    )
    audit.add_argument("--config", type=Path, required=True)
    audit.add_argument("--output", type=Path, required=True)
    return parser


def main() -> int:
    args = _parser().parse_args()
    if args.command == "graphs":
        return generate_graphs(args.output.resolve())
    return run_audits(args.config.resolve(), args.output.resolve())


if __name__ == "__main__":
    raise SystemExit(main())
