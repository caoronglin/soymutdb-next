"""Retrying an import must dispatch a worker task and record the attempt.

The endpoint used to set ``queued`` and return without publishing anything, so
the console reported work that never happened. These tests pin the two halves of
the contract: a retry produces a real outbox command whose kwargs the worker
task can consume, and every refusal is audited instead of silently doing
nothing.
"""

from __future__ import annotations

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.admin_imports import retry_import
from app.core.exceptions import ServiceUnavailableError, ValidationError
from app.core.task_contract import IMPORT_ADAPTER_TASK
from app.models.auth import AuditLog, User
from app.models.data_publishing import DataSet, ImportStatus
from app.models.import_task import ImportTask, ImportTaskType
from app.models.outbox import OutboxEvent
from app.services.outbox_service import enqueue_task_event

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def admin(db_session: AsyncSession) -> User:
    """A persisted administrator: AuditLog.user_id is a foreign key."""
    user = User(
        username="retry-admin",
        email="retry-admin@example.test",
        password_hash="not-a-real-hash",
        is_active=True,
        is_superuser=True,
    )
    db_session.add(user)
    await db_session.flush()
    return user


@pytest_asyncio.fixture
async def data_set(db_session: AsyncSession) -> DataSet:
    """import_tasks.data_set_id is a foreign key, so the row has to exist."""
    row = DataSet(type="expression", status=ImportStatus.READY, source_objects=[])
    db_session.add(row)
    await db_session.flush()
    return row


async def _failed_task(
    db: AsyncSession,
    data_set_id: int,
    *,
    status: ImportStatus = ImportStatus.FAILED,
) -> ImportTask:
    task = ImportTask(
        filename="expression.csv",
        type=ImportTaskType.EXPRESSION_CSV,
        status=status,
        file_path="data/expression.csv",
        data_set_id=data_set_id,
        release_id=None,
        idempotency_key="retry-fixture-key",
        error_message="boom",
        retry_count=0,
    )
    db.add(task)
    await db.flush()
    return task


async def _original_command(db: AsyncSession, task: ImportTask, data_set_id: int) -> None:
    await enqueue_task_event(
        db,
        event_type="import_requested",
        aggregate_type="import_task",
        aggregate_id=str(task.id),
        task_name=IMPORT_ADAPTER_TASK,
        kwargs={
            "import_task_id": task.id,
            "data_set_id": data_set_id,
            "kind": str(ImportTaskType.EXPRESSION_CSV.value),
            "release_id": "",
            "file_key": "data/expression.csv",
            "filename": "expression.csv",
            "assembly": "Gmax_508_v4.0",
        },
    )
    await db.flush()


async def test_retry_dispatches_a_worker_task_and_audits(
    db_session: AsyncSession, admin: User, data_set: DataSet
) -> None:
    task = await _failed_task(db_session, data_set.id)
    await _original_command(db_session, task, data_set.id)

    result = await retry_import(import_id=task.id, db=db_session, current_user=admin)

    # The response claims a queued retry; the outbox row is the evidence.
    assert result["status"] == ImportStatus.QUEUED.value
    event = await db_session.scalar(
        select(OutboxEvent).where(OutboxEvent.event_type == "import_retry_requested")
    )
    assert event is not None
    assert event.aggregate_id == str(task.id)
    assert event.payload["task_name"] == IMPORT_ADAPTER_TASK

    # The worker task needs the arguments the original command carried, not just
    # the id: without them a module/expression retry fails on arrival.
    kwargs = event.payload["kwargs"]
    assert kwargs["import_task_id"] == task.id
    assert kwargs["assembly"] == "Gmax_508_v4.0"
    assert kwargs["file_key"] == "data/expression.csv"

    await db_session.refresh(task)
    assert task.retry_count == 1
    assert task.error_message is None

    audit = await db_session.scalar(select(AuditLog).where(AuditLog.action == "import_retried"))
    assert audit is not None
    assert audit.resource_id == str(task.id)


async def test_retry_refuses_when_the_original_command_is_gone(
    db_session: AsyncSession, admin: User, data_set: DataSet
) -> None:
    task = await _failed_task(db_session, data_set.id)

    with pytest.raises(ServiceUnavailableError) as caught:
        await retry_import(import_id=task.id, db=db_session, current_user=admin)

    assert caught.value.details["code"] == "import_retry_unrecoverable"
    await db_session.refresh(task)
    # Nothing was dispatched and the task was left alone.
    assert task.status == ImportStatus.FAILED
    assert task.retry_count == 0

    audit = await db_session.scalar(
        select(AuditLog).where(AuditLog.action == "import_retry_refused")
    )
    assert audit is not None
    assert isinstance(audit.new_value, dict)
    assert audit.new_value["reason"] == "missing_original_command"


async def test_only_a_failed_import_may_be_retried(
    db_session: AsyncSession, admin: User, data_set: DataSet
) -> None:
    task = await _failed_task(db_session, data_set.id, status=ImportStatus.READY)
    await _original_command(db_session, task, data_set.id)

    with pytest.raises(ValidationError) as caught:
        await retry_import(import_id=task.id, db=db_session, current_user=admin)

    assert caught.value.details["code"] == "import_not_retryable"
    assert caught.value.details["status"] == ImportStatus.READY.value
