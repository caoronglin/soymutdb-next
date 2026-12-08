#!/usr/bin/env python3
"""Enforce strict MVU (Model-View-Update) layering and frontend/backend isolation.

Rules enforced on ``apps/*/src/features/<feature>/`` and across frontend apps:

1. **Pure Model & Update** (``model.ts``, ``update.ts``):
   Must NOT import React, Ant Design, ``@soymutdb/ui-react``,
   ``@soymutdb/api-client``, TanStack Query/Router, or reference browser/I/O
   globals (``window.``, ``document.``, ``fetch(``, ``localStorage``,
   ``sessionStorage``).
2. **Pure View** (``view.tsx``):
   Must NOT import ``@soymutdb/api-client`` or ``@tanstack/react-query``, or
   call ``fetch(`` directly. Views are pure functions of ``{ model, dispatch }``.
3. **Canonical Feature Structure** (``apps/*/src/features/<feature>/``):
   Every feature slice MUST contain ``model.ts``, ``update.ts``, ``view.tsx``,
   ``effects.ts``, and ``index.ts``.
4. **Frontend / Backend Isolation**:
   - Frontend packages/apps (``apps/{web,admin,jbrowse}/src``, ``packages/*``)
     must NEVER import backend code (``apps/api``, ``apps/worker``,
     ``apps/gateway-go``, ``apps/mcp-server``).
   - Feature/route modules under ``apps/{web,admin}/src/{features,routes}/``
     must NEVER call ``fetch("/api...")`` directly; all HTTP transport goes
     through ``@soymutdb/api-client``.
5. **MVU Core Framework Neutrality**:
   ``packages/shared/src/mvu/**`` must remain free of UI framework imports.

Usage:
    python3 scripts/check_mvu_architecture.py
    python3 scripts/check_mvu_architecture.py --self-test
"""

from __future__ import annotations

import argparse
import re
import sys
import tempfile
from pathlib import Path

REQUIRED_FEATURE_FILES: tuple[str, ...] = (
    "model.ts",
    "update.ts",
    "view.tsx",
    "effects.ts",
    "index.ts",
)

_IMPORT_RE = re.compile(
    r"""(?:import|export)\s+(?:type\s+)?(?:[^;'"]*?\s+from\s+)?['"]([^'"]+)['"]"""
    r"""|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)"""
    r"""|\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)""",
    re.MULTILINE,
)

_MODEL_UPDATE_BANNED_EXACT: frozenset[str] = frozenset(
    {
        "react",
        "react-dom",
        "antd",
        "antd-mobile",
        "@soymutdb/ui-react",
        "@soymutdb/api-client",
        "@tanstack/react-query",
        "@tanstack/react-router",
    }
)
_MODEL_UPDATE_BANNED_PREFIXES: tuple[str, ...] = (
    "@ant-design/",
    "@tanstack/react-",
    "react/",
    "react-dom/",
)

_MODEL_UPDATE_BANNED_GLOBALS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bwindow\."), "window.* access"),
    (re.compile(r"\bdocument\."), "document.* access"),
    (re.compile(r"\bfetch\s*\("), "fetch() call"),
    (re.compile(r"\blocalStorage\b"), "localStorage access"),
    (re.compile(r"\bsessionStorage\b"), "sessionStorage access"),
)

_VIEW_BANNED_EXACT: frozenset[str] = frozenset(
    {
        "@soymutdb/api-client",
        "@tanstack/react-query",
    }
)
_VIEW_BANNED_CALLS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bfetch\s*\("), "direct fetch() call"),
)

_BACKEND_IMPORT_MARKERS: tuple[str, ...] = (
    "apps/api",
    "apps/worker",
    "apps/gateway-go",
    "apps/mcp-server",
    "soymutdb_worker",
)

_DIRECT_API_FETCH_RE = re.compile(
    r"""\bfetch\s*\(\s*['"`][^'"`]*?/api/""",
    re.MULTILINE,
)

_FRONTEND_APPS: tuple[str, ...] = ("web", "admin", "jbrowse")
_SOURCE_SUFFIXES = frozenset({".ts", ".tsx", ".mts", ".cts", ".js", ".jsx"})
_PRUNE_DIRS = frozenset({"node_modules", "dist", ".turbo", ".umi", ".umi-production", "coverage"})


def _strip_comments(text: str) -> str:
    """Remove // and /* */ comments while keeping line count intact."""
    no_block = re.sub(r"/\*[\s\S]*?\*/", lambda m: "\n" * m.group(0).count("\n"), text)
    return re.sub(r"//[^\n]*", "", no_block)


def _extract_imports(text: str) -> list[tuple[int, str]]:
    found: list[tuple[int, str]] = []
    for match in _IMPORT_RE.finditer(text):
        spec = match.group(1) or match.group(2) or match.group(3)
        if spec:
            line = text.count("\n", 0, match.start()) + 1
            found.append((line, spec))
    return found


def _is_banned_model_import(spec: str) -> bool:
    if spec in _MODEL_UPDATE_BANNED_EXACT:
        return True
    if any(spec.startswith(prefix) for prefix in _MODEL_UPDATE_BANNED_PREFIXES):
        return True
    if spec.startswith("@/") or "/lib/antd" in spec or spec.endswith("/antd"):
        return True
    return False


def _is_banned_view_import(spec: str) -> bool:
    return spec in _VIEW_BANNED_EXACT or spec.startswith("@soymutdb/api-client/")


def _iter_ts_files(directory: Path):
    if not directory.exists():
        return
    for path in sorted(directory.rglob("*")):
        if not path.is_file() or path.suffix not in _SOURCE_SUFFIXES:
            continue
        if any(part in _PRUNE_DIRS for part in path.parts):
            continue
        yield path


def check_repo(repo_root: Path) -> list[str]:
    violations: list[str] = []

    # 1-3. MVU feature slices under apps/*/src/features/<feature>/
    for app in _FRONTEND_APPS:
        features_dir = repo_root / "apps" / app / "src" / "features"
        if not features_dir.is_dir():
            continue
        for feature_dir in sorted(p for p in features_dir.iterdir() if p.is_dir()):
            for required in REQUIRED_FEATURE_FILES:
                if not (feature_dir / required).is_file():
                    violations.append(
                        f"{feature_dir.relative_to(repo_root).as_posix()}: "
                        f"MVU feature missing required file '{required}'"
                    )

            for pure_name in ("model.ts", "update.ts"):
                pure_path = feature_dir / pure_name
                if not pure_path.is_file():
                    continue
                raw = pure_path.read_text(encoding="utf-8")
                cleaned = _strip_comments(raw)
                rel = pure_path.relative_to(repo_root).as_posix()
                for line, spec in _extract_imports(cleaned):
                    if _is_banned_model_import(spec):
                        violations.append(
                            f"{rel}:{line}: pure MVU {pure_name} must not import '{spec}'"
                        )
                for pattern, desc in _MODEL_UPDATE_BANNED_GLOBALS:
                    match = pattern.search(cleaned)
                    if match:
                        line = cleaned.count("\n", 0, match.start()) + 1
                        violations.append(
                            f"{rel}:{line}: pure MVU {pure_name} must not use {desc}"
                        )

            view_path = feature_dir / "view.tsx"
            if view_path.is_file():
                raw = view_path.read_text(encoding="utf-8")
                cleaned = _strip_comments(raw)
                rel = view_path.relative_to(repo_root).as_posix()
                for line, spec in _extract_imports(cleaned):
                    if _is_banned_view_import(spec):
                        violations.append(
                            f"{rel}:{line}: pure MVU view.tsx must not import '{spec}'"
                        )
                for pattern, desc in _VIEW_BANNED_CALLS:
                    match = pattern.search(cleaned)
                    if match:
                        line = cleaned.count("\n", 0, match.start()) + 1
                        violations.append(
                            f"{rel}:{line}: pure MVU view.tsx must not perform {desc}"
                        )

    # 4a. Zero backend imports in frontend apps and shared TS packages.
    backend_dirs = tuple(
        (repo_root / "apps" / b).resolve()
        for b in ("api", "worker", "gateway-go", "mcp-server")
    )
    frontend_roots = [repo_root / "apps" / app / "src" for app in _FRONTEND_APPS]
    packages_dir = repo_root / "packages"
    if packages_dir.is_dir():
        for pkg in sorted(packages_dir.iterdir()):
            if (pkg / "package.json").is_file() and (pkg / "src").is_dir():
                frontend_roots.append(pkg / "src")

    for src_root in frontend_roots:
        for path in _iter_ts_files(src_root):
            cleaned = _strip_comments(path.read_text(encoding="utf-8"))
            rel = path.relative_to(repo_root).as_posix()
            for line, spec in _extract_imports(cleaned):
                is_backend = any(marker in spec for marker in _BACKEND_IMPORT_MARKERS)
                if not is_backend and spec.startswith("."):
                    resolved = (path.parent / spec).resolve()
                    is_backend = any(
                        resolved == bdir or bdir in resolved.parents for bdir in backend_dirs
                    )
                if is_backend:
                    violations.append(
                        f"{rel}:{line}: frontend module must not import backend path '{spec}'"
                    )

    # 4b. No direct fetch("/api/...") in features or routes (must traverse @soymutdb/api-client).
    for app in ("web", "admin"):
        for sub in ("features", "routes"):
            for path in _iter_ts_files(repo_root / "apps" / app / "src" / sub):
                if path.name.endswith((".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx")):
                    continue
                cleaned = _strip_comments(path.read_text(encoding="utf-8"))
                match = _DIRECT_API_FETCH_RE.search(cleaned)
                if match:
                    line = cleaned.count("\n", 0, match.start()) + 1
                    rel = path.relative_to(repo_root).as_posix()
                    violations.append(
                        f"{rel}:{line}: direct /api fetch forbidden; route via @soymutdb/api-client"
                    )

    # 5. MVU core in packages/shared/src/mvu must stay framework-neutral.
    mvu_dir = repo_root / "packages" / "shared" / "src" / "mvu"
    for path in _iter_ts_files(mvu_dir):
        cleaned = _strip_comments(path.read_text(encoding="utf-8"))
        rel = path.relative_to(repo_root).as_posix()
        for line, spec in _extract_imports(cleaned):
            if _is_banned_model_import(spec):
                violations.append(
                    f"{rel}:{line}: framework-neutral MVU core must not import '{spec}'"
                )

    return violations


def self_test() -> int:
    failures = 0

    def _expect_caught(label: str, setup) -> None:
        nonlocal failures
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            feat = root / "apps" / "web" / "src" / "features" / "sample"
            feat.mkdir(parents=True, exist_ok=True)
            for fname in REQUIRED_FEATURE_FILES:
                (feat / fname).write_text("export {};\n", encoding="utf-8")
            setup(root, feat)
            got = check_repo(root)
            if not got:
                print(f"FAIL self-test: {label} was NOT caught")
                failures += 1
            else:
                print(f"PASS self-test: {label}")

    def _expect_clean(label: str, setup) -> None:
        nonlocal failures
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            feat = root / "apps" / "web" / "src" / "features" / "sample"
            feat.mkdir(parents=True, exist_ok=True)
            for fname in REQUIRED_FEATURE_FILES:
                (feat / fname).write_text("export {};\n", encoding="utf-8")
            setup(root, feat)
            got = check_repo(root)
            if got:
                print(f"FAIL self-test: {label} raised unexpected violations: {got}")
                failures += 1
            else:
                print(f"PASS self-test: {label}")

    _expect_clean(
        "valid MVU feature slice",
        lambda _r, f: (
            (f / "model.ts").write_text("export type Model = { count: number };\n", encoding="utf-8"),
            (f / "update.ts").write_text(
                "import { Cmd } from '@soymutdb/shared/mvu';\n"
                "export const update = (m: number) => [m + 1, Cmd.none()];\n",
                encoding="utf-8",
            ),
            (f / "view.tsx").write_text(
                "import { Button } from '@/lib/antd';\nexport const View = () => <Button />;\n",
                encoding="utf-8",
            ),
        ),
    )
    _expect_caught(
        "model imports react",
        lambda _r, f: (f / "model.ts").write_text(
            "import * as React from 'react';\n", encoding="utf-8"
        ),
    )
    _expect_caught(
        "update imports api-client",
        lambda _r, f: (f / "update.ts").write_text(
            "import { globalSearch } from '@soymutdb/api-client';\n", encoding="utf-8"
        ),
    )
    _expect_caught(
        "update accesses window",
        lambda _r, f: (f / "update.ts").write_text(
            "export const x = () => window.location.href;\n", encoding="utf-8"
        ),
    )
    _expect_caught(
        "view imports api-client",
        lambda _r, f: (f / "view.tsx").write_text(
            "import { globalSearch } from '@soymutdb/api-client';\n", encoding="utf-8"
        ),
    )
    _expect_caught(
        "view imports react-query",
        lambda _r, f: (f / "view.tsx").write_text(
            "import { useQuery } from '@tanstack/react-query';\n", encoding="utf-8"
        ),
    )
    _expect_caught(
        "feature missing effects.ts",
        lambda _r, f: (f / "effects.ts").unlink(),
    )
    _expect_caught(
        "frontend imports apps/api",
        lambda r, _f: (
            (r / "apps" / "web" / "src" / "bad.ts").write_text(
                "import { x } from '../../api/app/main';\n", encoding="utf-8"
            )
        ),
    )
    _expect_caught(
        "route performs direct fetch('/api/...')",
        lambda r, _f: (
            (r / "apps" / "web" / "src" / "routes").mkdir(parents=True, exist_ok=True),
            (r / "apps" / "web" / "src" / "routes" / "bad.tsx").write_text(
                "export const run = () => fetch('/api/v1/genes');\n", encoding="utf-8"
            ),
        ),
    )

    if failures:
        return 1
    print("OK (9 self-test cases)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo-root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        return self_test()
    violations = check_repo(args.repo_root)
    if violations:
        print("MVU & Frontend/Backend Isolation guard FAILED:")
        for item in violations:
            print(" - " + item)
        return 1
    print("MVU & Frontend/Backend Isolation guard passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
