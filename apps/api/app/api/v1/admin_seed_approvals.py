"""Seed approval administration — review, ship and inventory.

Writes delegate to the governance service, which writes an AuditLog row in
the caller's transaction; the audit coverage gate derives that from the
called function name.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.database import get_db
from ...core.security import RoleName
from ...models.auth import User
from ...schemas.admin_governance import (
    AdminSeedDecisionRequest,
    AdminSeedInventoryResponse,
    AdminSeedRequestListResponse,
    AdminSeedRequestSummary,
    AdminSeedShipRequest,
)
from ...services import admin_governance as service
from .deps import require_role
from .governance_views import seed_inventory_row, seed_request_summary

router = APIRouter(prefix="/admin/seed-approvals", tags=["admin"])
SEED_MANAGERS = [Depends(require_role(RoleName.SEED_MANAGER))]


@router.get(
    "/requests",
    response_model=AdminSeedRequestListResponse,
    dependencies=SEED_MANAGERS,
)
async def seed_list_requests(
    db: AsyncSession = Depends(get_db),
    status: str | None = Query(default=None),
) -> AdminSeedRequestListResponse:
    requests, total = await service.list_seed_requests(db, status=status)
    counts = await service.count_seed_requests_by_status(db)
    return AdminSeedRequestListResponse(
        items=[seed_request_summary(request) for request in requests],
        total=total,
        pending=counts.get("pending", 0),
    )


@router.post(
    "/requests/{request_id}/decision",
    response_model=AdminSeedRequestSummary,
    dependencies=SEED_MANAGERS,
)
async def seed_decide(
    request_id: uuid.UUID,
    body: AdminSeedDecisionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.SEED_MANAGER)),
) -> AdminSeedRequestSummary:
    request = await service.decide_seed_request(
        db,
        request_id=request_id,
        decision=body.decision,
        notes=body.notes,
        tracking_number=body.tracking_number,
        actor=current_user,
    )
    await db.commit()
    return seed_request_summary(request)


@router.post(
    "/requests/{request_id}/ship",
    response_model=AdminSeedRequestSummary,
    dependencies=SEED_MANAGERS,
)
async def seed_ship(
    request_id: uuid.UUID,
    body: AdminSeedShipRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.SEED_MANAGER)),
) -> AdminSeedRequestSummary:
    request = await service.ship_seed_request(
        db,
        request_id=request_id,
        tracking_number=body.tracking_number,
        notes=body.notes,
        actor=current_user,
    )
    await db.commit()
    return seed_request_summary(request)


@router.get(
    "/inventory",
    response_model=AdminSeedInventoryResponse,
    dependencies=SEED_MANAGERS,
)
async def seed_inventory(
    db: AsyncSession = Depends(get_db),
) -> AdminSeedInventoryResponse:
    rows, total = await service.list_seed_inventory(db)
    return AdminSeedInventoryResponse(
        items=[seed_inventory_row(row) for row in rows], total=total
    )
