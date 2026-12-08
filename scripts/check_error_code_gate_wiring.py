#!/usr/bin/env python3
"""Keep the published error-code guards wired into a gate that actually runs.

``check_api_error_code_vocabulary.py`` (#179) and ``check_error_code_catalog.py``
(#136) were both wired into ``check-contract.sh``, reached through the frontend
gate's ``check:contract``. The catalog guard's own ``--self-test`` must also be
consumed by the contracts layer: its plain call reads committed bytes but never
proves the planted drifts still land, so a no-op ``_mutate_source`` plant leaves
every assertion green. No CI caller may set ``SOYMUTDB_CI_SKIP_CONTRACT``
(``test_ci_job_contracts.py`` forbids the name outright), so that gate is not
skipped in CI -- but it re-exports the backend with the API 3.15 venv, and every
verify stage is skipped while the org CPU-quota pre-freeze fails. The contracts
smoke layer -- the layer that runs on a clean checkout with no venv -- invoked
neither guard, and no assertion named them. The catalog guard's own
``--self-test`` was never wired at all: ``check-contract.sh`` runs only its
plain form. So a coordinated rename of a public ``error.code`` in the source
plus both generated artifacts left the whole collected layer green while the
vocabulary guard went red on its own, and a plant that landed no bytes left the
catalog guard's self-test red on its own but the layer still green.

This guard pins the other half of the contract: both error-code checks must be
invoked as standalone ``|| rc=$?`` calls in ``smoke_contracts()``, and both
guards' ``--self-test`` calls must be wired too -- a plain call alone can be
green while its decisive ablation plants never run. It reads committed bytes
only; ``--self-test`` plants each ablation on a copy of the tree and asserts
the check reports it by name, so weakening the guard cannot make it pass
vacuously.

The decisive negative is a *differential* probe, not a bare exit status: a
clean copy must print ``OK`` and exit 0, and only then may the co-renamed copy
be judged red -- with named ``FAIL:`` diagnostics and no traceback. A copied
tree that omits a file the vocabulary guard reads (``export_contract.py`` was
the first one) would otherwise crash on the clean copy too and be mistaken for
a caught co-rename.

Usage:
    python3 scripts/check_error_code_gate_wiring.py [--self-test]
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]

VOCAB = "scripts/check_api_error_code_vocabulary.py"
CATALOG = "scripts/check_error_code_catalog.py"
EXCEPTIONS = Path("apps/api/app/core/exceptions.py")
CATALOG_JSON = Path("packages/api-client/error-codes.json")
OPENAPI = Path("packages/api-client/openapi.json")
GOLDEN = Path("packages/api-client/error-codes.golden.json")
GENERATOR = Path("packages/api-client/scripts/generate-api-client.sh")
EXPORT = Path("packages/api-client/scripts/export_contract.py")
CONTRACT_SH = Path("packages/api-client/scripts/check-contract.sh")

# A standalone call must be a bare statement ending in `|| rc=$?`: a piped,
# chained, backgrounded or commented-out invocation lets the layer stay green
# while the guard's failure is swallowed.
WIRES = (VOCAB, CATALOG)
WIRE_RE = {
    rel: re.compile(
        r'^[ \t]*"\$\{PYTHON_BIN\}"[ \t]+' + re.escape(rel) + r'[ \t]*\|\|[ \t]*rc=\$\?[ \t]*$',
        re.MULTILINE,
    )
    for rel in WIRES
}
# Both guards' `--self-test` plants decide whether the plain wires still have a
# signal. Dropping either lets a weakened guard go green; the catalog one is
# also the only consumer of its no-op-plant tripwire.
SELF_TEST_RE = {
    rel: re.compile(
        r'^[ \t]*"\$\{PYTHON_BIN\}"[ \t]+' + re.escape(rel)
        + r'[ \t]+--self-test[ \t]*\|\|[ \t]*rc=\$\?[ \t]*$',
        re.MULTILINE,
    )
    for rel in WIRES
}

OLD, NEW = "settings_version_conflict", "settings_version_conflictx"

COPY_FILES = (
    "scripts/smoke.sh",
    VOCAB,
    CATALOG,
    str(EXCEPTIONS),
    str(CATALOG_JSON),
    str(OPENAPI),
    str(GOLDEN),
    str(GENERATOR),
    str(EXPORT),
    str(CONTRACT_SH),
)


def contracts_body(root: Path) -> str:
    text = (root / "scripts/smoke.sh").read_text(encoding="utf-8")
    marker = "smoke_contracts() {"
    if marker not in text:
        return ""
    return text.split(marker, 1)[1].split("\n}\n", 1)[0]


def check(root: Path) -> list[str]:
    problems: list[str] = []
    body = contracts_body(root)
    if not body:
        return ["scripts/smoke.sh no longer defines smoke_contracts()"]
    for rel in WIRES:
        if not WIRE_RE[rel].search(body):
            problems.append(
                f"{rel} is not wired as a standalone `|| rc=$?` call in "
                "smoke_contracts(); the contracts layer would stop consuming it"
            )
    for rel, pattern in SELF_TEST_RE.items():
        if not pattern.search(body):
            problems.append(
                f"{rel} --self-test is not wired as a standalone `|| rc=$?` call "
                "in smoke_contracts(); the decisive ablation plants would stop running"
            )
    return problems


def _copy_tree(tree: Path) -> None:
    for rel in COPY_FILES:
        dest = tree / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        try:
            shutil.copy2(ROOT / rel, dest)
        except OSError as exc:
            raise AssertionError(f"could not copy guard fixture {rel}: {exc}") from exc


def _load_fixture_json(path: Path) -> dict[str, Any]:
    """Read one copied contract fixture, naming malformed bytes clearly."""
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AssertionError(f"could not parse guard fixture {path}: {exc}") from exc
    if not isinstance(document, dict):
        raise TypeError(f"guard fixture {path} must contain a JSON object")
    return document


def _plant_co_rename(tree: Path) -> None:
    """Regenerate-shaped rename of one public code in source + both artifacts."""
    p = tree / EXCEPTIONS
    s = p.read_text(encoding="utf-8")
    assert f'error_code = "{OLD}"' in s
    p.write_text(s.replace(f'error_code = "{OLD}"', f'error_code = "{NEW}"'), encoding="utf-8")
    p = tree / CATALOG_JSON
    d = _load_fixture_json(p)
    d[NEW] = d.pop(OLD)
    p.write_text(json.dumps(d, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    p = tree / OPENAPI
    s = p.read_text(encoding="utf-8")
    assert f'"{OLD}"' in s
    p.write_text(s.replace(f'"{OLD}"', f'"{NEW}"', 1), encoding="utf-8")


def _self_test() -> int:
    clean = check(ROOT)
    if clean:
        print(f"SELF-TEST FAIL: committed tree is already unwired: {clean}", file=sys.stderr)
        return 1

    ablations = {
        "drop the vocabulary wire": lambda t: _drop_wire(t, VOCAB),
        "drop the catalog wire": lambda t: _drop_wire(t, CATALOG),
        "drop both wires": lambda t: (_drop_wire(t, VOCAB), _drop_wire(t, CATALOG)),
        "comment out the vocabulary wire": lambda t: _comment_wire(t, VOCAB),
        "chain the catalog wire behind `|| true`": lambda t: _neutralise(t, CATALOG),
        "drop the vocabulary self-test wire": lambda t: _drop_wire(t, VOCAB, "--self-test"),
        "drop the catalog self-test wire": lambda t: _drop_wire(t, CATALOG, "--self-test"),
        "comment out the catalog self-test wire": lambda t: (
            _comment_wire(t, CATALOG, "--self-test")
        ),
        "neutralise the catalog self-test wire": lambda t: _neutralise(t, CATALOG, "--self-test"),
    }
    failures = 0
    for label, plant in ablations.items():
        with tempfile.TemporaryDirectory() as tmp:
            tree = Path(tmp) / "repo"
            _copy_tree(tree)
            plant(tree)
            problems = check(tree)
            if not problems:
                print(f"SELF-TEST FAIL: planted {label!r} was NOT caught", file=sys.stderr)
                failures += 1
            else:
                print(f"  ok: planted {label!r} -> caught ({len(problems)} problem(s))")

    # The decisive negative is differential: a clean copy must be green, and a
    # co-renamed copy must be red with NAMED contract diagnostics. Judging only
    # the mutated copy's exit status lets a broken harness pass -- an incomplete
    # COPY_FILES makes the clean copy crash too (rc=1, bare traceback, zero
    # FAIL lines), which used to read as "the co-rename was caught".
    for label, plant in (("clean control", None), ("co-rename", _plant_co_rename)):
        with tempfile.TemporaryDirectory() as tmp:
            tree = Path(tmp) / "repo"
            _copy_tree(tree)
            if plant is not None:
                plant(tree)
            result = subprocess.run(
                [sys.executable, str(tree / VOCAB)],
                capture_output=True,
                text=True,
                check=False,
            )
        if label == "clean control":
            if result.returncode != 0 or "OK (" not in result.stdout:
                print(
                    "SELF-TEST FAIL: the clean control is not green; the copied "
                    "tree is missing a file the vocabulary guard reads, so the "
                    f"co-rename probe would be a false positive: {result.stderr.strip()[:300]}",
                    file=sys.stderr,
                )
                failures += 1
            else:
                print(f"  ok: clean control -> {result.stdout.strip()}")
        else:
            named = result.stderr.count("FAIL:")
            if result.returncode == 0 or named == 0 or "Traceback" in result.stderr:
                print(
                    "SELF-TEST FAIL: the co-rename did not produce named contract "
                    f"FAILs (rc={result.returncode}, FAIL lines={named}); a crash "
                    "or a silent pass is not a gate signal",
                    file=sys.stderr,
                )
                failures += 1
            else:
                print(f"  ok: co-rename -> rc={result.returncode} / {named} named FAILs (gate has signal)")

    if failures:
        print(f"SELF-TEST FAIL: {failures} case(s) escaped", file=sys.stderr)
        return 1
    print(f"SELF-TEST PASS: {len(ablations) + 2} wiring cases each failed the guard")
    return 0


def _drop_wire(tree: Path, rel: str, flag: str = "") -> None:
    p = tree / "scripts/smoke.sh"
    text = p.read_text(encoding="utf-8")
    suffix = f" {flag}" if flag else ""
    line = f'  "${{PYTHON_BIN}}" {rel}{suffix} || rc=$?\n'
    assert line in text, (rel, flag)
    p.write_text(text.replace(line, "", 1), encoding="utf-8")


def _comment_wire(tree: Path, rel: str, flag: str = "") -> None:
    p = tree / "scripts/smoke.sh"
    text = p.read_text(encoding="utf-8")
    suffix = f" {flag}" if flag else ""
    line = f'  "${{PYTHON_BIN}}" {rel}{suffix} || rc=$?'
    assert line in text, (rel, flag)
    p.write_text(text.replace(line, "  # " + line.strip(), 1), encoding="utf-8")


def _neutralise(tree: Path, rel: str, flag: str = "") -> None:
    p = tree / "scripts/smoke.sh"
    text = p.read_text(encoding="utf-8")
    suffix = f" {flag}" if flag else ""
    line = f'  "${{PYTHON_BIN}}" {rel}{suffix} || rc=$?'
    assert line in text, (rel, flag)
    p.write_text(text.replace(line, line + " || true", 1), encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args(argv)
    if args.self_test:
        return _self_test()
    problems = check(ROOT)
    if problems:
        for problem in problems:
            print(f"error-code gate wiring: FAIL: {problem}", file=sys.stderr)
        return 1
    print("error-code gate wiring: OK (both guards are consumed by the contracts layer)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
