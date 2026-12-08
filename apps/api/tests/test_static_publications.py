"""Tests for the immutable multi-target static publication service (Phase 3).

Covers:
- target-scoped monotonically increasing publication ids
- status state machine and transition validation
- stale-job superseding (later request wins)
- rollback relation
- failure never changes the published pointer (service does not promote)
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.publication import (
    PublicationStatus,
    PublicationTarget,
    StaticPublication,
    transition_allowed,
)
from app.services.publication_service import (
    InvalidTransition,
    PublicationError,
    TargetNotConfigured,
    mark_superseded,
    record_published,
    request_publication,
    rollback,
    should_promote,
    transition,
)


class _Result:
    def __init__(self, rows):
        self.rows = rows

    def scalar_one_or_none(self):
        return self.rows[0] if self.rows else None

    def scalars(self):
        return self

    def all(self):
        return self.rows

    def __iter__(self):
        return iter(self.rows)


class _FakeDb:
    def __init__(self):
        self.publications: list[Any] = []
        self.leases: dict[str, Any] = {}
        self.counters: dict[str, Any] = {}
        self.audit: list[Any] = []
        self.outbox: list[Any] = []
        # Releases the request gate resolves against. A publication request is
        # only allowed for a release in a published state.
        self.releases: list[Any] = [_release(1, "published")]
        self._seq: int = 0

    def _next_id(self) -> int:
        self._seq += 1
        return self._seq

    def add(self, value):
        name = value.__class__.__name__
        if name == "StaticPublication":
            if getattr(value, "id", None) is None:
                object.__setattr__(value, "id", self._next_id())
            self.publications.append(value)
        elif name == "PublicationCounter":
            self.counters[value.target] = value
        elif name == "PublicationTargetLease":
            self.leases[value.target] = value
        elif name == "AuditLog":
            self.audit.append(value)
        else:
            self.outbox.append(value)

    async def flush(self):
        return None

    async def execute(self, stmt) -> Any:
        text = str(stmt)
        params = stmt.compile().params

        def param(name: str):
            if name in params:
                return params[name]
            return next(
                (value for key, value in params.items() if key.startswith(f"{name}_")),
                None,
            )

        if "publication_counters" in text:
            vals = list(self.counters.values())
            target = param("target")
            if target is not None:
                vals = [row for row in vals if row.target == target]
            return _Result(vals)
        if "publication_target_leases" in text:
            vals = list(self.leases.values())
            target = param("target")
            if target is not None:
                vals = [row for row in vals if row.target == target]
            return _Result(vals)
        if "static_publications" in text:
            vals = list(self.publications)
            row_id = param("id")
            if row_id is not None:
                vals = [row for row in vals if row.id == row_id]
            target = param("target")
            if target is not None:
                vals = [row for row in vals if row.target == target]
            return _Result(vals)
        if "releases" in text:
            vals = list(self.releases)
            row_id = param("id")
            if row_id is not None:
                vals = [row for row in vals if row.id == row_id]
            return _Result(vals)
        return _Result([])

    async def scalar(self, stmt):
        result = await self.execute(stmt)
        return result.scalar_one_or_none()


@pytest.fixture(autouse=True)
def _configured_publication_target(monkeypatch):
    from app.services import publication_service

    monkeypatch.setattr(
        publication_service,
        "get_target_config",
        lambda target: SimpleNamespace(
            is_configured=True,
            supports_rollback=(target == PublicationTarget.LOCAL),
        ),
    )


def _session(db: _FakeDb) -> AsyncSession:
    """Narrow cast for the test double's deliberately partial DB surface."""
    return cast(AsyncSession, db)


def _release(release_id: int, status: str):
    """Minimal release row for the publication request gate."""
    return SimpleNamespace(id=release_id, status=status, version=f"v{release_id}")


def _pub(pub_id: int, target: str, status: str, release_id: int = 1) -> StaticPublication:
    return cast(
        StaticPublication,
        SimpleNamespace(
            id=pub_id,
            publication_id=pub_id,
            target=target,
            status=status,
            release_id=release_id,
            page_definition_version=None,
            manifest_digest=None,
            artifact_url=None,
            remote_id=None,
            previous_publication_id=None,
            evidence=None,
            error_message=None,
            requested_by=None,
            superseded_by_publication_id=None,
        ),
    )


# ---------------------------------------------------------------------------
# State machine
# ---------------------------------------------------------------------------


def test_transition_allowed_forward_path() -> None:
    path = [
        PublicationStatus.REQUESTED,
        PublicationStatus.BUILDING,
        PublicationStatus.VALIDATING,
        PublicationStatus.DEPLOYING,
        PublicationStatus.PUBLISHED,
    ]
    for a, b in zip(path, path[1:]):
        assert transition_allowed(a, b)


def test_transition_rejects_terminal_and_backwards() -> None:
    assert not transition_allowed(PublicationStatus.FAILED, PublicationStatus.BUILDING)
    assert not transition_allowed(PublicationStatus.PUBLISHED, PublicationStatus.DEPLOYING)
    assert transition_allowed(PublicationStatus.PUBLISHED, PublicationStatus.ROLLED_BACK)


def test_transition_rejects_invalid_jump() -> None:
    # transition_allowed() is a pure predicate: a bad jump returns False.
    assert not transition_allowed(PublicationStatus.REQUESTED, PublicationStatus.PUBLISHED)


@pytest.mark.asyncio
async def test_transition_raises_on_invalid() -> None:
    db = _FakeDb()
    p = _pub(1, "local", PublicationStatus.REQUESTED.value)
    db.publications = [p]
    with pytest.raises(InvalidTransition):
        await transition(_session(db), 1, PublicationStatus.PUBLISHED)


# ---------------------------------------------------------------------------
# request_publication: monotonic target-scoped ids + dispatch
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_request_publication_allocs_and_dispatches(monkeypatch):
    from app.services import publication_service

    dispatched = []

    async def fake_enqueue(db, **kwargs):
        dispatched.append(kwargs)
        return SimpleNamespace(id="e1")

    monkeypatch.setattr(publication_service, "enqueue_task_event", fake_enqueue)

    db = _FakeDb()
    db.releases = [_release(5, "published")]
    pub = await request_publication(
        _session(db), target=PublicationTarget.LOCAL, release_id=5, actor_id="admin"
    )
    assert pub.target == "local"
    assert pub.status == "requested"
    assert pub.publication_id == 1
    assert len(dispatched) == 1
    assert dispatched[0]["task_name"].endswith("build_static_release")
    assert dispatched[0]["kwargs"]["release_id"] == 5


@pytest.mark.asyncio
async def test_request_publication_monotonic_per_target(monkeypatch):
    from app.services import publication_service

    async def fake_enqueue(db, **kwargs):
        return SimpleNamespace(id="e1")

    monkeypatch.setattr(publication_service, "enqueue_task_event", fake_enqueue)
    db = _FakeDb()
    db.releases = [_release(1, "published"), _release(2, "published")]
    p1 = await request_publication(
        _session(db), target=PublicationTarget.LOCAL, release_id=1, actor_id="a"
    )
    p2 = await request_publication(
        _session(db), target=PublicationTarget.LOCAL, release_id=2, actor_id="a"
    )
    assert p1.publication_id == 1
    assert p2.publication_id == 2


# ---------------------------------------------------------------------------
# record_published: rollback relation + terminal guard
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_record_published_links_previous() -> None:
    db = _FakeDb()
    first = _pub(1, "local", PublicationStatus.PUBLISHED.value)
    second = _pub(2, "local", PublicationStatus.DEPLOYING.value)
    db.publications = [first, second]
    db.leases["local"] = SimpleNamespace(
        target="local", latest_publication_id=2, current_publication_id=1
    )

    out = await record_published(_session(db), 2, remote_id="deploy:2", evidence={"ok": True})
    assert out.status == PublicationStatus.PUBLISHED.value
    assert out.remote_id == "deploy:2"
    assert out.previous_publication_id == 1
    assert db.leases["local"].current_publication_id == 2


@pytest.mark.asyncio
async def test_transition_marks_superseded() -> None:
    db = _FakeDb()
    p = _pub(1, "cloudflare_pages", PublicationStatus.DEPLOYING.value)
    db.publications = [p]
    out = await mark_superseded(_session(db), 1, by_publication_id=2)
    assert out.status == PublicationStatus.SUPERSEDED.value
    assert out.superseded_by_publication_id == 2


# ---------------------------------------------------------------------------
# rollback
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_rollback_requires_published_and_reason() -> None:
    db = _FakeDb()
    first = _pub(1, "local", PublicationStatus.PUBLISHED.value)
    first.remote_id = "deploy:1"
    first.manifest_digest = "a" * 64
    current = _pub(2, "local", PublicationStatus.PUBLISHED.value)
    current.remote_id = "deploy:2"
    current.previous_publication_id = 1
    db.publications = [first, current]
    db.leases["local"] = SimpleNamespace(
        target="local", latest_publication_id=2, current_publication_id=2
    )
    with pytest.raises(PublicationError, match="reason"):
        await rollback(_session(db), 2, actor_id="a", reason="  ")
    out = await rollback(_session(db), 2, actor_id="a", reason="bad release")
    assert out.status == PublicationStatus.PUBLISHED.value
    assert out.evidence is not None
    rollback_evidence = out.evidence["rollback"]
    assert isinstance(rollback_evidence, dict)
    assert rollback_evidence["status"] == "requested"
    assert db.leases["local"].current_publication_id == 2
    assert db.audit[-1].action == "static_publication_rollback_requested"
    assert db.outbox[-1].payload["task_name"].endswith("rollback_static_publication")
    assert db.outbox[-1].payload["kwargs"]["previous_publication_id"] == 1
    assert db.outbox[-1].payload["kwargs"]["previous_remote_id"] == "deploy:1"
    with pytest.raises(PublicationError, match="already in progress"):
        await rollback(_session(db), 2, actor_id="a", reason="duplicate")


@pytest.mark.asyncio
async def test_rollback_rejects_non_live_publication() -> None:
    db = _FakeDb()
    historical = _pub(1, "local", PublicationStatus.PUBLISHED.value)
    historical.remote_id = "deploy:1"
    current = _pub(2, "local", PublicationStatus.PUBLISHED.value)
    current.remote_id = "deploy:2"
    current.previous_publication_id = 1
    db.publications = [historical, current]
    db.leases["local"] = SimpleNamespace(
        target="local", latest_publication_id=2, current_publication_id=2
    )
    with pytest.raises(PublicationError, match="current live deployment"):
        await rollback(_session(db), 1, actor_id="a", reason="stale")


@pytest.mark.asyncio
async def test_request_rejects_unconfigured_target(monkeypatch) -> None:
    from app.services import publication_service

    monkeypatch.setattr(
        publication_service,
        "get_target_config",
        lambda target: SimpleNamespace(is_configured=False, supports_rollback=True),
    )
    with pytest.raises(TargetNotConfigured, match="not configured"):
        await request_publication(
            _session(_FakeDb()), target=PublicationTarget.LOCAL, release_id=1, actor_id="a"
        )


@pytest.mark.asyncio
async def test_rollback_rejects_non_published() -> None:
    db = _FakeDb()
    p = _pub(1, "local", PublicationStatus.FAILED.value)
    db.publications = [p]
    with pytest.raises(PublicationError, match="published"):
        await rollback(_session(db), 1, actor_id="a", reason="x")


# ---------------------------------------------------------------------------
# should_promote stale-job guard
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_should_promote_false_when_superseded() -> None:
    db = _FakeDb()
    p = _pub(1, "github_pages", PublicationStatus.DEPLOYING.value)
    db.publications = [p]

    # Simulate a newer latest request: lease says latest == 2, pub == 1.
    class _LeaseResult:
        def scalar_one_or_none(self):
            return 2

    async def _execute(stmt):
        if "publication_target_leases" in str(stmt):
            return _LeaseResult()
        return _Result([p])

    setattr(db, "execute", _execute)
    assert await should_promote(_session(db), 1) is False


def test_redacted_targets_declares_supports_rollback() -> None:
    from app.services.publication_targets import redacted_targets

    by_target = {entry["target"]: entry for entry in redacted_targets()}
    assert by_target["local"]["supports_rollback"] is True
    assert by_target["github_pages"]["supports_rollback"] is False
    assert by_target["cloudflare_pages"]["supports_rollback"] is False


@pytest.mark.asyncio
@pytest.mark.parametrize("target", ["github_pages", "cloudflare_pages"])
async def test_rollback_rejects_unsupported_remote_targets(target: str) -> None:
    db = _FakeDb()
    previous = _pub(1, target, PublicationStatus.PUBLISHED.value)
    previous.remote_id = "deploy:1"
    current = _pub(2, target, PublicationStatus.PUBLISHED.value)
    current.remote_id = "deploy:2"
    current.previous_publication_id = 1
    db.publications = [previous, current]
    db.leases[target] = SimpleNamespace(
        target=target, latest_publication_id=2, current_publication_id=2
    )
    with pytest.raises(PublicationError, match="does not support rollback"):
        await rollback(_session(db), 2, actor_id="a", reason="remote rollback check")
