"""Serializers shared by the six admin governance routers.

The API never exposes ORM objects directly: a schema is the contract, and
these functions are the only place where a row is projected onto it. This
keeps public identifiers and internal persistence keys distinct, and keeps
unknown values as ``None`` rather than a fabricated zero.
"""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from ...models.analysis_job import AnalysisJob
from ...models.auth import Organization, Role, User
from ...models.blast import BlastDatabase, BlastJob
from ...models.media import MediaAsset
from ...models.personal_access_token import PersonalAccessToken
from ...models.seed import SeedInventory, SeedRequest
from ...models.variant import MutantLine
from ...schemas.admin_governance import (
    AdminBlastDatabaseRow,
    AdminEntityRow,
    AdminJobRow,
    AdminOrganizationSummary,
    AdminRoleSummary,
    AdminSeedInventoryRow,
    AdminSeedRequestSummary,
    AdminStorageObjectRow,
    AdminTokenRow,
    AdminUserSummary,
)
from ...services.admin_governance import user_role_names


def user_summary(user: User) -> AdminUserSummary:
    return AdminUserSummary(
        id=str(user.id),
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        role=user.role_rel.name if user.role_rel is not None else None,
        effective_roles=user_role_names(user),
        organization=user.organization_rel.name if user.organization_rel else None,
        is_active=user.is_active,
        is_superuser=user.is_superuser,
        locked_until=user.locked_until,
        last_login_at=user.last_login_at,
        created_at=getattr(user, "created_at", None),
    )


def role_summary(role: Role, user_count: int) -> AdminRoleSummary:
    return AdminRoleSummary(
        name=role.name,
        grants=[],
        user_count=user_count,
    )


def organization_summary(
    organization: Organization, user_count: int
) -> AdminOrganizationSummary:
    return AdminOrganizationSummary(
        id=organization.id,
        name=organization.name,
        user_count=user_count,
    )


def seed_request_summary(request: SeedRequest) -> AdminSeedRequestSummary:
    return AdminSeedRequestSummary(
        id=str(request.id),
        requester_name=request.requester_name,
        requester_email=request.requester_email,
        requester_institution=request.requester_institution,
        mutant_line=(
            request.mutant_line.name if request.mutant_line is not None else None
        ),
        purpose=request.purpose,
        quantity_requested=(
            float(request.quantity_requested)
            if request.quantity_requested is not None
            else None
        ),
        status=request.status,
        reviewer=(
            request.reviewer.username
            if request.reviewer is not None
            else None
        ),
        reviewed_at=request.reviewed_at,
        tracking_number=request.tracking_number,
        notes=request.notes,
        created_at=request.created_at,
    )


def seed_inventory_row(row: SeedInventory) -> AdminSeedInventoryRow:
    return AdminSeedInventoryRow(
        id=row.id,
        mutant_line=(
            row.mutant_line.name if row.mutant_line is not None else None
        ),
        seed_lot=row.seed_lot,
        quantity_grams=float(row.quantity_grams),
        location=row.location,
        harvest_date=row.harvest_date,
        viability_pct=(
            float(row.viability_pct) if row.viability_pct is not None else None
        ),
        notes=row.notes,
    )


def analysis_job_row(job: AnalysisJob) -> AdminJobRow:
    return AdminJobRow(
        id=str(job.id),
        kind="analysis",
        analysis_type=str(job.analysis_type),
        status=str(job.status),
        user=str(job.user_id) if job.user_id is not None else None,
        created_at=getattr(job, "created_at", None),
        started_at=job.started_at,
        completed_at=job.completed_at,
        error_message=job.error_message,
    )


def blast_job_row(job: BlastJob) -> AdminJobRow:
    return AdminJobRow(
        id=str(job.id),
        kind="blast",
        analysis_type=str(job.program),
        status=str(job.status),
        user=str(job.user_id) if job.user_id is not None else None,
        created_at=job.submitted_at,
        started_at=job.started_at,
        completed_at=job.completed_at,
        error_message=job.error_message,
    )


def blast_database_row(row: BlastDatabase) -> AdminBlastDatabaseRow:
    return AdminBlastDatabaseRow(
        id=row.id,
        name=row.name,
        db_type=str(row.db_type),
        engine=row.engine,
        sequence_type=row.sequence_type,
        assembly_id=row.assembly_id,
        is_active=row.is_active,
        is_default=row.is_default,
        build_status=row.build_status,
        sequence_count=row.sequence_count,
        total_length=row.total_length,
        source_url=row.source_url,
        annotation_version=row.annotation_version,
    )


def entity_row(line: MutantLine) -> AdminEntityRow:
    return AdminEntityRow(
        kind="mutant_line",
        id=line.id,
        public_id=line.public_id,
        name=line.name,
        is_public=line.is_public,
        release_id=line.release_id,
        assembly=None,
        created_at=getattr(line, "created_at", None),
    )


def token_row(row: PersonalAccessToken) -> AdminTokenRow:
    return AdminTokenRow(
        id=str(row.id),
        name=row.name,
        prefix=row.prefix,
        scopes=list(row.scopes or []),
        created_by=str(row.created_by) if row.created_by is not None else None,
        created_at=getattr(row, "created_at", None),
        last_used_at=row.last_used_at,
        expires_at=row.expires_at,
        revoked_at=row.revoked_at,
        is_active=row.is_active,
    )


def storage_object_row(row: MediaAsset) -> AdminStorageObjectRow:
    return AdminStorageObjectRow(
        id=str(row.id),
        object_key=row.object_key,
        original_filename=row.original_filename,
        purpose=row.purpose,
        content_type=row.content_type,
        size_bytes=row.size_bytes,
        checksum_sha256=row.checksum_sha256,
        status=row.status,
        alt_text=row.alt_text,
        uploaded_by=str(row.uploaded_by),
        created_at=getattr(row, "created_at", None),
    )


async def user_display_name(db: AsyncSession, user_id: str) -> str | None:
    """Resolve a display name when a caller needs one; never return a UUID."""
    from sqlalchemy import select

    from ...models.auth import User as UserModel

    try:
        user = (
            await db.execute(
                select(UserModel).where(UserModel.username == user_id)
            )
        ).scalar_one_or_none()
    except Exception:
        return None
    return user.username if user is not None else None


__all__ = [
    "analysis_job_row",
    "blast_database_row",
    "blast_job_row",
    "entity_row",
    "organization_summary",
    "role_summary",
    "seed_inventory_row",
    "seed_request_summary",
    "storage_object_row",
    "token_row",
    "user_summary",
]
