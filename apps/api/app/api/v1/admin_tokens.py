"""Token administration — issue and revoke API credentials.

The plaintext token is returned only by the create response. Storage keeps
a SHA-256 digest, so neither this API nor the database can replay a token
after the one-time display.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.database import get_db
from ...core.security import RoleName
from ...models.auth import User
from ...schemas.admin_governance import (
    AdminTokenCreatedResponse,
    AdminTokenCreateRequest,
    AdminTokenListResponse,
    AdminTokenRow,
)
from ...services import admin_governance as service
from .deps import require_role
from .governance_views import token_row

router = APIRouter(prefix="/admin/tokens", tags=["admin"])
ADMIN = [Depends(require_role(RoleName.ADMINISTRATOR))]


@router.get("", response_model=AdminTokenListResponse, dependencies=ADMIN)
async def token_list(
    db: AsyncSession = Depends(get_db),
) -> AdminTokenListResponse:
    rows = await service.list_tokens(db)
    return AdminTokenListResponse(
        items=[token_row(row) for row in rows], total=len(rows)
    )


@router.post(
    "",
    response_model=AdminTokenCreatedResponse,
    status_code=201,
    dependencies=ADMIN,
)
async def token_create(
    body: AdminTokenCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.ADMINISTRATOR)),
) -> AdminTokenCreatedResponse:
    token, plaintext = await service.create_token(
        db,
        name=body.name,
        scopes=body.scopes,
        expires_at=body.expires_at,
        actor=current_user,
    )
    await db.commit()
    return AdminTokenCreatedResponse(
        id=str(token.id),
        name=token.name,
        prefix=token.prefix,
        token=plaintext,
        scopes=list(token.scopes or []),
        expires_at=token.expires_at,
    )


@router.post(
    "/{token_id}/revoke",
    response_model=AdminTokenRow,
    dependencies=ADMIN,
)
async def token_revoke(
    token_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.ADMINISTRATOR)),
) -> AdminTokenRow:
    token = await service.revoke_token(
        db, token_id=token_id, reason="revoked in console", actor=current_user
    )
    await db.commit()
    return token_row(token)
