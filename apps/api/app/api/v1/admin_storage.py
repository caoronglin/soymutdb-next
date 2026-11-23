"""System storage administration — measured object facts and status changes.

The overview does not fabricate a healthy store: it reports what is actually
measurable from the media ledger and says when the backup inventory is not
configured. Status changes write an AuditLog row through the governance
service in the caller's transaction.
"""

from __future__ import annotations

import uuid
from typing import TypedDict, cast

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.database import get_db
from ...core.security import RoleName
from ...models.auth import User
from ...schemas.admin_governance import (
    AdminStorageAssetStatusRequest,
    AdminStorageBackupResponse,
    AdminStorageListResponse,
    AdminStorageObjectRow,
    AdminStorageOverview,
)
from ...services import admin_governance as service
from .deps import require_role
from .governance_views import storage_object_row

router = APIRouter(prefix="/admin/storage", tags=["admin"])
ADMIN = [Depends(require_role(RoleName.ADMINISTRATOR))]


class StorageFacts(TypedDict):
    object_store_reachable: bool | None
    object_store_detail: str
    assets_total: int
    assets_ready: int
    assets_archived: int
    total_bytes: int
    datasets_total: int
    provenance_rows: int


@router.get("/overview", response_model=AdminStorageOverview, dependencies=ADMIN)
async def storage_overview(
    db: AsyncSession = Depends(get_db),
) -> AdminStorageOverview:
    facts = cast(StorageFacts, await service.storage_overview(db))
    return AdminStorageOverview(
        object_store_reachable=facts["object_store_reachable"],
        object_store_detail=str(facts["object_store_detail"]),
        assets_total=int(facts["assets_total"]),
        assets_ready=int(facts["assets_ready"]),
        assets_archived=int(facts["assets_archived"]),
        total_bytes=int(facts["total_bytes"]),
        datasets_total=int(facts["datasets_total"]),
        provenance_rows=int(facts["provenance_rows"]),
    )


@router.get("/objects", response_model=AdminStorageListResponse, dependencies=ADMIN)
async def storage_list_objects(
    db: AsyncSession = Depends(get_db),
    purpose: str | None = Query(default=None),
    status: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
) -> AdminStorageListResponse:
    rows, total, total_bytes = await service.list_storage_objects(
        db, purpose=purpose, status=status, page=page, page_size=page_size
    )
    return AdminStorageListResponse(
        items=[storage_object_row(row) for row in rows],
        total=total,
        total_bytes=total_bytes,
    )


@router.patch(
    "/objects/{asset_id}/status",
    response_model=AdminStorageObjectRow,
    dependencies=ADMIN,
)
async def storage_set_object_status(
    asset_id: uuid.UUID,
    body: AdminStorageAssetStatusRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.ADMINISTRATOR)),
) -> AdminStorageObjectRow:
    asset = await service.set_storage_object_status(
        db,
        asset_id=asset_id,
        status=body.status,
        reason=body.reason,
        actor=current_user,
    )
    await db.commit()
    return storage_object_row(asset)


@router.get("/backups", response_model=AdminStorageBackupResponse, dependencies=ADMIN)
async def storage_backups() -> AdminStorageBackupResponse:
    """Backup inventory is deployment-owned, not invented by this API."""
    return AdminStorageBackupResponse(
        configured=False,
        items=[],
        detail=(
            "No deployment backup inventory is registered. Configure one in "
            "the deployment before treating this list as evidence."
        ),
    )
