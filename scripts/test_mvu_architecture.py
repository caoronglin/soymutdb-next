"""Regression tests for scripts/check_mvu_architecture.py."""

from __future__ import annotations

from pathlib import Path

from scripts.check_mvu_architecture import REQUIRED_FEATURE_FILES, check_repo, self_test


def _make_clean_feature(root: Path, app: str = "web", name: str = "demo") -> Path:
    feat = root / "apps" / app / "src" / "features" / name
    feat.mkdir(parents=True, exist_ok=True)
    for filename in REQUIRED_FEATURE_FILES:
        (feat / filename).write_text("export {};\n", encoding="utf-8")
    return feat


def test_self_test_passes() -> None:
    assert self_test() == 0


def test_repo_passes_mvu_architecture_guard() -> None:
    repo_root = Path(__file__).resolve().parents[1]
    assert check_repo(repo_root) == []


def test_blocks_impure_model_and_update(tmp_path: Path) -> None:
    feat = _make_clean_feature(tmp_path)
    (feat / "model.ts").write_text("import { Button } from '@/lib/antd';\n", encoding="utf-8")
    (feat / "update.ts").write_text("export const go = () => fetch('/api/v1/x');\n", encoding="utf-8")
    violations = check_repo(tmp_path)
    assert any("pure MVU model.ts must not import '@/lib/antd'" in v for v in violations)
    assert any("pure MVU update.ts must not use fetch() call" in v for v in violations)


def test_blocks_view_api_or_query_imports(tmp_path: Path) -> None:
    feat = _make_clean_feature(tmp_path, app="admin", name="pubs")
    (feat / "view.tsx").write_text(
        "import { useQuery } from '@tanstack/react-query';\n"
        "import { listStaticPublications } from '@soymutdb/api-client';\n",
        encoding="utf-8",
    )
    violations = check_repo(tmp_path)
    assert any("pure MVU view.tsx must not import '@tanstack/react-query'" in v for v in violations)
    assert any("pure MVU view.tsx must not import '@soymutdb/api-client'" in v for v in violations)


def test_blocks_backend_cross_imports_and_raw_api_fetch(tmp_path: Path) -> None:
    routes = tmp_path / "apps" / "web" / "src" / "routes"
    routes.mkdir(parents=True, exist_ok=True)
    (routes / "leak.tsx").write_text(
        "import { x } from '../../../api/app/core/config';\n"
        "export async function load() { return fetch('/api/v1/search'); }\n",
        encoding="utf-8",
    )
    violations = check_repo(tmp_path)
    assert any("frontend module must not import backend path" in v for v in violations)
    assert any("direct /api fetch forbidden" in v for v in violations)
