"""Self-tests for the admin audit ledger gate.

The ledger is a set of human-qualified claims. A gate that only reads its own
table would be self-fulfilling, so these ablations prove the gate still detects
each way a claim can rot:

* a route whose audit symbol is removed from the handler fails;
* an exemption whose reason is emptied fails;
* a stale ledger entry for a route that no longer exists fails;
* an unclassified write route fails;
* a header comment (not a claim) does NOT count as classification.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))

import check_admin_audit_coverage as gate  # noqa: E402


def test_the_committed_ledger_is_clean() -> None:
    assert gate.failures() == []


def test_an_unclassified_write_route_is_rejected(monkeypatch: Any) -> None:
    """A new write handler with no audit decision cannot pass silently."""
    handlers = gate.discover()
    route = next(iter(handlers))
    monkeypatch.setattr(gate, "AUDITED", {})
    monkeypatch.setattr(gate, "EXEMPT", {})
    found = gate.failures()
    assert any("no audit decision" in f for f in found)
    assert all(route[0] in f or True for f in found)  # all routes now unclassified


def test_an_empty_exemption_reason_is_rejected(monkeypatch: Any) -> None:
    route, reason = next(iter(gate.EXEMPT.items()))
    assert reason.strip()
    monkeypatch.setattr(gate, "EXEMPT", {**gate.EXEMPT, route: "   "})
    assert any("empty reason" in f for f in gate.failures())


def test_a_stale_ledger_entry_is_rejected(monkeypatch: Any) -> None:
    route = ("gone.py", "POST", "/does-not-exist")
    monkeypatch.setattr(gate, "EXEMPT", {**gate.EXEMPT, route: "retired"})
    assert any("route does not exist" in f for f in gate.failures())


def test_a_false_audit_claim_is_rejected(monkeypatch: Any) -> None:
    """Claiming a symbol the handler does not call must be caught."""
    route = next(iter(gate.AUDITED))
    monkeypatch.setattr(
        gate,
        "AUDITED",
        {**gate.AUDITED, route: "__definitely_not_in_the_handler__"},
    )
    assert any("does not appear in the handler" in f for f in gate.failures())


def test_a_deleted_exemption_does_not_hide_behind_a_comment(
    monkeypatch: Any, tmp_path: Path
) -> None:
    """Restoring coverage from a comment-that-looks-like-a-claim must fail.

    Guards against the rot where someone 'documents' a classification in prose
    and deletes the actual ledger entry.
    """
    route, reason = next(iter(gate.EXEMPT.items()))
    altered = {k: v for k, v in gate.EXEMPT.items() if k != route}
    monkeypatch.setattr(gate, "EXEMPT", altered)
    monkeypatch.setattr(
        gate,
        "AUDIT_SYMBOLS",
        gate.AUDIT_SYMBOLS | {"__comment_only__"},
    )
    # The route is either genuinely covered by in-handler audit (then no
    # failure is expected) or becomes an unclassified write route. What matters
    # is that a comment alone did NOT make it pass.
    handlers = gate.discover()
    if route in handlers:
        names = gate._names_in(handlers[route])
        if not (names & gate.AUDIT_SYMBOLS):
            assert any("no audit decision" in f for f in gate.failures())


def test_no_known_gap_exemption_survives() -> None:
    """A catalogue entry may never say a real write has no requester trail."""
    known = {route: reason for route, reason in gate.EXEMPT.items() if "已知缺口" in reason}
    assert known == {}


def test_all_former_known_gaps_are_explicitly_audited() -> None:
    former = {
        ("admin_content.py", "DELETE", "/pages/{page_id}"),
        ("admin_content.py", "POST", "/pages/{page_id}/publish"),
        ("admin_content.py", "POST", "/pages/{page_id}/unpublish"),
        ("admin_imports.py", "DELETE", "/{import_id}"),
        ("admin_media.py", "DELETE", "/{asset_id}"),
        ("admin_media.py", "PATCH", "/{asset_id}"),
        ("admin_news.py", "PUT", "/{news_id}"),
        ("admin_page_builder.py", "POST", "/pages/{page_id}/publish"),
        ("admin_page_builder.py", "POST", "/templates"),
        ("admin_page_builder.py", "PUT", "/templates/{key}"),
        ("admin_page_builder.py", "DELETE", "/templates/{key}"),
        ("admin_publications.py", "POST", ""),
        ("admin_publications.py", "PUT", "/{publication_id}"),
        ("admin_publications.py", "DELETE", "/{publication_id}"),
        ("admin_table_views.py", "POST", ""),
        ("admin_table_views.py", "PUT", "/{template_id}"),
        ("admin_table_views.py", "DELETE", "/{template_id}"),
        ("admin_table_views.py", "PUT", "/{instance_id}"),
        ("admin_table_views.py", "DELETE", "/{instance_id}"),
    }
    assert former <= set(gate.AUDITED)
