"""PostgreSQL coverage for the static-publication live pointer and rollback request."""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from app.models.auth import AuditLog
from app.models.content import Release, ReleaseStatus
from app.models.outbox import OutboxEvent
from app.models.publication import (
    PublicationStatus,
    PublicationTarget,
    PublicationTargetLease,
    StaticPublication,
)
from app.services import publication_service
from app.services.publication_service import (
    PublicationError,
    record_published,
    request_publication,
    rollback,
)


@pytest.fixture(autouse=True)
def _configured_local(monkeypatch):
    monkeypatch.setattr(
        publication_service,
        "get_target_config",
        lambda target: type(
            "Target",
            (),
            {
                "is_configured": True,
                "supports_rollback": target == PublicationTarget.LOCAL,
            },
        )(),
    )


async def _published_release(db) -> Release:
    release = Release(version="v5.pub", name="Publication test", status=ReleaseStatus.PUBLISHED)
    db.add(release)
    await db.flush()
    return release


async def _publish(db, publication_id: int, *, remote_id: str) -> None:
    """Walk the real state machine up to ``published`` and record the remote id."""
    for status in (
        PublicationStatus.BUILDING,
        PublicationStatus.VALIDATING,
        PublicationStatus.DEPLOYING,
    ):
        await publication_service.transition(db, publication_id, status)
    await record_published(db, publication_id, remote_id=remote_id)


@pytest.mark.asyncio
async def test_live_pointer_rollback_request_and_outbox_are_atomic(db_session) -> None:
    release = await _published_release(db_session)
    first = await request_publication(
        db_session, target=PublicationTarget.LOCAL, release_id=release.id, actor_id=None
    )
    await _publish(db_session, first.id, remote_id="local:first")
    second = await request_publication(
        db_session, target=PublicationTarget.LOCAL, release_id=release.id, actor_id=None
    )
    await _publish(db_session, second.id, remote_id="local:second")

    lease = await db_session.scalar(
        select(PublicationTargetLease).where(PublicationTargetLease.target == "local")
    )
    assert lease is not None
    assert lease.current_publication_id == second.id
    assert second.previous_publication_id == first.id

    requested = await rollback(db_session, second.id, actor_id=None, reason="bad output")
    assert requested.status == PublicationStatus.PUBLISHED.value
    assert requested.evidence is not None
    assert requested.evidence["rollback"]["status"] == "requested"
    assert lease.current_publication_id == second.id

    events = list(
        (
            await db_session.execute(
                select(OutboxEvent).where(
                    OutboxEvent.aggregate_id == str(second.id),
                    OutboxEvent.event_type == "static_publish_rollback_requested",
                )
            )
        ).scalars()
    )
    assert len(events) == 1
    assert events[0].payload["task_name"].endswith("rollback_static_publication")
    assert events[0].payload["kwargs"]["previous_publication_id"] == first.id
    assert events[0].payload["kwargs"]["previous_remote_id"] == "local:first"

    audits = list(
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.action == "static_publication_rollback_requested",
                    AuditLog.resource_id == str(second.id),
                )
            )
        ).scalars()
    )
    assert len(audits) == 1

    with pytest.raises(PublicationError, match="already in progress"):
        await rollback(db_session, second.id, actor_id=None, reason="duplicate")
    with pytest.raises(PublicationError, match="rollback is in progress"):
        await request_publication(
            db_session, target=PublicationTarget.LOCAL, release_id=release.id, actor_id=None
        )


@pytest.mark.asyncio
async def test_rollback_refuses_a_historical_publication(db_session) -> None:
    release = await _published_release(db_session)
    first = await request_publication(
        db_session, target=PublicationTarget.LOCAL, release_id=release.id, actor_id=None
    )
    await _publish(db_session, first.id, remote_id="local:first")
    second = await request_publication(
        db_session, target=PublicationTarget.LOCAL, release_id=release.id, actor_id=None
    )
    await _publish(db_session, second.id, remote_id="local:second")

    with pytest.raises(PublicationError, match="current live deployment"):
        await rollback(db_session, first.id, actor_id=None, reason="stale")

    live = await db_session.scalar(
        select(StaticPublication).where(StaticPublication.id == second.id)
    )
    assert live is not None
    assert live.status == PublicationStatus.PUBLISHED.value
    count = await db_session.scalar(
        select(func.count())
        .select_from(OutboxEvent)
        .where(OutboxEvent.event_type == "static_publish_rollback_requested")
    )
    assert count == 0
