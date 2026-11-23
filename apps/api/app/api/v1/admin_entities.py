"""Entity governance — mutant-line visibility and release binding.

Publishing a mutant requires a stable public identifier. This module refuses
to publish an internal-only record instead of inventing an identity, and
records every visibility transition in the audit log.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.database import get_db
from ...core.security import RoleName
from ...models.auth import User
from ...schemas.admin_governance import (
    AdminEntityGovernanceSummary,
    AdminEntityListResponse,
    AdminEntityVisibilityRequest,
)
from ...services import admin_governance as service
from .deps import require_role
from .governance_views import entity_row

router = APIRouter(prefix="/admin/entities", tags=["admin"])
DATA_MANAGERS = [Depends(require_role(RoleName.DATA_MANAGER))]


@router.get("/summary", response_model=AdminEntityGovernanceSummary, dependencies=DATA_MANAGERS)
async def entity_summary(
    db: AsyncSession = Depends(get_db),
) -> AdminEntityGovernanceSummary:
    return AdminEntityGovernanceSummary(**await service.governance_summary(db))


@router.get("/mutant-lines", response_model=AdminEntityListResponse, dependencies=DATA_MANAGERS)
async def entity_list_mutant_lines(
    db: AsyncSession = Depends(get_db),
    q: str | None = Query(default=None),
    hidden_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
) -> AdminEntityListResponse:
    lines, total = await service.list_mutant_lines(
        db, query=q, only_hidden=hidden_only, page=page, page_size=page_size
    )
    summary = await service.governance_summary(db)
    return AdminEntityListResponse(
        items=[entity_row(line) for line in lines],
        total=total,
        hidden=int(summary["mutant_lines_hidden"]),
    )


@router.patch(
    "/mutant-lines/{line_id}/visibility",
    response_model=AdminEntityListResponse,
    dependencies=DATA_MANAGERS,
)
async def entity_set_visibility(
    line_id: int,
    body: AdminEntityVisibilityRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.DATA_MANAGER)),
) -> AdminEntityListResponse:
    await service.set_mutant_line_visibility(
        db,
        line_id=line_id,
        is_public=body.is_public,
        release_id=body.release_id,
        reason=body.reason,
        actor=current_user,
    )
    await db.commit()
    lines, total = await service.list_mutant_lines(db, page_size=50)
    summary = await service.governance_summary(db)
    return AdminEntityListResponse(
        items=[entity_row(line) for line in lines],
        total=total,
        hidden=int(summary["mutant_lines_hidden"]),
    )
