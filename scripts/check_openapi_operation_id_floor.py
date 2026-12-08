"""Pin the published operationId surface to an independent literal fixed point.

``openapi.json`` and ``src/generated/openapi.d.ts`` are both exports of
``app.main:app``. Every guard that compares them to each other proves
self-consistency, not truth. The 268 ``operationId`` values are client-visible:
they are the keys of the generated ``operations`` interface and the names of
the TypeScript types a consumer imports, and ``openapi-typescript`` derives
them from the operation's Python function name + route. Nothing in the
contracts layer read them.

Decisive ablation on live bytes: retype one ``operationId`` in *both* halves
together (snapshot's ``paths.*.*.operationId`` and the generated client's
``operations["..."]`` reference + interface key), re-pin the two provenance
blob ids in ``test_openapi_snapshot_body_integrity._PINNED_ARTIFACTS`` (the
"one deliberate reviewed action" that guard's own docstring admits), and every
wired OpenAPI guard stays ``rc=0`` and the contracts layer still prints
``SMOKE PASS``. A coordinated regenerate of a renamed handler is exactly this
shape: the published symbol moves, both artifacts agree with each other, and
no fixed point says the old symbol was ever published.

This guard reads committed bytes only (``json`` + ``re`` + stdlib): no Python
3.15, no API import, no wheel, no database, no workspace install. It pins:

* ``_OPERATION_ID_DIGEST`` -- a hand-written sha256 over the canonical sorted
  ``(METHOD path, operationId)`` pair set, read from nowhere. Exported from
  both artifacts independently, so a co-revert of both halves still changes it;
* ``_EXPECTED_OPERATION_COUNT`` -- the exact number of published operations
  (a second, count-level door that cannot be satisfied by a same-count
  permutation alone);
* ``_PATH_ORDER_DIGEST`` / ``_CLIENT_PATH_ORDER_DIGEST`` -- two hand-written
  sha256 literals over the ``index|path`` rows IN DOCUMENT ORDER, one per
  artifact. Every other fixed point here is sorted, so a coordinated swap of
  two whole path blocks (same pair set, same counts, same bytes, provenance
  blobs honestly re-pinned) moves none of them; ``openapi-typescript`` prints
  paths in document order, so the emitted interface sequence is itself a
  client-visible shape. ``_EXPECTED_PATH_COUNT`` is the exact count door;
* ``_METHOD_SEQUENCE_DIGEST`` -- a hand-written sha256 over canonical sorted
  ``(path, index, METHOD)`` rows of the snapshot's HTTP methods **in document
  order**. The operationId digest above is a sorted pair *set*: swapping two
  adjacent methods under one path keeps every ``(METHOD path, operationId)``
  pair intact, so the digest, the count and all three agreement doors stay
  green. ``openapi-typescript`` prints the ``paths`` interface's methods in a
  fixed order regardless of the snapshot, so no two-artifact comparison can
  see this -- the snapshot's own method order is the only published record of
  FastAPI's router-registration order, and it is what OpenAPI tooling displays.
  ``_EXPECTED_METHOD_ROWS`` is its exact count door;
* ``_CLIENT_OPERATION_ORDER_DIGEST`` -- a hand-written sha256 over the
  ``index|operationId`` rows of the generated ``operations`` interface IN
  DECLARATION ORDER. The two path-order literals pin the ``paths`` interface,
  and every other fixed point here is a sorted pair set; a byte-preserving
  rotation of two whole operation member blocks keeps the symbol set, the
  count, both path orders, the method sequence, the response/body digests,
  the golden lock and every three-way agreement door identical. The generated
  member sequence is client-visible (object key enumeration, IDE completion
  order) and is the one shape no landed reader walks.
  ``_EXPECTED_CLIENT_OPERATION_ROWS`` is its exact count door;
* three-way agreement: snapshot map == generated ``paths`` -> ``operations``
  reference map == generated ``operations`` interface key set, plus a named
  per-index path-order agreement. A one-sided edit (only the snapshot, or
  only one of the two generated surfaces) is named.

Uniqueness and identifier shape are checked too: two operations sharing one
``operationId`` collapse the generated client's type table, and a symbol that
is not a valid TypeScript property name breaks the emitted ``.d.ts``.

A legitimate rename must move the digest in the same commit as the two
artifacts and say why, exactly like ``_ERROR_RESPONSE_BASELINE`` /
``_SNAPSHOT_FLOOR`` / ``_BODY_PAIR_DIGEST``. Re-deriving any digest from the
artifacts under guard would make the pin self-referential, which is the whole
failure this file replaces. ``--self-test`` injects one-sided drifts, a
coordinated same-count path-block swap, and a coordinated same-count
``operations`` member rotation into copies of the bytes and asserts each is
caught, with the reviewed literals honestly re-pinned in the green shapes;
the clean tree must pass.

Usage:
    python3 scripts/check_openapi_operation_id_floor.py
    python3 scripts/check_openapi_operation_id_floor.py --self-test
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import re
import sys
from collections import OrderedDict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "packages" / "api-client" / "openapi.json"
GENERATED = ROOT / "packages" / "api-client" / "src" / "generated" / "openapi.d.ts"
SMOKE = ROOT / "scripts" / "smoke.sh"
SELF = Path(__file__).name

METHODS = frozenset(
    {"get", "put", "post", "patch", "delete", "options", "head", "trace"}
)

# A reviewed, hand-written lower bound on the published operationId surface.
# sha256 of "\n".join(["soymutdb-operation-ids/v1"] + sorted(f"{key} {oid}")).
# Regenerate with _digest() after an intentional contract change and update in
# the same commit, with a reason.
# Re-pinned 2026-11-09 for the site-control + multi-view slice: three GET
# /site/* and five /admin/data-views operations take 268 -> 276.
_OPERATION_ID_DIGEST = "27741e45b33aee91408d3badcc20e605e85f6e559f28d6c9ecff80bf5b5844e7"
_EXPECTED_OPERATION_COUNT = 309

# Independent fixed points on the published PATH DECLARATION ORDER. The
# operationId digest above walks a *sorted* (METHOD path, operationId) pair
# set, and every other landed digest on this family is sorted too. A
# permutation that swaps two whole path blocks in both artifacts preserves
# the pair set, the path count, every body/response/parameter/enum/title row
# and the export normalizer's byte fixed point; openapi-typescript prints
# ``paths`` in the snapshot's own document order, so the emitted interface's
# sequence is itself a client-visible shape (IDE completion order, object key
# enumeration). The only landed order reader
# (``test_openapi_snapshot_contract.py``) compares the two halves to each
# other, which a coordinated co-revert satisfies.
#
# Two hand-written sha256 literals, read from nowhere, over the canonical
# ``index|path`` rows IN DOCUMENT ORDER -- the snapshot's ``paths`` keys and
# the generated ``export interface paths`` keys separately. A sorted multiset
# would be blind to a same-count rotation; re-pinning only one side cannot
# silence the other. Regenerate with _path_order_digest() after an
# intentional, reviewed reorder and update in the same commit as both
# artifacts, with a reason.
_PATH_ORDER_DIGEST = "8ff463cb73be70ce31d521d65ceb640bfc92b7e5633209df97efda2e8e03337c"
_CLIENT_PATH_ORDER_DIGEST = "30d5b29fb00f38139fa29f456aae6a5c26c1fe4b954a20aa33569b20796c70d0"
_EXPECTED_PATH_COUNT = 274
# Reviewed, hand-written fixed point on the snapshot's HTTP method sequence.
# sha256 of "\n".join(["soymutdb-published-method-sequence/v1"] +
#   sorted(f"{path}|{index}|{METHOD}")) over every method of every path, where
# `index` is the method's position in that path's insertion order. A sorted
# set of (METHOD path) pairs cannot see that "post" and "get" traded places,
# but the positional row changes for both. openapi-typescript emits a fixed
# method order in openapi.d.ts, so there is no generated half to compare
# against -- this literal is the only anchor. Read from nowhere; re-pin in the
# same commit as the snapshot after an intentional, reviewed reorder.
_METHOD_SEQUENCE_DIGEST = (
    "60e8f966422c2bd6f7aa44a9ecbf79295589ff48ca22306a13cd626db8c13008"
)
_EXPECTED_METHOD_ROWS = 309

# Independent fixed point on the generated ``operations`` interface MEMBER
# ORDER. Every literal above walks the snapshot or the ``paths`` interface;
# the two-artifact agreement doors compare symbol *sets*. openapi-typescript
# emits the ``operations`` interface in its own declaration order, which is
# client-visible and has no second half that could disagree: rotating two
# whole member blocks keeps the same bytes (as a multiset), the same 268
# symbols, both path orders, the method sequence, every response/body digest
# and both provenance blob ids once honestly re-pinned. Decisive ablation on
# live bytes: swap the ``readiness`` and ``list_blast_databases`` member
# blocks, re-pin the generated blob id, and all 13 wired check_openapi_*
# guards plus the whole contracts layer stay SMOKE PASS / 0 failed.
#
# sha256 of "\n".join(["soymutdb-client-operation-member-order/v1",
#   *f"{index}|{operationId}"]), read from nowhere. Regenerate with
# _client_operation_order_digest() in the same commit as an intentional,
# reviewed reorder, with a reason.
# Re-pinned 2026-11-09 for the site-control + multi-view slice: three GET
# /site/* and five /admin/data-views members take the interface 268 -> 276.
_CLIENT_OPERATION_ORDER_DIGEST = (
    "c08781e403591610ce34bee65d7dc285f516603630fd4b03fe786c7aefda7594"
)
_EXPECTED_CLIENT_OPERATION_ROWS = 309

PATH_LINE = re.compile(r'^    "(/[^"]*)": \{$')
OP_REF = re.compile(
    r'^        (get|put|post|patch|delete|options|head|trace): '
    r'operations\["([^"]+)"\];$'
)
INTERFACE_KEY = re.compile(r"^    ([A-Za-z_][A-Za-z0-9_]*): \{$", re.MULTILINE)
IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\Z")


def _snapshot_map(document: dict[str, Any]) -> dict[str, str]:
    """(METHOD path) -> operationId, from the committed snapshot."""
    out: dict[str, str] = {}
    for path, item in document.get("paths", {}).items():
        if not isinstance(item, dict):
            continue
        for method, operation in item.items():
            if method not in METHODS or not isinstance(operation, dict):
                continue
            oid = operation.get("operationId")
            if not isinstance(oid, str):
                raise TypeError(f"{method.upper()} {path} has no string operationId")
            out[f"{method.upper()} {path}"] = oid
    return out


def _generated_path_map(generated: str) -> dict[str, str]:
    """(METHOD path) -> operations[\"...\"] symbol, from the paths interface."""
    out: dict[str, str] = {}
    in_paths = False
    path: str | None = None
    for line in generated.splitlines():
        if line.startswith("export interface paths {"):
            in_paths = True
            continue
        if in_paths and line.startswith("export "):
            break
        if not in_paths:
            continue
        match = PATH_LINE.match(line)
        if match:
            path = match.group(1)
            continue
        match = OP_REF.match(line)
        if match and path is not None:
            out[f"{match.group(1).upper()} {path}"] = match.group(2)
    return out


def _interface_keys(generated: str) -> set[str]:
    """The declared keys of the generated ``operations`` interface."""
    marker = "export interface operations {"
    if marker not in generated:
        raise ValueError("generated client declares no operations interface")
    return set(INTERFACE_KEY.findall(generated.split(marker, 1)[1]))


def _snapshot_paths(document: dict[str, Any]) -> list[str]:
    """The snapshot's ``paths`` keys in DOCUMENT ORDER."""
    paths: object = document.get("paths", {})
    if not isinstance(paths, dict) or any(not isinstance(path, str) for path in paths):
        raise TypeError("snapshot paths must be an object with string keys")
    return [path for path in paths if isinstance(path, str)]


def _paths_interface(generated: str) -> str:
    """The body of the generated ``export interface paths`` block."""
    marker = "export interface paths {"
    if marker not in generated:
        raise ValueError("generated client declares no paths interface")
    body = generated.split(marker, 1)[1]
    # Only a top-level declaration ends the block; docstring prose such as
    # "export job (vcf/...)" must not truncate it.
    end = re.search(r"^export (?:type|interface) ", body, re.MULTILINE)
    return body[: end.start()] if end else body


def _generated_paths(generated: str) -> list[str]:
    """The generated ``paths`` interface keys in DOCUMENT ORDER."""
    return re.findall(r'^    "(/[^"]*)": \{$', _paths_interface(generated), re.MULTILINE)


def _operations_interface(generated: str) -> str:
    """The body of the generated ``export interface operations`` block."""
    marker = "export interface operations {"
    if marker not in generated:
        raise ValueError("generated client declares no operations interface")
    body = generated.split(marker, 1)[1]
    end = re.search(r"^export (?:type|interface) ", body, re.MULTILINE)
    return body[: end.start()] if end else body


def _generated_operation_sequence(generated: str) -> list[str]:
    """The generated ``operations`` interface member keys IN DECLARATION ORDER."""
    return re.findall(
        r"^    ([A-Za-z0-9_]+): \{$", _operations_interface(generated), re.MULTILINE
    )


def _client_operation_order_digest(sequence: list[str]) -> str:
    """sha256 over ``index|operationId`` rows, in order -- not a sorted set."""
    blob = "\n".join([
        "soymutdb-client-operation-member-order/v1",
        *(f"{index}|{name}" for index, name in enumerate(sequence)),
    ])
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def _path_order_digest(paths: list[str], tag: str) -> str:
    """sha256 over ``index|path`` rows, in order -- not a sorted multiset."""
    blob = "\n".join([tag, *(f"{index}|{path}" for index, path in enumerate(paths))])
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def _digest(operation_ids: dict[str, str]) -> str:
    blob = "\n".join(
        ["soymutdb-operation-ids/v1"]
        + [f"{key} {operation_ids[key]}" for key in sorted(operation_ids)]
    )
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def method_sequence_rows(document: dict[str, Any]) -> list[tuple[str, str, str]]:
    """Canonical (path, index, METHOD) rows of the snapshot's method order."""
    out: list[tuple[str, str, str]] = []
    for path, item in document.get("paths", {}).items():
        if not isinstance(item, dict):
            continue
        for index, method in enumerate(k for k in item if k in METHODS):
            out.append((path, str(index), method.upper()))
    return out


def _method_sequence_digest(rows: list[tuple[str, str, str]]) -> str:
    canonical = sorted(f"{p}|{i}|{m}" for p, i, m in rows)
    blob = "\n".join(["soymutdb-published-method-sequence/v1", *canonical])
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def failures(
    *,
    snapshot: str | None = None,
    generated: str | None = None,
    smoke: str | None = None,
    digest: str | None = None,
    expected_count: int | None = None,
    path_order_digest: str | None = None,
    client_path_order_digest: str | None = None,
    expected_path_count: int | None = None,
    method_sequence_digest: str | None = None,
    expected_method_rows: int | None = None,
    client_operation_order_digest: str | None = None,
    expected_client_operation_rows: int | None = None,
) -> list[str]:
    """Return human-readable failures; empty means the contract is pinned."""
    found: list[str] = []
    if snapshot is None:
        snapshot = SNAPSHOT.read_text(encoding="utf-8")
    if generated is None:
        generated = GENERATED.read_text(encoding="utf-8")
    if smoke is None:
        smoke = SMOKE.read_text(encoding="utf-8")
    pinned_digest = _OPERATION_ID_DIGEST if digest is None else digest
    pinned_count = _EXPECTED_OPERATION_COUNT if expected_count is None else expected_count
    pinned_order = _PATH_ORDER_DIGEST if path_order_digest is None else path_order_digest
    pinned_client_order = (
        _CLIENT_PATH_ORDER_DIGEST
        if client_path_order_digest is None
        else client_path_order_digest
    )
    pinned_paths = _EXPECTED_PATH_COUNT if expected_path_count is None else expected_path_count
    pinned_method_digest = (
        _METHOD_SEQUENCE_DIGEST
        if method_sequence_digest is None
        else method_sequence_digest
    )
    pinned_method_rows = (
        _EXPECTED_METHOD_ROWS if expected_method_rows is None else expected_method_rows
    )
    pinned_operation_order = (
        _CLIENT_OPERATION_ORDER_DIGEST
        if client_operation_order_digest is None
        else client_operation_order_digest
    )
    pinned_client_rows = (
        _EXPECTED_CLIENT_OPERATION_ROWS
        if expected_client_operation_rows is None
        else expected_client_operation_rows
    )

    try:
        document = json.loads(snapshot)
        snap = _snapshot_map(document)
        snap_paths = _snapshot_paths(document)
        method_rows = method_sequence_rows(document)
    except (ValueError, TypeError) as exc:
        return [f"cannot read published operationIds from snapshot: {exc}"]
    try:
        path_map = _generated_path_map(generated)
        keys = _interface_keys(generated)
        gen_paths = _generated_paths(generated)
        gen_sequence = _generated_operation_sequence(generated)
    except ValueError as exc:
        return [f"cannot read generated client operations: {exc}"]

    # Door 1 -- independent fixed point. A coordinated edit of both halves
    # changes the pair set, so the digest moves even when every consistency
    # check below still agrees.
    actual_digest = _digest(snap)
    if actual_digest != pinned_digest:
        found.append(
            f"published operationId surface drifted: _OPERATION_ID_DIGEST pins "
            f"{pinned_digest} but the snapshot derives {actual_digest}. A "
            "baseline is a fixed point for the artifacts, not a place to make "
            "a guard agree with itself -- regenerate the client and re-pin the "
            "digest in the same commit, with a reason."
        )
    if len(snap) != pinned_count:
        found.append(
            f"published operation count is {len(snap)}, _EXPECTED_OPERATION_COUNT "
            f"pins {pinned_count}: an operation was added or dropped without "
            "moving the fixed point"
        )

    # Door 1b -- the path declaration ORDER, in both halves independently.
    # Every other fixed point on this surface is sorted, so a coordinated
    # swap of two whole path blocks (same pair set, same counts, same bytes,
    # provenance blobs honestly re-pinned) moves none of them. Two separate
    # literals: re-pinning only the snapshot side cannot silence the client
    # door, and a co-revert that makes both halves agree still moves both.
    actual_order = _path_order_digest(snap_paths, "soymutdb-snapshot-path-order/v1")
    if actual_order != pinned_order:
        found.append(
            f"published snapshot path order drifted: _PATH_ORDER_DIGEST pins "
            f"{pinned_order} but the snapshot derives {actual_order}. Path "
            "order is a client-visible shape the generator reproduces in "
            "document order -- re-pin both literals in the same commit as "
            "both artifacts, with a reason."
        )
    actual_client_order = _path_order_digest(gen_paths, "soymutdb-client-path-order/v1")
    if actual_client_order != pinned_client_order:
        found.append(
            f"generated client path order drifted: _CLIENT_PATH_ORDER_DIGEST "
            f"pins {pinned_client_order} but the generated client derives "
            f"{actual_client_order}. A one-sided reorder or a coordinated "
            "co-revert of both halves must not ship silently."
        )
    if len(snap_paths) != pinned_paths:
        found.append(
            f"published path count is {len(snap_paths)}, _EXPECTED_PATH_COUNT "
            f"pins {pinned_paths}: a path was added or dropped without moving "
            "the order fixed points"
        )
    if len(gen_paths) != len(snap_paths):
        found.append(
            f"generated client declares {len(gen_paths)} paths, the snapshot "
            f"declares {len(snap_paths)}: the two halves no longer agree"
        )
    if snap_paths != gen_paths:
        first = next(
            (
                index
                for index, (a, b) in enumerate(zip(snap_paths, gen_paths, strict=False))
                if a != b
            ),
            min(len(snap_paths), len(gen_paths)),
        )
        found.append(
            f"generated paths interface order disagrees with the snapshot at "
            f"index {first}: snapshot has {snap_paths[first:first + 1]}, "
            f"client has {gen_paths[first:first + 1]}. openapi-typescript "
            "prints paths in document order, so both halves must move together."
        )

    # Door 1c -- the snapshot's own HTTP method order. Every other literal in
    # this guard is a sorted set of (METHOD path) pairs, so two adjacent
    # methods trading places under one path moves none of them; the generated
    # client prints its methods in a fixed order and cannot expose the swap.
    # The positional row is the only published record of that order.
    actual_method_digest = _method_sequence_digest(method_rows)
    if actual_method_digest != pinned_method_digest:
        found.append(
            "published HTTP method sequence drifted: _METHOD_SEQUENCE_DIGEST "
            f"pins {pinned_method_digest} but the snapshot derives "
            f"{actual_method_digest}. Methods were reordered under a path; "
            "re-pin the literal in the same commit as the snapshot, with a "
            "reason."
        )
    if len(method_rows) != pinned_method_rows:
        found.append(
            f"published HTTP method row count is {len(method_rows)}, "
            f"_EXPECTED_METHOD_ROWS pins {pinned_method_rows}: a method was "
            "added or dropped without moving the fixed point"
        )

    # Door 1d -- the generated ``operations`` interface MEMBER ORDER. The
    # path-order literals above walk the ``paths`` interface; the symbol-set
    # door below compares a sorted bag. A coordinated same-count rotation of
    # two whole member blocks moves neither, yet the emitted declaration
    # sequence is client-visible. One hand-written literal, read from nowhere,
    # so a co-revert that merely agrees with itself cannot silence it.
    actual_client_seq = _client_operation_order_digest(gen_sequence)
    if actual_client_seq != pinned_operation_order:
        found.append(
            "generated operations interface member order drifted: "
            f"_CLIENT_OPERATION_ORDER_DIGEST pins {pinned_operation_order} but "
            f"the generated client derives {actual_client_seq}. Two whole "
            "member blocks were rotated in place; the symbol set, both path "
            "orders and every other fixed point stay identical. Re-pin the "
            "literal in the same commit as the generated client, with a reason."
        )
    if len(gen_sequence) != pinned_client_rows:
        found.append(
            f"generated operations interface declares {len(gen_sequence)} "
            f"members, _EXPECTED_CLIENT_OPERATION_ROWS pins "
            f"{pinned_client_rows}: a member was added or dropped without "
            "moving the order fixed point"
        )

    # Door 2 -- the three surfaces must name the same symbols. A one-sided
    # edit (snapshot only, or one of the two generated surfaces only) is named.
    if snap != path_map:
        missing = sorted(set(snap) - set(path_map))
        extra = sorted(set(path_map) - set(snap))
        retyped = sorted(
            key for key in set(snap) & set(path_map) if snap[key] != path_map[key]
        )
        found.append(
            "generated paths interface does not reference the snapshot's "
            f"operationIds (missing={missing[:3]}, extra={extra[:3]}, "
            f"retyped={retyped[:3]})"
        )
    if set(snap.values()) != keys:
        found.append(
            "generated operations interface keys do not match the published "
            f"operationIds (missing={sorted(set(snap.values()) - keys)[:3]}, "
            f"phantom={sorted(keys - set(snap.values()))[:3]})"
        )

    # Door 3 -- shape invariants that make the generated TypeScript usable.
    values = list(snap.values())
    duplicates = sorted({oid for oid in values if values.count(oid) > 1})
    if duplicates:
        found.append(f"operationIds are not unique: {duplicates[:5]}")
    malformed = sorted({oid for oid in values if not IDENTIFIER.fullmatch(oid)})
    if malformed:
        found.append(
            f"operationIds are not valid TypeScript property names: {malformed[:5]}"
        )

    if f"scripts/{SELF}" not in smoke:
        found.append(f"contracts smoke layer does not invoke {SELF}")
    return found


def _self_test_document(
    raw: str, *, object_pairs_hook: Any = None
) -> dict[str, Any]:
    """Parse self-test JSON and convert malformed input into a named failure."""
    try:
        document = json.loads(raw, object_pairs_hook=object_pairs_hook)
    except json.JSONDecodeError as exc:
        raise ValueError(f"invalid self-test JSON: {exc}") from exc
    if not isinstance(document, dict):
        raise TypeError("self-test JSON must be an object")
    return document


def self_test() -> int:
    """Every one-sided drift must be caught; the clean tree must pass."""
    snapshot = SNAPSHOT.read_text(encoding="utf-8")
    generated = GENERATED.read_text(encoding="utf-8")
    smoke = SMOKE.read_text(encoding="utf-8")
    clean = failures(snapshot=snapshot, generated=generated, smoke=smoke)
    if clean:
        print(f"FAIL self-test: clean tree drifts: {clean}")
        return 1

    document = _self_test_document(snapshot)
    cases: list[tuple[str, dict[str, Any]]] = []

    def self_test_case(label: str, **kwargs: Any) -> tuple[str, dict[str, Any]]:
        return label, kwargs

    old = "liveness_api_v1_health_live_get"

    # 1. The decisive co-revert: retype in BOTH halves. The digest is the only
    #    thing that can see it, because all three surfaces still agree.
    def co_revert() -> tuple[str, str]:
        doc = copy.deepcopy(document)
        for item in doc["paths"].values():
            for method, operation in item.items():
                if method in METHODS and isinstance(operation, dict) and operation.get("operationId") == old:
                    operation["operationId"] = old + "_v2"
        gen = generated.replace(
            f'operations["{old}"]', f'operations["{old}_v2"]'
        ).replace(f"    {old}: {{", f"    {old}_v2: {{")
        return json.dumps(doc, indent=2), gen

    co_snap, co_gen = co_revert()
    cases.append(
        (
            "a coordinated operationId retype in both halves",
            {"snapshot": co_snap, "generated": co_gen},
        )
    )
    # 1b. The same co-revert with the fixed point honestly re-pinned in the
    #     same commit. Both halves agree and the digest moves with them, so
    #     this is the *only* green shape among the coordinated drifts. Keeping
    #     both limbs in the case list makes them load-bearing: if the digest
    #     door is weakened to self-agreement, case 1 stops failing and the
    #     self-test reports it instead of silently passing a green tree.
    re_pinned_digest = _digest(_snapshot_map(_self_test_document(co_snap)))
    # A reviewed rename moves a generated ``operations`` member key, so the
    # declaration-order literal must move in the same commit too.
    cases.append(
        self_test_case(
            "a coordinated operationId retype with its digest re-pinned",
            snapshot=co_snap,
            generated=co_gen,
            digest=re_pinned_digest,
            client_operation_order_digest=_client_operation_order_digest(
                _generated_operation_sequence(co_gen)
            ),
            expect_clean=True,
        )
    )
    # 2. Snapshot-only retype (one-half drift).
    one = copy.deepcopy(document)
    for item in one["paths"].values():
        for method, operation in item.items():
            if method in METHODS and isinstance(operation, dict) and operation.get("operationId") == old:
                operation["operationId"] = old + "_v2"
    cases.append(
        ("a snapshot-only operationId retype", {"snapshot": json.dumps(one, indent=2)})
    )
    # 3. Generated-client-only retype of the paths reference.
    cases.append(
        (
            "a generated paths reference retyped alone",
            {"generated": generated.replace(f'operations["{old}"]', f'operations["{old}_v2"]')},
        )
    )
    # 4. Interface key dropped while the reference stays.
    cases.append(
        (
            "an operations interface key dropped",
            {"generated": generated.replace(f"    {old}: {{", "    dropped_symbol: {")},
        )
    )
    # 5. An operation dropped from the snapshot.
    dropped = copy.deepcopy(document)
    del dropped["paths"]["/api/v1/health/live"]["get"]
    cases.append(
        (
            "an operation dropped from the snapshot",
            {"snapshot": json.dumps(dropped, indent=2)},
        )
    )
    # 6. A bumped literal (the baseline-sync escape hatch).
    cases.append(("a hand-bumped digest", {"digest": "0" * 64}))
    # 7. A hand-bumped count.
    cases.append(("a hand-bumped operation count", {"expected_count": 999}))
    # 8. A duplicated operationId (two operations, one symbol).
    dup = copy.deepcopy(document)
    second = next(
        op
        for path, item in dup["paths"].items()
        for method, op in item.items()
        if method in METHODS and isinstance(op, dict) and op.get("operationId") != old
    )
    second["operationId"] = old
    cases.append(
        ("two operations sharing one operationId", {"snapshot": json.dumps(dup, indent=2)})
    )
    # 9. Wiring dropped.
    cases.append(
        ("the smoke.sh wiring dropped", {"smoke": smoke.replace(f"scripts/{SELF}", "", 1)})
    )
    # 10. An interface with no operations block at all.
    cases.append(
        (
            "the operations interface removed",
            {
                "generated": generated.replace(
                    "export interface operations {", "export interface renamed {", 1
                )
            },
        )
    )
    # 11. The decisive ORDER drift: swap the first two whole path blocks in
    #     BOTH halves. Every other fixed point here is sorted, so the pair
    #     set, the operation count, the path count and the two-artifact
    #     agreement all stay identical; only the two sequence literals move.
    def swap_first_two_paths(text: str) -> str:
        starts = list(re.finditer(r'^    "(/[^"]+)": \{$', text, re.MULTILINE))
        a, b, c = starts[0].start(), starts[1].start(), starts[2].start()
        return text[:a] + text[b:c] + text[a:b] + text[c:]

    swapped_snapshot = swap_first_two_paths(snapshot)
    swapped_generated = swap_first_two_paths(generated)
    cases.append(
        (
            "a coordinated path-block swap in both halves",
            {"snapshot": swapped_snapshot, "generated": swapped_generated},
        )
    )
    # 11b. The same co-revert with BOTH order literals honestly re-pinned in
    #      the same commit stays green -- the reviewed action, not a whitelist.
    swapped_doc = _self_test_document(swapped_snapshot)
    cases.append(
        (
            "a coordinated path-block swap with both order digests re-pinned",
            {
                "snapshot": swapped_snapshot,
                "generated": swapped_generated,
                "path_order_digest": _path_order_digest(
                    _snapshot_paths(swapped_doc), "soymutdb-snapshot-path-order/v1"
                ),
                "client_path_order_digest": _path_order_digest(
                    _generated_paths(swapped_generated), "soymutdb-client-path-order/v1"
                ),
                "expect_clean": True,
            },
        )
    )
    # 11c. Re-pinning only ONE side cannot silence the other.
    cases.append(
        (
            "a path-block swap with only the snapshot order digest re-pinned",
            {
                "snapshot": swapped_snapshot,
                "generated": swapped_generated,
                "path_order_digest": _path_order_digest(
                    _snapshot_paths(swapped_doc), "soymutdb-snapshot-path-order/v1"
                ),
            },
        )
    )
    # 12. A one-sided reorder (snapshot only) is named by the order door.
    cases.append(
        ("a snapshot-only path-block swap", {"snapshot": swapped_snapshot}),
    )
    # 13. A one-sided reorder (generated only) is named by the order door.
    cases.append(
        ("a generated-only path-block swap", {"generated": swapped_generated}),
    )
    # 14. A hand-bumped path count.
    cases.append(("a hand-bumped path count", {"expected_path_count": 999}))
    # 15. A hand-bumped order digest (the baseline-sync escape hatch).
    cases.append(("a hand-bumped path order digest", {"path_order_digest": "0" * 64}))
    # 18. Two adjacent methods trading places under one path. Every other
    #     door in this guard is a sorted (METHOD path) pair set, so without
    #     the positional literal this is the decisive silent drift.
    swapped = _self_test_document(snapshot, object_pairs_hook=OrderedDict)
    victim = next(
        path
        for path, item in swapped["paths"].items()
        if sum(1 for k in item if k in METHODS) >= 2
    )
    order = [k for k in swapped["paths"][victim] if k in METHODS]
    first, second = order[0], order[1]
    rebuilt: OrderedDict[str, Any] = OrderedDict()
    for key, value in swapped["paths"][victim].items():
        if key == first:
            rebuilt[second] = swapped["paths"][victim][second]
        elif key == second:
            rebuilt[first] = swapped["paths"][victim][first]
        else:
            rebuilt[key] = value
    swapped["paths"][victim] = rebuilt
    swap_snap = json.dumps(swapped, indent=2)
    cases.append(
        (
            "two adjacent HTTP methods swapped under one path",
            {"snapshot": swap_snap},
        )
    )
    # 18b. The same swap with the positional literal honestly re-pinned in the
    #      same commit. Both limbs keep the door load-bearing: weaken it to
    #      self-agreement and case 11 stops failing, which the harness reports.
    cases.append(
        (
            "a method swap with its sequence digest re-pinned",
            {
                "snapshot": swap_snap,
                "method_sequence_digest": _method_sequence_digest(
                    method_sequence_rows(_self_test_document(swap_snap))
                ),
                "expect_clean": True,
            },
        )
    )
    # 19. A hand-bumped method row count.
    cases.append(
        ("a hand-bumped method row count", {"expected_method_rows": 999})
    )
    # 20. A hand-bumped positional literal.
    cases.append(("a hand-bumped method sequence digest", {"method_sequence_digest": "0" * 64}))

    # 21. The decisive generated-side ORDER drift: rotate two whole
    #     ``operations`` member blocks. The symbol set, all counts, both path
    #     orders, the method sequence and every sorted digest stay identical;
    #     only the declaration-order literal can see it.
    def rotate_two_operation_members(text: str) -> str:
        marker = "export interface operations {"
        start = text.index(marker)
        body = text[start:]
        end_match = re.search(r"^export (?:type|interface) ", body[20:], re.MULTILINE)
        end = start + 20 + end_match.start() if end_match else len(text)
        block = text[start:end]
        parts = re.split(r"(?=^    [A-Za-z0-9_]+: \{$)", block, flags=re.MULTILINE)
        members = parts[1:]
        members[1], members[60] = members[60], members[1]
        return text[:start] + parts[0] + "".join(members) + text[end:]

    rotated_generated = rotate_two_operation_members(generated)
    assert rotated_generated != generated and len(rotated_generated) == len(generated)
    cases.append(
        (
            "a coordinated operations member rotation in the generated client",
            {"generated": rotated_generated},
        )
    )
    # 21b. The same rotation with the literal honestly re-pinned stays green:
    #      a reviewed reorder, not a whitelist. Both limbs keep the door
    #      load-bearing -- weaken it to self-agreement and case 21 stops
    #      failing, which the harness reports.
    cases.append(
        (
            "an operations member rotation with its order digest re-pinned",
            {
                "generated": rotated_generated,
                "client_operation_order_digest": _client_operation_order_digest(
                    _generated_operation_sequence(rotated_generated)
                ),
                "expect_clean": True,
            },
        )
    )
    # 22. A hand-bumped member count.
    cases.append(
        (
            "a hand-bumped client operation row count",
            {"expected_client_operation_rows": 999},
        )
    )
    # 23. A hand-bumped order literal (the baseline-sync escape hatch).
    cases.append(
        (
            "a hand-bumped client operation order digest",
            {"client_operation_order_digest": "0" * 64},
        )
    )

    results = 0
    failures_seen = 0
    base: dict[str, Any] = {"snapshot": snapshot, "generated": generated, "smoke": smoke}
    for label, kwargs in cases:
        expect_clean = kwargs.pop("expect_clean", False)
        found = failures(**{**base, **kwargs})
        results += 1
        if expect_clean:
            if not found:
                print(f"PASS self-test: {label} -> stays green")
            else:
                failures_seen += 1
                print(f"FAIL self-test: {label} was rejected: {found}")
        elif found:
            print(f"PASS self-test: {label} -> {len(found)} failure(s)")
        else:
            failures_seen += 1
            print(f"FAIL self-test: {label} was NOT caught")

    print(f"self-test: {results} cases, {failures_seen} failure(s)")
    return 1 if failures_seen else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--self-test", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if args.self_test:
        return self_test()
    found = failures()
    if found:
        for problem in found:
            print(f"openapi-operation-id-floor: FAIL: {problem}", file=sys.stderr)
        return 1
    print(
        f"openapi-operation-id-floor: OK "
        f"({_EXPECTED_OPERATION_COUNT} published operationIds, "
        f"{_EXPECTED_PATH_COUNT} path order rows and "
        f"{_EXPECTED_CLIENT_OPERATION_ROWS} generated operation members "
        "pinned in order)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
