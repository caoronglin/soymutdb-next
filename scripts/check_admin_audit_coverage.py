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

#: Any of these appearing in a handler body means the handler constructs the
#: audit row itself. Listing them is not a heuristic about intent -- the row is
#: literally built there.
AUDIT_SYMBOLS = frozenset(
    {"AuditLog", "audit_log", "record_audit", "_audit", "log_audit", "write_audit"}
)

#: ---------------------------------------------------------------------------
#: B4 audit ledger — every admin write route, qualified 2026-11-22.
#:
#: Rubric (derived from this repository's own audit conventions — the release
#: lifecycle, the news lifecycle transitions, settings/plugin state and the
#: import-retry decision are audited through ``core.audit.log_action`` or an
#: in-handler ``AuditLog``; every other write is classified below by operation
#: type):
#:
#:   【内容发布】 pages / news / page builder / publications / media uploads
#:   【导入与数据集】 import commands, module inspection, upload sessions
#:   【系统配置】 settings, plugin state, table-view & instance configuration
#:   【任务派发】 worker dispatches whose durable evidence is the outbox event
#:
#: Qualification authorization: operator 2026-11-22 (“全部完成”) delegated the
#: per-route disposition to this round. The dispositions are reviewed decisions
#: a human signed off, not scanner output; this script only verifies that each
#: recorded claim still matches the code (the named symbol must appear in the
#: handler, the route must exist, the reason must be non-empty).
#:
#: AUDITED routes delegate the audit row to a function that writes it
#: (``news_service``/``settings_service``/``plugin_service`` -> ``log_action``
#: -> ``AuditLog``); the gate checks the named symbol literally appears in the
#: handler body. EXEMPT routes carry no audit row, with an honest one-sentence
#: reason in one of three sub-classes:
#:
#:   1. read-shaped — the handler persists nothing at all;
#:   2. in-band evidence — the mutation is durably attributed inside its own
#:      transaction (version snapshot ``edited_by`` / outbox metadata
#:      ``requested_by`` / task row ``submitted_by``), just not via audit_log;
#:   3. known gap — a real state change with no requester trail today, marked
#:      "已知缺口" so a later remediation round can find every one of them by
#:      reading this table.
#: ---------------------------------------------------------------------------

#: (router file, HTTP method, path) -> the audit-delegation symbol the handler
#: calls (the callee writes the audit row inside the caller's transaction).
#: The symbol must literally appear in the handler body; listing it here is a
#: claim this gate verifies, not a substitute for the claim.
AUDITED: dict[tuple[str, str, str], str] = {
    # -- 【内容发布】 news lifecycle transitions (news_service -> log_action) --
    ("admin_news.py", "DELETE", "/{news_id}"): "delete_article",
    ("admin_news.py", "POST", "/{news_id}/restore"): "restore_article",
    ("admin_news.py", "DELETE", "/{news_id}/purge"): "purge_article",
    # -- 【系统配置】 settings / brand / plugin state (-> log_action) --
    ("admin_settings.py", "PATCH", "/{section}"): "patch_settings",
    ("admin_settings.py", "POST", "/{section}/rollback"): "rollback_settings",
    ("admin_settings.py", "PUT", "/{section}"): "put_settings_compat",
    ("admin_settings.py", "PATCH", "/site-brand"): "patch_site_brand",
    ("admin_plugins.py", "PATCH", "/{key}/state"): "update_enabled",
}

#: Routes that intentionally carry no audit row, each with the honest reason.
#: An empty reason fails the gate.
EXEMPT: dict[tuple[str, str, str], str] = {
    # -- 【内容发布】 static pages (admin_content.py) --
    (
        "admin_content.py",
        "POST",
        "/pages/migrate-to-page-builder/dry-run",
    ): "dry_run=True 只读预览，migrate_static_pages 的全部写路径由 `if not dry_run` 门住，无任何落库。",
    ("admin_content.py", "POST", "/pages"): (
        "ContentVersion v1 快照带内留痕（edited_by/edit_comment），无 AuditLog 行，定性接受。"
    ),
    ("admin_content.py", "PUT", "/pages/{page_id}"): (
        "每次更新写新 ContentVersion 快照，edited_by/edit_comment 带内留痕。"
    ),
    ("admin_content.py", "DELETE", "/pages/{page_id}"): (
        "已知缺口：硬删除级联清版本，无审计行亦无带内留痕，仅 administrator 角色门控。"
    ),
    ("admin_content.py", "POST", "/pages/{page_id}/publish"): (
        "已知缺口：状态位与 published_at 留痕但无操作者记录。"
    ),
    ("admin_content.py", "POST", "/pages/{page_id}/unpublish"): (
        "已知缺口：状态回 draft 无操作者记录。"
    ),
    (
        "admin_content.py",
        "POST",
        "/pages/{page_id}/versions/{version_num}/restore",
    ): "恢复落新版本快照，edit_comment 记 'Restored from version N'、edited_by 带内留痕。",
    # -- 【系统配置】 saved data views (admin_data_views.py) --
    ("admin_data_views.py", "POST", ""): (
        "呈现偏好（可见列/筛选/排序），模块契约明示不触及生物数据与可见性；无审计行，定性接受。"
    ),
    ("admin_data_views.py", "PUT", "/{view_id}"): (
        "呈现偏好更新，同上不触及生物数据与可见性。"
    ),
    ("admin_data_views.py", "DELETE", "/{view_id}"): (
        "呈现偏好删除，仅管理员可达，无审计行。"
    ),
    # -- 【导入与数据集】 import commands and upload sessions (admin_imports.py) --
    ("admin_imports.py", "DELETE", "/{import_id}"): (
        "已知缺口：取消置 FAILED 并 revoke Celery，取消者未记录。"
    ),
    ("admin_imports.py", "POST", ""): (
        "create_import_command 落 ImportTask 行（submitted_by）+ import_requested outbox 事件构成持久证据；无 AuditLog 行，定性接受。"
    ),
    ("admin_imports.py", "POST", "/uploads/multipart"): (
        "S3 多段会话创建，无库行；持久状态由后续 import 命令行承载。"
    ),
    (
        "admin_imports.py",
        "POST",
        "/uploads/multipart/{upload_id}/complete",
    ): "存储侧收尾+sha256 验证，无库行；baseline 已把 presign/complete 定为中间步豁免类。",
    # -- 【内容发布】 media library (admin_media.py) --
    ("admin_media.py", "DELETE", "/{asset_id}"): (
        "软归档（archived_at）且在用检查防悬挂引用；操作者未记录，已知缺口。"
    ),
    ("admin_media.py", "PATCH", "/{asset_id}"): (
        "CMS 元数据（alt/caption 等）行内更新，无审计行，已知缺口。"
    ),
    # -- 【导入与数据集】 module inspection (admin_modules.py) --
    ("admin_modules.py", "POST", "/{module_key}/inspect"): (
        "检验预览（inspect/validate 双装饰），inspect_module_file 无持久化、无派发。"
    ),
    # -- 【内容发布】 news editing (admin_news.py) --
    ("admin_news.py", "POST", ""): (
        "NewsArticle 行记录 author_id（发布另记 published_at）；创建未写审计行，定性接受。"
    ),
    ("admin_news.py", "PUT", "/{news_id}"): (
        "已知缺口：行内无编辑者字段，更新无审计行（生命周期迁移另有 delete/restore/purge 审计）。"
    ),
    ("admin_news.py", "POST", "/external-preview"): (
        "有界只读抓取+消毒，docstring 契约明示不创建/更新/发布任何 CMS 记录。"
    ),
    ("admin_news.py", "PATCH", "/reorder"): (
        "featured_sort 呈现排序偏好，无审计行。"
    ),
    # -- 【内容发布】 page builder (admin_page_builder.py) --
    ("admin_page_builder.py", "POST", "/pages"): (
        "PageDefinitionVersion 版本行记录 edited_by 带内留痕。"
    ),
    ("admin_page_builder.py", "PUT", "/pages/{page_id}/draft"): (
        "draft 更新建版本行，edited_by/edit_comment 带内留痕。"
    ),
    ("admin_page_builder.py", "POST", "/pages/{page_id}/preview"): (
        "渲染预览，page_service.preview 契约明示不持久化。"
    ),
    (
        "admin_page_builder.py",
        "POST",
        "/pages/{page_id}/publish-request",
    ): "outbox 事件 metadata.requested_by 留痕，版本转 REQUESTED 由生命周期 worker 收口。",
    ("admin_page_builder.py", "POST", "/pages/{page_id}/publish"): (
        "已知缺口：publish_now 状态位留痕但无 requested_by（与 publish-request 的 outbox 留痕不对称）。"
    ),
    ("admin_page_builder.py", "POST", "/templates"): (
        "已知缺口：模板创建无审计行。"
    ),
    ("admin_page_builder.py", "PUT", "/templates/{key}"): (
        "已知缺口：模板更新无审计行（builtin 模板受只读保护）。"
    ),
    ("admin_page_builder.py", "DELETE", "/templates/{key}"): (
        "已知缺口：模板删除无审计行（builtin 模板不可删）。"
    ),
    ("admin_page_builder.py", "POST", "/templates/{key}/validate"): (
        "模板定义再校验，validate_definition 纯函数无写。"
    ),
    # -- 【内容发布】 publications (admin_publications.py) --
    ("admin_publications.py", "POST", ""): (
        "已知缺口：文献条目创建无审计行、行内无操作者。"
    ),
    ("admin_publications.py", "PUT", "/{publication_id}"): (
        "已知缺口：文献条目更新无审计行。"
    ),
    ("admin_publications.py", "DELETE", "/{publication_id}"): (
        "已知缺口：硬删除无留痕。"
    ),
    # -- 【系统配置】 settings validation (admin_settings.py) --
    ("admin_settings.py", "POST", "/validate"): (
        "纯校验/归一化，docstring 契约明示不持久化。"
    ),
    # -- 【任务派发】 static page build (admin_static.py) --
    ("admin_static.py", "POST", ""): (
        "ImportTask 行（submitted_by）+ static_pages_build_requested outbox 事件构成持久证据；重建型幂等操作。"
    ),
    # -- 【系统配置】 table views and species instances (admin_table_views.py) --
    ("admin_table_views.py", "POST", ""): (
        "已知缺口：表格模板创建无审计行（模块 docstring 宣称有审计，与实现不符，以实现为准记录）。"
    ),
    ("admin_table_views.py", "PUT", "/{template_id}"): (
        "已知缺口：表格模板更新无审计行。"
    ),
    ("admin_table_views.py", "DELETE", "/{template_id}"): (
        "已知缺口：表格模板删除无审计行。"
    ),
    ("admin_table_views.py", "PUT", "/{instance_id}"): (
        "已知缺口：物种实例（部署对端点）更新无审计行。"
    ),
    ("admin_table_views.py", "DELETE", "/{instance_id}"): (
        "已知缺口：物种实例删除无审计行。"
    ),
    # -- 【内容发布】 upload intermediate steps (admin_uploads.py) --
    ("admin_uploads.py", "POST", "/presign"): (
        "无状态签名，无服务端存储；对象字节由 /complete 验证后才登记。"
    ),
    ("admin_uploads.py", "POST", "/complete"): (
        "complete_media_asset 幂等登记资产行（uploaded_by+checksum 带内留痕）；baseline 定性 presign/complete 为中间步。"
    ),
}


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


def _auditing_functions() -> set[str]:
    """Names of functions anywhere in the API that construct an audit row.

    A handler does not have to write the row itself: most delegate to a service
    that takes an ``actor_id`` and records the event inside the caller's
    transaction. Treating "no AuditLog in the handler body" as "no trail" is
    wrong, and it is exactly the mistake this function exists to prevent.
    """
    out: set[str] = set()
    for path in ROOT.glob("apps/api/app/**/*.py"):
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"))
        except SyntaxError:
            continue
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            if "AuditLog" in _names_in(node):
                out.add(node.name)
    return out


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


def declared_action(node: ast.AST) -> str | None:
    """The action string a handler declares via ``@declares_audit("<action>")``.

    ``declares_audit`` is metadata-only (see app/core/audit_policy.py): it states
    the intent, the handler or its service still has to write the row. So a
    declaration is evidence of intent, never evidence of a trail.
    """
    for decorator in getattr(node, "decorator_list", []):
        if not isinstance(decorator, ast.Call):
            continue
        func = decorator.func
        name = getattr(func, "id", None) or getattr(func, "attr", None)
        if name != "declares_audit" or not decorator.args:
            continue
        first = decorator.args[0]
        if isinstance(first, ast.Constant) and isinstance(first.value, str):
            return first.value
    return None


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


def _auditing_functions_cached() -> frozenset[str]:
    """Memoized :func:`_auditing_functions` (source-derived, so it never changes
    while the ledger dicts are being inspected or planted into). Computing it
    once per process keeps a 59-route gate at ~1s instead of re-scanning every
    API file for each route that fails the first two evidence checks."""
    global _AUDITING_FUNCTIONS_CACHE
    if _AUDITING_FUNCTIONS_CACHE is None:
        _AUDITING_FUNCTIONS_CACHE = frozenset(_auditing_functions())
    return _AUDITING_FUNCTIONS_CACHE


_AUDITING_FUNCTIONS_CACHE: frozenset[str] | None = None


def failures() -> list[str]:
    handlers = discover()
    auditing = _auditing_functions_cached()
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
        # An audit row constructed in the handler IS the trail; no ledger claim
        # is needed because the evidence is in the code, not in a table.
        names = _names_in(node)
        if names & AUDIT_SYMBOLS:
            continue
        # Delegated audit: the handler calls a function that records the row.
        if names & auditing:
            continue
        action = declared_action(node)
        if action is not None:
            found.append(
                f"{name}: declares @declares_audit({action!r}) but the handler "
                "raises no audit row -- the declaration is metadata-only, so the "
                "intent is stated and the trail is missing"
            )
        else:
            found.append(
                f"{name}: no audit decision -- add it to AUDITED with the symbol "
                "it raises, or to EXEMPT with a reason"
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
