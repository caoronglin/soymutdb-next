"""Every admin write handler must declare administrator authorization.

Authorization here is a property of the handler's own code, so this checks the
code rather than driving HTTP. Driving HTTP looked simpler and was wrong twice:

* with a locally built app the write rate limiter failed closed (no Redis) and
  every route answered 503 before authorization ran;
* sending ``{}`` as the body made FastAPI answer 422, because request validation
  runs before the handler body -- so the matrix measured validation, not
  authorization.

Valid bodies per route would fix the second, at the cost of sixty hand-written
payloads that rot the moment a schema changes. The property that matters is
narrower and stable: does the handler require an administrator at all?

Run with: pytest apps/api/tests/test_admin_write_authorization_matrix.py -q
"""

from __future__ import annotations

import ast
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ADMIN_ROUTERS = ROOT / "app" / "api" / "v1"

WRITE_METHODS = frozenset({"post", "put", "patch", "delete"})

#: Calls that enforce the administrator role. `_require_admin` is the local
#: helper most routers use; `require_admin_roles` is the shared one.
#: Anything that actually enforces a role. Every admin router spells its local
#: helper differently (``_require_admin``, ``_require_administrator``,
#: ``_require_content_editor``), so the guard set is *derived*: a function is a
#: guard if its body reaches one of these primitives. Guessing names reported
#: five separate false holes before this.
GUARD_PRIMITIVES = frozenset({"require_admin_roles", "require_role", "has_role"})


def _admin_router_files() -> list[Path]:
    return sorted(p for p in ADMIN_ROUTERS.glob("admin*.py") if p.name != "__init__.py")


def _guarding_functions() -> set[str]:
    """Names of functions anywhere in the API that enforce a role."""
    out: set[str] = set()
    for path in ROOT.glob("app/**/*.py"):
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"))
        except SyntaxError:
            continue
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            if _calls(node) & GUARD_PRIMITIVES:
                out.add(node.name)
    return out


def _write_handlers() -> list[tuple[str, str, str, ast.AST, dict[str, ast.AST]]]:
    """(file, method, path, handler) for every admin write route."""
    found: list[tuple[str, str, str, ast.AST, dict[str, ast.AST]]] = []
    for path in _admin_router_files():
        tree = ast.parse(path.read_text(encoding="utf-8"))
        constants = _module_constants(tree)
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for decorator in node.decorator_list:
                if not isinstance(decorator, ast.Call):
                    continue
                func = decorator.func
                attr = getattr(func, "attr", None)
                if attr not in WRITE_METHODS or not decorator.args:
                    continue
                first = decorator.args[0]
                if isinstance(first, ast.Constant) and isinstance(first.value, str):
                    found.append((path.name, attr.upper(), first.value, node, constants))
                    break
    return found


def _calls(node: ast.AST) -> set[str]:
    """Every name called or referenced inside ``node``."""
    out: set[str] = set()
    for child in ast.walk(node):
        if isinstance(child, ast.Name):
            out.add(child.id)
        elif isinstance(child, ast.Call):
            func = child.func
            name = getattr(func, "id", None) or getattr(func, "attr", None)
            if name:
                out.add(name)
    return out


def _module_constants(tree: ast.Module) -> dict[str, ast.AST]:
    """Module-level ``NAME = <expr>`` bindings, so a named dependency list resolves."""
    out: dict[str, ast.AST] = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1:
            target = node.targets[0]
            if isinstance(target, ast.Name):
                out[target.id] = node.value
    return out


def _guard_refs(node: ast.AST, constants: dict[str, ast.AST]) -> set[str]:
    """Guard references from the body, the decorators and the parameter defaults.

    Authorization is expressed three ways in the admin routers and all three are
    legitimate:

    * a call in the handler body (``_require_admin(current_user)``);
    * ``@router.post(..., dependencies=[Depends(require_role(...))])``;
    * a named list used from the decorator (``dependencies=_CONTENT_EDITORS``),
      which is a module-level binding that has to be resolved.

    A check that only reads the body reports those last two as holes.
    """
    refs = _calls(node)
    for decorator in getattr(node, "decorator_list", []):
        if isinstance(decorator, ast.Call):
            refs |= _calls(decorator)
    args = getattr(getattr(node, "args", None), "defaults", []) or []
    for default in args:
        refs |= _calls(default)
    # Resolve one level of module-level indirection.
    for name in list(refs):
        bound = constants.get(name)
        if bound is not None:
            refs |= _calls(bound)
    return refs


def test_every_admin_write_handler_requires_an_administrator() -> None:
    handlers = _write_handlers()
    assert handlers, "no admin write handlers were discovered -- the matrix is vacuous"

    ungated: list[str] = []
    for file_name, method, route_path, node, constants in handlers:
        if _guard_refs(node, constants) & _guarding_functions():
            continue
        ungated.append(f"{file_name}::{method} {route_path}")

    assert not ungated, (
        "these admin write handlers never call an administrator guard "
        "(a write reachable without one is reachable by any signed-in user):\n  "
        + "\n  ".join(sorted(ungated))
    )
