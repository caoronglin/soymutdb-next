"""Real PostgreSQL coverage for publication live-pointer promotion/rollback."""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy import Column, Integer, MetaData, String, Table, create_engine, select, update
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker

from soymutdb_worker.tables import (
    audit_logs,
    publication_target_leases,
    static_publications,
)
from soymutdb_worker.tasks.publication_store import PublicationStateStore

ROOT = Path(__file__).resolve().parents[3]
API_ROOT = ROOT / "apps" / "api"
INTEGRATION_ENV = "SOYMUTDB_RUN_POSTGRES_INTEGRATION"

_test_releases = Table(
    "releases",
    MetaData(),
    Column("id", Integer, primary_key=True),
    Column("version", String(32)),
    Column("name", String(256)),
    Column("status", String(32)),
)


def _upgrade(database_url: str) -> None:
    env = os.environ.copy()
    env["SOYMUTDB_DATABASE_URL"] = database_url
    env["PYTHONPATH"] = os.pathsep.join(
        value for value in (str(API_ROOT), env.get("PYTHONPATH", "")) if value
    )
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "head"],
        cwd=API_ROOT,
        env=env,
        check=False,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr[-4000:]


@pytest.fixture(scope="module")
def publication_engine() -> Iterator[Engine]:
    if os.environ.get(INTEGRATION_ENV) != "1":
        pytest.skip(f"set {INTEGRATION_ENV}=1 to run PostgreSQL integration")
    external = os.environ.get("SOYMUTDB_TEST_DATABASE_URL")
    if not external or not external.startswith("postgresql+asyncpg://"):
        pytest.fail("SOYMUTDB_TEST_DATABASE_URL must be an asyncpg PostgreSQL URL")
    _upgrade(external)
    sync_url = make_url(external).set(drivername="postgresql+psycopg2")
    engine = create_engine(sync_url)
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def publication_session_factory(publication_engine, monkeypatch):
    factory = sessionmaker(bind=publication_engine, expire_on_commit=False)

    @contextmanager
    def test_get_db() -> Iterator[Session]:
        session = factory()
        try:
            yield session
            session.commit()
        except Exception:
            session.rollback()
            raise
        finally:
            session.close()

    from soymutdb_worker.utils import db as worker_db

    monkeypatch.setattr(worker_db, "get_db", test_get_db)
    _clean(factory)
    yield factory
    _clean(factory)


def _clean(factory) -> None:
    with factory.begin() as session:
        session.execute(
            audit_logs.delete().where(audit_logs.c.resource_type == "static_publication")
        )
        session.execute(publication_target_leases.delete())
        session.execute(static_publications.delete())
        session.execute(_test_releases.delete().where(_test_releases.c.version.like("pub-test-%")))


def _seed(factory, *, count: int = 2) -> list[int]:
    with factory.begin() as session:
        release_id = session.execute(
            _test_releases.insert().values(
                version="pub-test-release", name="Publication test", status="published"
            )
        ).inserted_primary_key[0]
        ids: list[int] = []
        for number in range(1, count + 1):
            row_id = session.execute(
                static_publications.insert().values(
                    publication_id=number,
                    target="local",
                    status="published" if number == 1 else "deploying",
                    release_id=release_id,
                    remote_id=f"remote:{number}" if number == 1 else None,
                    manifest_digest=f"{number:064d}" if number == 1 else None,
                    requested_by=None,
                )
            ).inserted_primary_key[0]
            ids.append(row_id)
        session.execute(
            publication_target_leases.insert().values(
                target="local",
                latest_publication_id=count,
                current_publication_id=ids[0] if count > 1 else None,
            )
        )
        return ids


def _request_rollback(factory, publication_id: int, previous_id: int) -> str:
    rollback_id = "rollback-test-1"
    with factory.begin() as session:
        session.execute(
            update(static_publications)
            .where(static_publications.c.id == publication_id)
            .values(
                evidence={
                    "rollback": {
                        "id": rollback_id,
                        "status": "requested",
                        "reason": "test rollback",
                        "previous_publication_id": previous_id,
                        "requested_by": None,
                    }
                }
            )
        )
    return rollback_id


def test_worker_promotes_and_rolls_back_the_live_pointer(publication_session_factory) -> None:
    factory = publication_session_factory
    first_id, second_id = _seed(factory)
    store = PublicationStateStore()

    assert store.promote(second_id, lambda: "remote:2", {"ok": True}) is True
    with factory.begin() as session:
        second = (
            session.execute(
                select(static_publications).where(static_publications.c.id == second_id)
            )
            .mappings()
            .one()
        )
        lease = (
            session.execute(
                select(publication_target_leases).where(
                    publication_target_leases.c.target == "local"
                )
            )
            .mappings()
            .one()
        )
        assert second["status"] == "published"
        assert second["previous_publication_id"] == first_id
        assert lease["current_publication_id"] == second_id

    rollback_id = _request_rollback(factory, second_id, first_id)
    calls: list[tuple[str, str | None]] = []

    def restore(remote_id: str, digest: str | None) -> str:
        calls.append((remote_id, digest))
        return remote_id

    assert (
        store.rollback(
            publication_id=second_id,
            previous_publication_id=first_id,
            rollback_id=rollback_id,
            restore_remote=restore,
        )
        == "rolled_back"
    )
    assert calls == [("remote:1", f"{1:064d}")]

    with factory.begin() as session:
        second = (
            session.execute(
                select(static_publications).where(static_publications.c.id == second_id)
            )
            .mappings()
            .one()
        )
        lease = (
            session.execute(
                select(publication_target_leases).where(
                    publication_target_leases.c.target == "local"
                )
            )
            .mappings()
            .one()
        )
        audits = (
            session.execute(
                select(audit_logs.c.action).where(audit_logs.c.resource_id == str(second_id))
            )
            .scalars()
            .all()
        )
        assert second["status"] == "rolled_back"
        assert second["evidence"]["rollback"]["status"] == "succeeded"
        assert lease["current_publication_id"] == first_id
        assert "static_publication_rolled_back" in audits

    assert (
        store.rollback(
            publication_id=second_id,
            previous_publication_id=first_id,
            rollback_id=rollback_id,
            restore_remote=restore,
        )
        == "already"
    )
    assert len(calls) == 1


def test_worker_rollback_failure_keeps_the_current_pointer(publication_session_factory) -> None:
    factory = publication_session_factory
    first_id, second_id = _seed(factory)
    store = PublicationStateStore()
    assert store.promote(second_id, lambda: "remote:2") is True
    rollback_id = _request_rollback(factory, second_id, first_id)

    def fail_restore(_remote_id: str, _digest: str | None) -> str:
        raise RuntimeError("remote pointer restore unsupported")

    with pytest.raises(RuntimeError, match="unsupported"):
        store.rollback(
            publication_id=second_id,
            previous_publication_id=first_id,
            rollback_id=rollback_id,
            restore_remote=fail_restore,
        )
    assert (
        store.fail_rollback(
            publication_id=second_id,
            rollback_id=rollback_id,
            error_message="remote pointer restore unsupported",
        )
        is True
    )

    with factory.begin() as session:
        second = (
            session.execute(
                select(static_publications).where(static_publications.c.id == second_id)
            )
            .mappings()
            .one()
        )
        lease = (
            session.execute(
                select(publication_target_leases).where(
                    publication_target_leases.c.target == "local"
                )
            )
            .mappings()
            .one()
        )
        assert second["status"] == "published"
        assert second["evidence"]["rollback"]["status"] == "failed"
        assert second["error_message"] == "remote pointer restore unsupported"
        assert lease["current_publication_id"] == second_id


def test_worker_rollback_refuses_a_non_live_row_before_adapter_io(
    publication_session_factory,
) -> None:
    factory = publication_session_factory
    first_id, second_id = _seed(factory)
    store = PublicationStateStore()
    assert store.promote(second_id, lambda: "remote:2") is True
    rollback_id = _request_rollback(factory, second_id, first_id)
    called = False

    def restore(_remote_id: str, _digest: str | None) -> str:
        nonlocal called
        called = True
        return "remote:1"

    assert (
        store.rollback(
            publication_id=first_id,
            previous_publication_id=second_id,
            rollback_id=rollback_id,
            restore_remote=restore,
        )
        == "stale"
    )
    assert called is False
