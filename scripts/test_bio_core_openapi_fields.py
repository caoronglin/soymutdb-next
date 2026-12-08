"""Regression suite for the per-endpoint OpenAPI field ledger.

The ledger reads committed bytes (``openapi.json``, the Pydantic models, the
service bodies, the PyO3 bindings and the Biopython engine), so it runs before
either engine build. These cases prove it is load-bearing: weakening the
comparison to a constant green, dropping a field on one side, or serving a new
compute route without a ledger row must turn the suite red.

``KNOWN_DRIFT`` is empty: the current tree has no accepted field-ledger drift.
If a temporary baseline is ever introduced, both directions are asserted — a
new drift must be caught, and a fixed one must not leave its entry behind.

The tests use only the standard library so the contracts lane can type-check
this file without importing a Python test environment. Pytest still collects
the plain test functions in CI.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import ModuleType
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
GUARD_PATH = ROOT / "scripts/check_bio_core_openapi_fields.py"


def _load_guard() -> ModuleType:
    spec = importlib.util.spec_from_file_location("openapi_fields_guard", GUARD_PATH)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


GUARD = _load_guard()
SOURCES = GUARD.load_sources()


def test_recorded_drift_reproduces_exactly() -> None:
    """The baseline must reproduce and nothing else may drift."""
    errors = GUARD.check(SOURCES)
    assert GUARD.new_drift(errors) == [], f"unrecorded drift: {GUARD.new_drift(errors)}"
    for label, detail in GUARD.KNOWN_DRIFT:
        assert f"{label}: {detail}" in errors, (
            f"baseline entry {label!r} no longer reproduces"
        )


def test_guard_self_test_passes() -> None:
    assert GUARD.self_test() == 0


def test_programs_are_compared_with_the_served_document() -> None:
    """A path the document serves but the roster omits must be named."""
    mutated = dict(SOURCES)
    schema = mutated[str(GUARD.SCHEMA_PY)]
    mutated[str(GUARD.SCHEMA_PY)] = schema.replace('            "kmers",\n', "", 1)
    errors = GUARD.check(mutated)
    assert any("program 'kmers'" in e and "absent from programs" in e for e in errors)


def test_a_field_added_with_no_engine_key_is_named() -> None:
    mutated = dict(SOURCES)
    schema = mutated[str(GUARD.SCHEMA_PY)]
    mutated[str(GUARD.SCHEMA_PY)] = schema.replace(
        "    distinct_kmers: int\n",
        "    distinct_kmers: int\n    phantom_metric: int\n",
        1,
    )
    errors = GUARD.check(mutated)
    assert any("phantom_metric" in e for e in errors)


def test_a_kernel_key_rename_is_named() -> None:
    mutated = dict(SOURCES)
    bindings = mutated[str(GUARD.BINDINGS_RS)]
    mutated[str(GUARD.BINDINGS_RS)] = bindings.replace(
        'd.set_item("distinct_kmers", r.distinct_kmers)?;',
        'd.set_item("distinct_kmer", r.distinct_kmers)?;',
        1,
    )
    errors = GUARD.check(mutated)
    assert any("distinct_kmers" in e and "no engine key" in e for e in errors)


def test_an_explicit_reader_of_a_dropped_key_is_named() -> None:
    """``raw["valid_windows"]`` with no matching key is a KeyError per request."""
    mutated = dict(SOURCES)
    bindings = mutated[str(GUARD.BINDINGS_RS)]
    mutated[str(GUARD.BINDINGS_RS)] = bindings.replace(
        'd.set_item("valid_windows", r.valid_windows)?;\n', "", 1
    )
    errors = GUARD.check(mutated)
    assert any("valid_windows" in e for e in errors)


def test_python_owned_fields_are_declared_not_guessed() -> None:
    """Every declared owner names a real field: a typo must not exempt anything."""
    assert SOURCES[str(GUARD.OPENAPI)]
    schema = SOURCES[str(GUARD.SCHEMA_PY)]
    for model, owners in GUARD.PYTHON_OWNED.items():
        fields = GUARD.pydantic_fields(schema, model)
        unknown = set(owners) - fields
        assert not unknown, (
            f"{model}: PYTHON_OWNED names fields the model lacks: {unknown}"
        )
        for reason in owners.values():
            assert reason.strip(), f"{model}: an owner needs a stated reason"


def test_a_python_engine_key_rename_is_named() -> None:
    mutated = dict(SOURCES)
    engine = mutated[str(GUARD.BIO_PYTHON_ENGINE_PY)]
    mutated[str(GUARD.BIO_PYTHON_ENGINE_PY)] = engine.replace(
        '        "output": out.getvalue(),\n',
        '        "output_text": out.getvalue(),\n',
        1,
    )
    errors = GUARD.check(mutated)
    assert any(
        "sequence/convert" in e and "'output'" in e and "no engine key" in e
        for e in errors
    )


def test_a_python_engine_nested_item_key_rename_is_named() -> None:
    mutated = dict(SOURCES)
    engine = mutated[str(GUARD.BIO_PYTHON_ENGINE_PY)]
    mutated[str(GUARD.BIO_PYTHON_ENGINE_PY)] = engine.replace(
        '                "site": sites_text,\n',
        '                "recognition_site": sites_text,\n',
        1,
    )
    errors = GUARD.check(mutated)
    assert any(
        "RestrictionEnzymeResult" in e and "'site'" in e and "no engine key" in e
        for e in errors
    )


def test_a_served_route_without_a_ledger_row_is_named() -> None:
    with patch.object(GUARD, "ENDPOINTS", GUARD.ENDPOINTS[:-1]):
        errors = GUARD.check(SOURCES)
    assert any(
        "ledger 'tools/sequence/tree'" in e and "absent from ENDPOINTS" in e
        for e in errors
    )


def test_the_ledger_covers_every_advertised_compute_route() -> None:
    """A new /tools path that joins the roster must also join the ledger."""
    doc = json.loads(SOURCES[str(GUARD.OPENAPI)])
    served = GUARD.served_paths(doc)
    covered = {path.lstrip("/") for _, path, *_ in GUARD.ENDPOINTS}
    assert served <= covered, f"served without a ledger row: {sorted(served - covered)}"
