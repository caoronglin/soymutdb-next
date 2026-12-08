"""PostgreSQL upgrade/downgrade coverage for the publication live pointer.

The migration is exercised against the real API tables: the test first
restores the pre-``0062`` shape (no ``current_publication_id``), then runs the
migration's own ``upgrade``/``downgrade`` and asserts the backfill, the
rollback of the change and the preservation of the existing rows.

All schema manipulation goes through Alembic's own ``Operations`` API and all
row access through SQLAlchemy expressions: no interpolated SQL string is
executed anywhere in this file.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import inspect, select

from app.models.content import Release
from app.models.publication import (
    PublicationStatus,
    PublicationTarget,
    PublicationTargetLease,
    StaticPublication,
)

MIGRATION = (
    Path(__file__).resolve().parents[1] / "migrations/versions/0062_publication_live_pointer.py"
)


def _run_migration(connection: Any, method: str) -> None:
    spec = importlib.util.spec_from_file_location("publication_live_pointer", MIGRATION)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    setattr(module, "op", Operations(MigrationContext.configure(connection)))
    getattr(module, method)()


async def _drop_live_pointer(connection: Any) -> None:
    """Restore the pre-``0062`` shape: no ``current_publication_id`` column."""

    def _drop(sync_connection: Any) -> None:
        ops = Operations(MigrationContext.configure(sync_connection))
        ops.drop_column("publication_target_leases", "current_publication_id")

    await connection.run_sync(_drop)


async def _columns(connection: Any) -> list[str]:
    def _read(sync_connection: Any) -> list[str]:
        return [
            column["name"]
            for column in inspect(sync_connection).get_columns("publication_target_leases")
        ]

    columns: list[str] = await connection.run_sync(_read)
    return columns


@pytest.mark.asyncio
async def test_live_pointer_migration_upgrade_downgrade_preserves_rows(db_session) -> None:
    release = Release(version="v5.pointer", name="Pointer migration release")
    db_session.add(release)
    await db_session.flush()

    published_first = StaticPublication(
        publication_id=10,
        target=PublicationTarget.LOCAL.value,
        status=PublicationStatus.PUBLISHED.value,
        release_id=release.id,
    )
    published_second = StaticPublication(
        publication_id=20,
        target=PublicationTarget.LOCAL.value,
        status=PublicationStatus.PUBLISHED.value,
        release_id=release.id,
    )
    rolled_back = StaticPublication(
        publication_id=30,
        target=PublicationTarget.LOCAL.value,
        status=PublicationStatus.ROLLED_BACK.value,
        release_id=release.id,
    )
    other_target = StaticPublication(
        publication_id=40,
        target=PublicationTarget.GITHUB_PAGES.value,
        status=PublicationStatus.PUBLISHED.value,
        release_id=release.id,
    )
    db_session.add_all([published_first, published_second, rolled_back, other_target])
    db_session.add_all(
        [
            PublicationTargetLease(target=PublicationTarget.LOCAL.value, latest_publication_id=30),
            PublicationTargetLease(
                target=PublicationTarget.GITHUB_PAGES.value, latest_publication_id=40
            ),
        ]
    )
    await db_session.flush()

    connection = await db_session.connection()
    await _drop_live_pointer(connection)
    assert "current_publication_id" not in await _columns(connection)

    await connection.run_sync(_run_migration, "upgrade")
    await db_session.refresh(published_first)
    await db_session.refresh(published_second)
    await db_session.refresh(rolled_back)
    await db_session.refresh(other_target)

    local_lease = await db_session.scalar(
        select(PublicationTargetLease).where(
            PublicationTargetLease.target == PublicationTarget.LOCAL.value
        )
    )
    github_lease = await db_session.scalar(
        select(PublicationTargetLease).where(
            PublicationTargetLease.target == PublicationTarget.GITHUB_PAGES.value
        )
    )
    assert local_lease is not None
    assert github_lease is not None
    # The newest published row on the same target becomes the live pointer; a
    # rolled-back row and another target never do.
    assert local_lease.current_publication_id == published_second.id
    assert github_lease.current_publication_id == other_target.id

    rows = list(
        (
            await db_session.execute(select(StaticPublication.id).order_by(StaticPublication.id))
        ).scalars()
    )
    assert len(rows) == 4

    await connection.run_sync(_run_migration, "downgrade")
    assert "current_publication_id" not in await _columns(connection)
    rows_after = list(
        (
            await db_session.execute(select(StaticPublication.id).order_by(StaticPublication.id))
        ).scalars()
    )
    assert rows_after == rows
