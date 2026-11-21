#!/usr/bin/env python3
"""Every admin write endpoint must be accounted for by an audit decision.

Admin writes are the only place an operator changes state a researcher then
reads, so each one has to leave a trail. This gate has two halves:

* **Discovery** walks the admin routers and collects every ``POST``/``PUT``/
  ``PATCH``/``DELETE`` route. This is the reverse direction the bio-core field
  ledger lacks: a route that was never listed cannot hide.
* **The ledger** names, per route, either the audit symbol the handler raises
  (which must actually appear in that handler's source) or a reasoned
  exemption. An exemption without a reason is treated as a failure.

Why a ledger rather than pure inference: "does this handler audit" is not
decidable by reading one function. A handler may delegate to a service, audit in
a helper, or legitimately not audit at all (a read-shaped POST, a no-op probe).
An explicit, reviewable table makes each of those a decision someone signed off
on instead of a guess a script made.
"""

from __future__ import annotations

import argparse
import ast
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ADMIN_ROUTERS = ROOT / "apps" / "api" / "app" / "api" / "v1"

WRITE_METHODS = frozenset({"post", "put", "patch", "delete"})

#: (router file, HTTP method, path) -> the audit symbol the handler raises.
#: The symbol must literally appear in the handler body; listing it here is a
#: claim this gate verifies, not a substitute for the claim.
AUDITED: dict[tuple[str, str, str], str] = {}

#: Routes that intentionally do not audit, each with a reason. An empty reason
#: fails the gate.
EXEMPT: dict[tuple[str, str, str], str] = {}


def _admin_router_files() -> list[Path]:
    return sorted(
        p for p in ADMIN_ROUTERS.glob("admin*.py") if p.name != "__init__.py"
    )


def _decorator_route(node: ast.AST) -> tuple[str, str] | None:
    """Return (method, path) for a `@router.<verb>("<path>")` decorator."""
    if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
        return None
    for decorator in node.decorator_list:
        if not isinstance(decorator, ast.Call):
            continue
        func = decorator.func
        if not isinstance(func, ast.Attribute) or func.attr not in WRITE_METHODS:
            continue
        if not decorator.args:
            continue
        first = decorator.args[0]
        if isinstance(first, ast.Constant) and isinstance(first.value, str):
            return func.attr.upper(), first.value
    return None


def discover() -> dict[tuple[str, str, str], ast.AST]:
    """Map (file, method, path) -> the handler node."""
    found: dict[tuple[str, str, str], ast.AST] = {}
    for path in _admin_router_files():
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            route = _decorator_route(node)
            if route is not None:
                method, route_path = route
                found[(path.name, method, route_path)] = node
    return found


def _names_in(node: ast.AST) -> set[str]:
    out: set[str] = set()
    for child in ast.walk(node):
        if isinstance(child, ast.Name):
            out.add(child.id)
        elif isinstance(child, ast.Attribute):
            out.add(child.attr)
        elif isinstance(child, ast.Call):
            func = child.func
            if isinstance(func, ast.Name):
                out.add(func.id)
            elif isinstance(func, ast.Attribute):
                out.add(func.attr)
    return out


def failures() -> list[str]:
    handlers = discover()
    found: list[str] = []

    for route, node in sorted(handlers.items()):
        name = f"{route[0]}::{route[1]} {route[2]}"
        if route in AUDITED:
            symbol = AUDITED[route]
            if symbol not in _names_in(node):
                found.append(
                    f"{name}: the ledger claims it raises {symbol!r}, but that "
                    "symbol does not appear in the handler"
                )
            continue
        if route in EXEMPT:
            if not EXEMPT[route].strip():
                found.append(f"{name}: exempted with an empty reason")
            continue
        found.append(
            f"{name}: no audit decision -- add it to AUDITED with the symbol it "
            "raises, or to EXEMPT with a reason"
        )

    # A ledger entry for a route that no longer exists is a stale claim.
    for route in sorted(set(AUDITED) | set(EXEMPT)):
        if route not in handlers:
            found.append(
                f"{route[0]}::{route[1]} {route[2]}: listed in the ledger but the "
                "route does not exist"
            )
    return found


def main(argv: list[str] | None = None) -> int:
    summary = (__doc__ or "").strip().splitlines()
    parser = argparse.ArgumentParser(
        description=summary[0] if summary else "admin audit coverage gate"
    )
    parser.add_argument(
        "--list", action="store_true", help="print every discovered write route"
    )
    args = parser.parse_args(argv)

    handlers = discover()
    if args.list:
        for route in sorted(handlers):
            print(f"{route[0]}::{route[1]} {route[2]}")
        print(f"-- {len(handlers)} admin write route(s)")
        return 0

    found = failures()
    if found:
        print(f"admin audit coverage: FAIL ({len(found)} of {len(handlers)} route(s))")
        for problem in found:
            print(f"  - {problem}")
        return 1
    print(
        f"admin audit coverage: OK ({len(handlers)} write route(s): "
        f"{len(AUDITED)} audited, {len(EXEMPT)} exempted with a reason)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
