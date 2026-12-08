from typing import cast

import pytest
from sqlalchemy import Delete
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import cleanup_old_audit_logs


class _Result:
    def __init__(self, rowcount: int | None = 2) -> None:
        self.rowcount = rowcount


class _Session:
    def __init__(self, rowcount: int | None = 2) -> None:
        self.statement: Delete | None = None
        self.committed = False
        self._result = _Result(rowcount)

    async def execute(self, statement: Delete) -> _Result:
        self.statement = statement
        return self._result

    async def commit(self) -> None:
        self.committed = True


def _as_session(session: _Session) -> AsyncSession:
    # SAFETY: this test double implements only the execute/commit surface used
    # by cleanup_old_audit_logs; production always supplies a real AsyncSession.
    return cast(AsyncSession, session)


async def test_cleanup_refuses_to_commit_without_a_deleted_row_count() -> None:
    session = _Session(rowcount=None)

    with pytest.raises(RuntimeError, match="deleted-row count"):
        await cleanup_old_audit_logs(_as_session(session), days=1)

    assert session.committed is False


async def test_cleanup_retains_news_lifecycle_audit_records() -> None:
    session = _Session()

    assert await cleanup_old_audit_logs(_as_session(session), days=1) == 2
    assert session.statement is not None
    compiled = session.statement.compile(dialect=postgresql.dialect())
    sql = str(compiled)

    assert set(compiled.params["action_1"]) == {
        "news_deleted",
        "news_restored",
        "news_purged",
    }
    assert compiled.params["resource_type_1"] == "news_article"
    assert "NOT" in sql
    assert session.committed
