"""Queue and BLAST operations administration.

The queue counts are measured from the job tables; unknown states stay out of
the four buckets instead of being folded into a fabricated total. Analysis
cancellation and catalog toggles write an AuditLog row through the governance
service in the caller's transaction.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.database import get_db
from ...core.security import RoleName
from ...models.auth import User
from ...schemas.admin_governance import (
    AdminBlastDatabaseListResponse,
    AdminBlastDatabaseToggleRequest,
    AdminJobListResponse,
    AdminJobRow,
    AdminQueueCounts,
)
from ...services import admin_governance as service
from .deps import require_role
from .governance_views import analysis_job_row, blast_database_row, blast_job_row

router = APIRouter(prefix="/admin/ops", tags=["admin"])
ADMINS = [Depends(require_role(RoleName.ADMINISTRATOR))]
BLAST_MANAGERS = [Depends(require_role(RoleName.BLAST_MANAGER))]


@router.get("/queue", response_model=AdminQueueCounts, dependencies=ADMINS)
async def ops_queue_counts(
    db: AsyncSession = Depends(get_db),
) -> AdminQueueCounts:
    return AdminQueueCounts(**await service.queue_counts(db))


@router.get("/jobs", response_model=AdminJobListResponse, dependencies=ADMINS)
async def ops_list_jobs(
    db: AsyncSession = Depends(get_db),
    kind: str = Query(default="analysis", pattern="^(analysis|blast)$"),
    status: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
) -> AdminJobListResponse:
    if kind == "analysis":
        analysis_rows, total = await service.list_analysis_jobs(
            db, status=status, page=page, page_size=page_size
        )
        items: list[AdminJobRow] = [analysis_job_row(row) for row in analysis_rows]
    else:
        blast_rows, total = await service.list_blast_jobs(
            db, status=status, page=page, page_size=page_size
        )
        items = [blast_job_row(row) for row in blast_rows]
    return AdminJobListResponse(
        items=items, total=total, counts=AdminQueueCounts(**await service.queue_counts(db))
    )


@router.post(
    "/jobs/analysis/{job_id}/cancel",
    response_model=AdminJobRow,
    dependencies=ADMINS,
)
async def ops_cancel_analysis_job(
    job_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.ADMINISTRATOR)),
) -> AdminJobRow:
    job = await service.cancel_analysis_job(
        db, job_id=job_id, actor=current_user
    )
    await db.commit()
    return analysis_job_row(job)


@router.get(
    "/blast/databases",
    response_model=AdminBlastDatabaseListResponse,
    dependencies=BLAST_MANAGERS,
)
async def ops_list_blast_databases(
    db: AsyncSession = Depends(get_db),
) -> AdminBlastDatabaseListResponse:
    rows = await service.list_blast_databases(db)
    return AdminBlastDatabaseListResponse(
        items=[blast_database_row(row) for row in rows], total=len(rows)
    )


@router.patch(
    "/blast/databases/{database_id}",
    response_model=AdminBlastDatabaseListResponse,
    dependencies=BLAST_MANAGERS,
)
async def ops_toggle_blast_database(
    database_id: int,
    body: AdminBlastDatabaseToggleRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(RoleName.BLAST_MANAGER)),
) -> AdminBlastDatabaseListResponse:
    await service.set_blast_database_active(
        db,
        database_id=database_id,
        is_active=body.is_active,
        reason=body.reason,
        actor=current_user,
    )
    await db.commit()
    rows = await service.list_blast_databases(db)
    return AdminBlastDatabaseListResponse(
        items=[blast_database_row(row) for row in rows], total=len(rows)
    )
