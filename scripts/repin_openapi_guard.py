#!/usr/bin/env python3
"""Re-pin one OpenAPI guard's literals to the artifacts it guards.

This is the mechanical half of the documented "re-pin in the same commit as the
artifact, with a reason" rule. It reads the guard's own ``failures()`` output --
the guard is the only authority on how each fixed point is derived -- and rewrites
the matching literals in the guard's source.

Usage:
    python3 scripts/repin_openapi_guard.py check_openapi_required_fields [--write]

Without ``--write`` it prints the replacements it would make.
"""

from __future__ import annotations

import ast
import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"

_DIGEST_PAIR = re.compile(r"pins ([0-9a-f]{64}) but .*?derives ([0-9a-f]{64})")
_CONST_PINS = re.compile(r"(_[A-Z][A-Z0-9_]*) pins (\d+)")


def _load(module_name: str):
    path = SCRIPTS / f"{module_name}.py"
    spec = importlib.util.spec_from_file_location(module_name, path)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module, path


def _numeric_assignments(source: str) -> dict[str, int]:
    """Module-level ``NAME = <int>`` bindings, parsed rather than grepped."""
    out: dict[str, int] = {}
    for node in ast.parse(source).body:
        target = value = None
        if isinstance(node, ast.Assign) and len(node.targets) == 1:
            target, value = node.targets[0], node.value
        elif isinstance(node, ast.AnnAssign) and node.value is not None:
            target, value = node.target, node.value
        if (
            isinstance(target, ast.Name)
            and isinstance(value, ast.Constant)
            and isinstance(value.value, int)
            and not isinstance(value.value, bool)
        ):
            out[target.id] = value.value
    return out


def plan(module_name: str) -> list[tuple[str, str, str]]:
    """Return (constant, old, new) replacements the guard's failures imply."""
    module, path = _load(module_name)
    source = path.read_text(encoding="utf-8")
    numbers = _numeric_assignments(source)
    out: list[tuple[str, str, str]] = []

    for message in module.failures():
        # Digests are quoted in full on both sides; the new one is the truth.
        for old, new in _DIGEST_PAIR.findall(message):
            if old != new and old in source:
                out.append(("<digest>", old, new))
        # "is <new>, _CONST pins <old>" -- the count on the left is the artifact.
        for const, old in _CONST_PINS.findall(message):
            observed = re.findall(r"\bis (\d+)", message)
            if not observed or const not in numbers:
                continue
            new = observed[-1]
            if old == new:
                continue
            out.append((const, old, new))

    # De-duplicate while keeping order.
    seen: set[tuple[str, str, str]] = set()
    unique = []
    for item in out:
        if item not in seen:
            seen.add(item)
            unique.append(item)
    return unique


def apply(module_name: str, *, write: bool) -> int:
    _module, path = _load(module_name)
    replacements = plan(module_name)
    source = path.read_text(encoding="utf-8")
    applied = 0
    for const, old, new in replacements:
        if const == "<digest>":
            source = source.replace(old, new)
            applied += 1
            continue
        # Only rewrite the declaration, never a call site.
        pattern = re.compile(rf"^({const}\s*(?::[^=\n]+)?=\s*){re.escape(old)}\b", re.MULTILINE)
        source, count = pattern.subn(rf"\g<1>{new}", source, count=1)
        applied += count

    print(f"{module_name}: {applied} literal(s) {'rewritten' if write else 'to rewrite'}")
    for const, old, new in replacements:
        label = old if const == "<digest>" else f"{const}={old}"
        shown = new if const == "<digest>" else f"{const}={new}"
        print(f"  {label[:24]}... -> {shown[:24]}...")
    if write and applied:
        path.write_text(source)
        print("  written; re-run the guard and its self-tests.")
    return applied


def main(argv: list[str]) -> int:
    names = [a for a in argv[1:] if not a.startswith("--")]
    write = "--write" in argv
    if not names:
        print(__doc__)
        return 2
    remaining = 0
    for name in names:
        remaining += apply(name, write=write)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
