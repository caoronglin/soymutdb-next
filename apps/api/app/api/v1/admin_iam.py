"""IAM administration — users, roles and organizations.

Every write delegates to :mod:`app.services.admin_governance`, whose
functions construct an ``AuditLog`` row in the caller's transaction. The
ledger entry in ``scripts/check_admin_audit_coverage.py`` names that function
so a removal of the audit call turns this route red.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.database import get_db
from ...core.security import RoleName
from ...models.auth import User
from ...schemas.admin_governance import (
    AdminIamOverview,
    AdminPasswordResetRequest,
    AdminUserCreateRequest,
    AdminUserDetailResponse,
    AdminUserListResponse,
    AdminUserSummary,
    AdminUserUpdateRequest,
)
from ...services import admin_governance as service
from .deps import require_role
from .governance_views import (
    organization_summary,
    role_summary,
    user_summary,
)

router = APIRouter(prefix="/admin/iam", tags=["admin"])
ADMIN = [Depends(require_role(RoleName.ADMINISTRATOR))]


@router.get("/overview", response_model=AdminIamOverview, dependencies=ADMIN)
async def iam_overview(
    db: AsyncSession = Depends(get_db),
) -> AdminIamOverview:
    """Counts and role catalog for the IAM console. Reads only."""
    users, roles, organizations = await _iam_snapshot(db)
    return AdminIamOverview(
        users_total=len(users),
        users_active=sum(1 for user in users if user.is_active),
        users_locked=sum(1 for user in users if user.locked_until is not None),
        roles=roles,
        organizations=organizations,
    )


async def _iam_snapshot(db: AsyncSession):
    users = (await service.list_users(db, page_size=200))[0]
    roles = [role_summary(role, count) for role, count in await service.iam_roles(db)]
    orgs = [
        organization_summary(org, count)
        for org, count in await service.iam_organizations(db)
    ]
    return users, roles, orgs


@router.get("/users", response_model=AdminUserListResponse, dependencies=ADMIN)
async def iam_list_users(
    db: AsyncSession = Depends(get_db),
    q: str | None = Query(default=None),
    role: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
) -> AdminUserListResponse:
    users, total = await service.list_users(
        db, query=q, role=role, page=page, page_size=page_size
    )
    return AdminUserListResponse(
        items=[user_summary(user) for user in users],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/users",
    response_model=AdminUserSummary,
    status_code=201,
    dependencies=ADMIN,
)
async def iam_create_user(
    body: AdminUserCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.ADMINISTRATOR)),
) -> AdminUserSummary:
    user = await service.create_user(
        db,
        username=body.username,
        email=str(body.email),
        password=body.password,
        full_name=body.full_name,
        role=body.role,
        organization_id=body.organization_id,
        actor=current_user,
    )
    await db.commit()
    return user_summary(user)


@router.patch(
    "/users/{user_id}",
    response_model=AdminUserSummary,
    dependencies=ADMIN,
)
async def iam_update_user(
    user_id: uuid.UUID,
    body: AdminUserUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.ADMINISTRATOR)),
) -> AdminUserSummary:
    user = await service.update_user(
        db,
        user_id=user_id,
        changes=body.model_dump(exclude_unset=True),
        actor=current_user,
    )
    await db.commit()
    return user_summary(user)


@router.post(
    "/users/{user_id}/password-reset",
    response_model=AdminUserSummary,
    dependencies=ADMIN,
)
async def iam_reset_password(
    user_id: uuid.UUID,
    body: AdminPasswordResetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.ADMINISTRATOR)),
) -> AdminUserSummary:
    await service.reset_user_password(
        db, user_id=user_id, password=body.password, actor=current_user
    )
    await db.commit()
    return user_summary(await service.get_user(db, user_id))


@router.get(
    "/users/{user_id}",
    response_model=AdminUserDetailResponse,
    dependencies=ADMIN,
)
async def iam_get_user(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> AdminUserDetailResponse:
    user = await service.get_user(db, user_id)
    roles = [role_summary(role, count) for role, count in await service.iam_roles(db)]
    detail = user_summary(user)
    return AdminUserDetailResponse(**detail.model_dump(), roles_catalog=roles)
