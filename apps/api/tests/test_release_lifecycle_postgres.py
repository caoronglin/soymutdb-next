"""The release lifecycle runs end to end against a real PostgreSQL.

The service unit tests exercise `release_service` against a fake session and
therefore can only prove the transitions the fake was built to allow. This file
closes the loop on the real thing: one schema, the real tables created from the
real models, and the full sequence -- create, validate, ready, a refused
publication, a successful publication, and a rollback that restores the
previous pointer -- with the audit trail and the outbox event asserted in the
database afterwards.

Requires ``SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL`` (an asyncpg URL to a
disposable PostgreSQL); skips otherwise, following the same convention as
``test_variant_public_visibility_postgres.py``.
"""

from __future__ import annotations

import os
import uuid
from datetime import UTC, datetime
from typing import cast

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from sqlalchemy.schema import CreateSchema, DropSchema

from app.models.auth import AuditLog
from app.models.base import Base
from app.models.content import Release, ReleaseStatus
from app.models.data_publishing import (
    ActiveRelease,
    DataSet,
    ImportStatus,
    ReleaseDataSet,
)
from app.models.outbox import OutboxEvent
from app.models.variant import MutantLine
from app.services.release_service import (
    ReleaseNotReady,
    mark_release_ready,
    publish_release,
    rollback_release,
    validate_release,
)

pytestmark = pytest.mark.asyncio

_PAST = datetime(2026, 1, 1, tzinfo=UTC)
_MANIFEST = {"version": "2.0.0", "provenance": {"source": "closed-loop-test"}}
_READINESS = {"jbrowse": True, "blast": True, "downloads": True, "api": True}


@pytest.fixture
async def lifecycle_env(monkeypatch):
    """A throwaway schema with the real models and a seeded prior release."""
    url = os.environ.get("SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL")
    if not url:
        pytest.skip("SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL is required")

    # The test is about the database transitions; cache invalidation is a
    # fail-soft side effect and is deliberately kept out of it.
    async def _no_cache_invalidation(*args, **kwargs) -> int:
        return 0

    monkeypatch.setattr("app.services.release_service.delete_prefix", _no_cache_invalidation)

    schema = "release_lifecycle_" + uuid.uuid4().hex[:12]
    # Only the throwaway schema is on the search path. Including `public`
    # makes metadata.create_all() see the session fixture's public tables and
    # skip creating the isolated copies; the lifecycle writes would then land
    # in the shared fixture and leak the fixed id=1 pointer into later tests.
    engine = create_async_engine(
        url,
        poolclass=NullPool,
        connect_args={"server_settings": {"search_path": schema}},
    )
    async with engine.begin() as conn:
        # CreateSchema / DropSchema quote the identifier themselves: there is
        # no interpolated SQL string anywhere in this file.
        await conn.execute(CreateSchema(schema))
        await conn.run_sync(Base.metadata.create_all)

    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async with sessions() as db:
        prior = Release(
            version="1.0.0",
            name="closed-loop prior",
            status=ReleaseStatus.PUBLISHED.value,
            active_at=_PAST,
            manifest={"version": "1.0.0", "provenance": {"source": "closed-loop-test"}},
        )
        db.add(prior)
        await db.flush()
        db.add(ActiveRelease(id=1, release_id=prior.id))
        await db.commit()
        prior_id = prior.id

    yield {"sessions": sessions, "prior_id": prior_id}

    async with engine.begin() as conn:
        await conn.execute(DropSchema(schema, cascade=True))
    await engine.dispose()


async def _seed_draft_release(sessions, version: str) -> int:
    """One draft release with a READY data set whose objects are complete."""
    async with sessions() as db:
        release = Release(version=version, name=f"closed-loop {version}")
        db.add(release)
        await db.flush()
        dataset = DataSet(
            type="genes",
            status=ImportStatus.READY.value,
            source_objects=[{"sha256": "a" * 64, "etag": '"etag-1"'}],
        )
        db.add(dataset)
        await db.flush()
        db.add(ReleaseDataSet(release_id=release.id, data_set_id=dataset.id))
        await db.commit()
        return release.id


async def _pointer_release_id(sessions) -> int | None:
    async with sessions() as db:
        pointer = (
            await db.execute(select(ActiveRelease).where(ActiveRelease.id == 1))
        ).scalar_one()
        return cast(int | None, pointer.release_id)


async def _release_status(sessions, release_id: int) -> str:
    async with sessions() as db:
        release = (await db.execute(select(Release).where(Release.id == release_id))).scalar_one()
        return cast(str, release.status)


async def _audit_actions(sessions, release_id: int) -> list[str]:
    async with sessions() as db:
        rows = (
            await db.execute(
                select(AuditLog.action)
                .where(AuditLog.resource_type == "release")
                .where(AuditLog.resource_id == str(release_id))
                .order_by(AuditLog.id)
            )
        ).scalars()
        return list(rows)


async def test_the_full_lifecycle_transitions_and_audits(lifecycle_env):
    sessions = lifecycle_env["sessions"]
    prior_id = lifecycle_env["prior_id"]

    release_id = await _seed_draft_release(sessions, "2.0.0")

    # draft -> validated
    async with sessions() as db:
        release = await validate_release(db, release_id=release_id, actor_id=None)
        await db.commit()
        assert release.status == ReleaseStatus.VALIDATED.value

    # validated -> ready, with the readiness evidence recorded in the manifest
    async with sessions() as db:
        release = await mark_release_ready(
            db,
            release_id=release_id,
            actor_id=None,
            manifest=_MANIFEST,
            readiness=_READINESS,
        )
        await db.commit()
        assert release.status == ReleaseStatus.READY.value
        manifest = release.manifest
        assert manifest is not None
        assert manifest["readiness"] == _READINESS

    # ready -> published: moves the pointer, keeps the prior release findable
    async with sessions() as db:
        published = await publish_release(
            db, release_id=release_id, actor_id=None, reason="closed-loop publish"
        )
        await db.commit()
        assert published.status == ReleaseStatus.PUBLISHED.value
        assert published.active_at is not None

    assert await _pointer_release_id(sessions) == release_id
    assert await _release_status(sessions, prior_id) == ReleaseStatus.PUBLISHED.value

    # published -> rolled back: pointer restored, reason recorded
    # rollback_release returns (previous, current): the restored release
    # first, the rolled-back one second.
    async with sessions() as db:
        restored, rolled_back = await rollback_release(
            db, release_id=release_id, actor_id=None, reason="closed-loop rollback"
        )
        await db.commit()
        assert rolled_back.status == ReleaseStatus.ROLLED_BACK.value
        assert rolled_back.rolled_back_at is not None
        assert restored.id == prior_id

    assert await _pointer_release_id(sessions) == prior_id

    # Every transition left its own audit row, in order.
    assert await _audit_actions(sessions, release_id) == [
        "release_validated",
        "release_ready",
        "release_published",
        "release_rolled_back",
    ]

    # Both pointer moves enqueued their event in the same transaction: the
    # publication pointed at the new release, the rollback pointed back.
    async with sessions() as db:
        events = (
            await db.execute(select(OutboxEvent).where(OutboxEvent.aggregate_id == str(release_id)))
        ).scalars()
        events = list(events)
    assert [e.event_type for e in events] == [
        "release_pointer_changed",
        "release_pointer_changed",
    ]
    publish_kwargs = events[0].payload["kwargs"]
    rollback_kwargs = events[1].payload["kwargs"]
    assert publish_kwargs["previous_release_id"] == prior_id
    assert publish_kwargs["release_id"] == release_id
    assert rollback_kwargs["previous_release_id"] == release_id
    assert rollback_kwargs["release_id"] == prior_id


async def test_publication_is_refused_until_every_mutant_line_has_a_public_id(
    lifecycle_env,
):
    """The publication guard runs on real rows, not on the fake's promise.

    A mutant line without a `public_id` must block publication -- the public
    contract never exposes the persistence key -- and the pointer must stay
    where it was, with no audit row and no outbox event pretending otherwise.
    """
    sessions = lifecycle_env["sessions"]
    prior_id = lifecycle_env["prior_id"]

    release_id = await _seed_draft_release(sessions, "2.1.0")
    async with sessions() as db:
        db.add(MutantLine(name="unidentified-line", release_id=release_id))
        await db.commit()

    async with sessions() as db:
        await validate_release(db, release_id=release_id, actor_id=None)
        await db.commit()
    async with sessions() as db:
        await mark_release_ready(
            db,
            release_id=release_id,
            actor_id=None,
            manifest=_MANIFEST,
            readiness=_READINESS,
        )
        await db.commit()

    async with sessions() as db:
        with pytest.raises(ReleaseNotReady, match="public_id"):
            await publish_release(db, release_id=release_id, actor_id=None, reason="must refuse")

    # The refusal changed nothing: pointer, status, audit, outbox.
    assert await _pointer_release_id(sessions) == prior_id
    assert await _release_status(sessions, release_id) == ReleaseStatus.READY.value
    assert await _audit_actions(sessions, release_id) == [
        "release_validated",
        "release_ready",
    ]
    async with sessions() as db:
        events = (
            await db.execute(select(OutboxEvent).where(OutboxEvent.aggregate_id == str(release_id)))
        ).scalars()
        assert list(events) == []

    # Give the line its public id and the same publication now succeeds.
    async with sessions() as db:
        line = (
            await db.execute(select(MutantLine).where(MutantLine.name == "unidentified-line"))
        ).scalar_one()
        line.public_id = "SM" + uuid.uuid4().hex[:10].upper()
        await db.commit()

    async with sessions() as db:
        published = await publish_release(
            db, release_id=release_id, actor_id=None, reason="second attempt"
        )
        await db.commit()
        assert published.status == ReleaseStatus.PUBLISHED.value
    assert await _pointer_release_id(sessions) == release_id


async def test_rolled_back_releases_cannot_reenter_the_lifecycle(lifecycle_env):
    """After a rollback the release is terminal, in every direction.

    Each refusal must also leave the pointer and the audit trail untouched --
    a failed attempt is not a transition.
    """
    sessions = lifecycle_env["sessions"]
    prior_id = lifecycle_env["prior_id"]

    release_id = await _seed_draft_release(sessions, "2.2.0")
    async with sessions() as db:
        await validate_release(db, release_id=release_id, actor_id=None)
        await db.commit()
    async with sessions() as db:
        await mark_release_ready(
            db,
            release_id=release_id,
            actor_id=None,
            manifest=_MANIFEST,
            readiness=_READINESS,
        )
        await db.commit()
    async with sessions() as db:
        await publish_release(db, release_id=release_id, actor_id=None, reason="go")
        await db.commit()
    async with sessions() as db:
        await rollback_release(db, release_id=release_id, actor_id=None, reason="came back")
        await db.commit()

    # validate refuses a rolled-back release
    async with sessions() as db:
        with pytest.raises(ReleaseNotReady, match="only draft or validated"):
            await validate_release(db, release_id=release_id, actor_id=None)

    # ready refuses a rolled-back release
    async with sessions() as db:
        with pytest.raises(ReleaseNotReady, match="must be validated"):
            await mark_release_ready(
                db,
                release_id=release_id,
                actor_id=None,
                manifest=_MANIFEST,
                readiness=_READINESS,
            )

    # publish refuses a rolled-back release
    async with sessions() as db:
        with pytest.raises(ReleaseNotReady):
            await publish_release(db, release_id=release_id, actor_id=None, reason="not again")

    # rollback refuses a release that is not the active one
    async with sessions() as db:
        with pytest.raises(ReleaseNotReady, match="not active"):
            await rollback_release(db, release_id=release_id, actor_id=None, reason="already back")

    assert await _pointer_release_id(sessions) == prior_id
    assert await _release_status(sessions, release_id) == ReleaseStatus.ROLLED_BACK.value
    assert await _audit_actions(sessions, release_id) == [
        "release_validated",
        "release_ready",
        "release_published",
        "release_rolled_back",
    ]
