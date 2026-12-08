"""Admin endpoints for immutable static publication (Phase 3).

- list configured targets (redacted; no credentials)
- request a publication (allocates target-scoped monotonic id, enqueues build)
- inspect publication evidence
- request rollback

Credentials are NEVER returned here — see
``app.services.publication_targets.redacted_targets``.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.database import get_db
from ...core.exceptions import AuthorizationError
from ...core.features import FeatureFlagService
from ...core.security import RoleName, has_role
from ...models.auth import User
from ...models.publication import PublicationTargetLease, StaticPublication
from ...schemas.publication import (
    PublicationListResponse,
    PublicationRequest,
    PublicationResponse,
    PublicationRollbackRequest,
    PublicationTargetListResponse,
    PublicationTargetResponse,
)
from ...services.publication_service import (
    PublicationError,
    request_publication,
    rollback,
)
from ...services.publication_targets import redacted_targets
from .deps import get_current_user, get_user_roles

router = APIRouter(prefix="/admin/publication", tags=["admin-publication"])


def _require_admin(user: User) -> None:
    if not has_role(get_user_roles(user), RoleName.ADMINISTRATOR):
        raise AuthorizationError("Administrator access required")


async def _require_target_feature(db: AsyncSession, target: str) -> None:
    if target == "github_pages" and not await FeatureFlagService.is_enabled(
        db, "publication.github_pages"
    ):
        raise HTTPException(status_code=503, detail="GitHub Pages publication is disabled")
    if target == "cloudflare_pages" and not await FeatureFlagService.is_enabled(
        db, "publication.cloudflare_pages"
    ):
        raise HTTPException(status_code=503, detail="Cloudflare Pages publication is disabled")


def _to_response(pub: StaticPublication, *, is_live: bool) -> PublicationResponse:
    response = PublicationResponse.model_validate(pub)
    evidence = pub.evidence if isinstance(pub.evidence, dict) else {}
    rollback = evidence.get("rollback")
    response.is_live = is_live
    if isinstance(rollback, dict) and isinstance(rollback.get("status"), str):
        response.rollback_status = rollback["status"]
    return response


async def _live_ids(db: AsyncSession, rows: list[StaticPublication]) -> set[int]:
    if not rows:
        return set()
    targets = {row.target for row in rows}
    result = await db.execute(
        select(PublicationTargetLease.current_publication_id).where(
            PublicationTargetLease.target.in_(targets),
            PublicationTargetLease.current_publication_id.is_not(None),
        )
    )
    return {row_id for row_id in result.scalars() if row_id is not None}


@router.get("/targets", response_model=PublicationTargetListResponse)
async def list_targets(
    current_user: User = Depends(get_current_user),
) -> PublicationTargetListResponse:
    """List configured publication targets (credentials redacted)."""
    _require_admin(current_user)
    return PublicationTargetListResponse(
        items=[PublicationTargetResponse(**t) for t in redacted_targets()]
    )


@router.post(
    "/request",
    response_model=PublicationResponse,
    status_code=status.HTTP_201_CREATED,
)
async def request(
    payload: PublicationRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PublicationResponse:
    """Allocate a publication request for a target and enqueue the build."""
    _require_admin(current_user)
    target_key = getattr(payload.target, "value", payload.target)
    await _require_target_feature(db, target_key)
    try:
        pub = await request_publication(
            db,
            target=payload.target,
            release_id=payload.release_id,
            actor_id=str(current_user.id),
            page_definition_version=payload.page_definition_version,
            build_artifact_url=payload.build_artifact_url,
        )
    except PublicationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await db.commit()
    await db.refresh(pub)
    return _to_response(pub, is_live=False)


@router.get("", response_model=PublicationListResponse)
async def list_publications_admin(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    target: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
) -> PublicationListResponse:
    """List publications (most recent first), optionally filtered by target."""
    _require_admin(current_user)
    conditions = []
    if target:
        conditions.append(StaticPublication.target == target)
    count_stmt = select(func.count()).select_from(StaticPublication)
    if conditions:
        count_stmt = count_stmt.where(*conditions)
    total = int(await db.scalar(count_stmt) or 0)

    stmt = select(StaticPublication).order_by(StaticPublication.publication_id.desc())
    if conditions:
        stmt = stmt.where(*conditions)
    stmt = stmt.offset((page - 1) * page_size).limit(page_size)
    rows = list((await db.execute(stmt)).scalars().all())
    live_ids = await _live_ids(db, rows)
    return PublicationListResponse(
        items=[_to_response(row, is_live=row.id in live_ids) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{publication_id}", response_model=PublicationResponse)
async def get_publication(
    publication_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PublicationResponse:
    """Inspect a single publication's evidence."""
    _require_admin(current_user)
    pub = (
        await db.execute(select(StaticPublication).where(StaticPublication.id == publication_id))
    ).scalar_one_or_none()
    if pub is None:
        raise HTTPException(status_code=404, detail="publication not found")
    live_id = await db.scalar(
        select(PublicationTargetLease.current_publication_id).where(
            PublicationTargetLease.target == pub.target
        )
    )
    return _to_response(pub, is_live=live_id == pub.id)


@router.post("/{publication_id}/rollback", response_model=PublicationResponse)
async def rollback_publication(
    publication_id: int,
    payload: PublicationRollbackRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PublicationResponse:
    """Request a verified rollback of the current live publication."""
    _require_admin(current_user)
    existing = await db.scalar(
        select(StaticPublication).where(StaticPublication.id == publication_id)
    )
    if existing is None:
        raise HTTPException(status_code=404, detail="publication not found")
    await _require_target_feature(db, existing.target)
    try:
        pub = await rollback(
            db,
            publication_id,
            actor_id=str(current_user.id),
            reason=payload.reason,
        )
    except PublicationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await db.commit()
    await db.refresh(pub)
    return _to_response(pub, is_live=True)
