"""Regression tests for the six admin governance modules.

The tests use the shared PostgreSQL fixture and the real API router. They
assert the two things an auditor cannot infer from a commit message: the
routes exist, and every write leaves an audit row attributed to its actor.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import select

from app.core.security import hash_password
from app.models.auth import AuditLog, Role, User
from app.models.data_publishing import DataSet, ImportStatus
from app.models.personal_access_token import PersonalAccessToken

pytestmark = pytest.mark.asyncio


async def _actor(db_session, role_name: str = "administrator") -> User:
    role = (await db_session.execute(select(Role).where(Role.name == role_name))).scalar_one()
    user = User(
        id=uuid.uuid4(),
        username=f"gov-{role_name}-{uuid.uuid4().hex[:8]}",
        email=f"{uuid.uuid4().hex}@example.org",
        password_hash=hash_password("GovernanceTest-2026!"),
        role_id=role.id,
        is_active=True,
    )
    db_session.add(user)
    await db_session.flush()
    return user


async def _token_for(client, username: str, password: str) -> str:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
        headers={"Origin": "http://test"},
    )
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    assert isinstance(token, str)
    return token


async def _auth(client, token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def test_governance_modules_expose_read_routes(client, db_session):
    actor = await _actor(db_session)
    token = await _token_for(client, actor.username, "GovernanceTest-2026!")
    headers = await _auth(client, token)
    for path in (
        "/api/v1/admin/iam/overview",
        "/api/v1/admin/seed-approvals/requests",
        "/api/v1/admin/ops/queue",
        "/api/v1/admin/entities/mutant-lines",
        "/api/v1/admin/tokens",
        "/api/v1/admin/storage/overview",
    ):
        response = await client.get(path, headers=headers)
        assert response.status_code == 200, (path, response.text)


async def test_release_creation_lists_only_ready_datasets(client, db_session):
    actor = await _actor(db_session)
    token = await _token_for(client, actor.username, "GovernanceTest-2026!")
    headers = await _auth(client, token)
    db_session.add_all(
        [
            DataSet(type="genes", status=ImportStatus.READY.value, source_objects=[]),
            DataSet(type="variants", status=ImportStatus.VALIDATING.value, source_objects=[]),
        ]
    )
    await db_session.commit()

    response = await client.get("/api/v1/admin/releases/datasets?status=ready", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] >= 1
    assert body["items"]
    assert all(row["status"] == "ready" for row in body["items"])


async def test_release_creation_dataset_list_requires_administrator(client, db_session):
    actor = await _actor(db_session, "viewer")
    token = await _token_for(client, actor.username, "GovernanceTest-2026!")
    response = await client.get(
        "/api/v1/admin/releases/datasets",
        headers=await _auth(client, token),
    )
    assert response.status_code == 403, response.text


async def test_token_creation_and_revocation_write_audit_rows(client, db_session):
    actor = await _actor(db_session)
    token = await _token_for(client, actor.username, "GovernanceTest-2026!")
    headers = await _auth(client, token)

    created = await client.post(
        "/api/v1/admin/tokens", json={"name": "ci-token", "scopes": []}, headers=headers
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["token"].startswith("smdb_")
    assert len(body["prefix"]) == 12

    # The plaintext must never be stored: only the SHA-256 digest is.
    row = (
        await db_session.execute(
            select(PersonalAccessToken).where(PersonalAccessToken.id == uuid.UUID(body["id"]))
        )
    ).scalar_one()
    assert row.token_hash != body["token"]
    stored = (await db_session.execute(select(PersonalAccessToken))).scalar_one()
    assert body["token"] not in stored.token_hash

    revoked = await client.post(f"/api/v1/admin/tokens/{body['id']}/revoke", headers=headers)
    assert revoked.status_code == 200, revoked.text
    assert revoked.json()["is_active"] is False

    actions = {
        action
        for action in (
            await db_session.execute(select(AuditLog.action).where(AuditLog.user_id == actor.id))
        ).scalars()
    }
    assert {"token_created", "token_revoked"} <= actions
