"""Admin governance services — IAM, seed approvals, operations, entities, tokens, storage.

Every state change in this module writes an :class:`AuditLog` row with the
acting user, the resource, and the before/after values. The audit row is
part of the same transaction as the change: a write that cannot be audited
does not happen.

The read helpers return measured values only. Where a fact cannot be
measured (an unreachable object store, a backup directory that is not
configured), the service reports that fact instead of a fabricated zero.
"""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.exceptions import ConflictError, NotFoundError, ValidationError
from ..core.security import RoleName, effective_roles, hash_password
from ..models.analysis_job import AnalysisJob, AnalysisJobStatus
from ..models.auth import AuditLog, Organization, Role, User
from ..models.blast import BlastDatabase, BlastJob
from ..models.data_publishing import DataSet, Provenance
from ..models.gene_annotation import GeneAnnotationSet
from ..models.media import MediaAsset, MediaAssetStatus
from ..models.personal_access_token import PersonalAccessToken
from ..models.seed import SeedInventory, SeedRequest, SeedRequestStatus
from ..models.variant import MutantLine

# ---------------------------------------------------------------------------
# IAM
# ---------------------------------------------------------------------------


async def _role_by_name(db: AsyncSession, name: str) -> Role:
    role = (
        await db.execute(select(Role).where(Role.name == name))
    ).scalar_one_or_none()
    if role is None:
        raise NotFoundError(f"unknown role: {name}")
    return role


async def list_users(
    db: AsyncSession,
    *,
    query: str | None = None,
    role: str | None = None,
    page: int = 1,
    page_size: int = 50,
) -> tuple[list[User], int]:
    stmt = select(User).where(User.is_deleted.is_(False))
    count_stmt = select(func.count()).select_from(User).where(User.is_deleted.is_(False))
    if query:
        needle = query.strip()
        stmt = stmt.where(User.username.contains(needle) | User.email.contains(needle))
        count_stmt = count_stmt.where(
            User.username.contains(needle) | User.email.contains(needle)
        )
    if role:
        stmt = stmt.join(Role, User.role_id == Role.id).where(Role.name == role)
        count_stmt = (
            count_stmt.join(Role, User.role_id == Role.id).where(Role.name == role)
        )
    total = (await db.execute(count_stmt)).scalar_one()
    rows = (
        await db.execute(
            stmt.order_by(User.created_at.asc())
            .offset(max(page - 1, 0) * page_size)
            .limit(min(page_size, 200))
        )
    ).scalars().all()
    return list(rows), int(total)


async def get_user(db: AsyncSession, user_id: uuid.UUID) -> User:
    user = (
        await db.execute(select(User).where(User.id == user_id))
    ).scalar_one_or_none()
    if user is None:
        raise NotFoundError("User not found")
    return user


async def create_user(
    db: AsyncSession,
    *,
    username: str,
    email: str,
    password: str,
    full_name: str | None,
    role: str,
    organization_id: int | None,
    actor: User,
) -> User:
    existing = (
        await db.execute(
            select(User).where(
                (User.username == username) | (User.email == email)
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ConflictError("username or email is already taken")
    role_row = await _role_by_name(db, role)
    user = User(
        username=username,
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        role_id=role_row.id,
        organization_id=organization_id,
        is_active=True,
    )
    db.add(user)
    await db.flush()
    db.add(
        AuditLog(
            user_id=actor.id,
            action="iam_user_created",
            resource_type="user",
            resource_id=str(user.id),
            new_value={
                "username": username,
                "email": email,
                "role": role,
                "organization_id": organization_id,
            },
        )
    )
    await db.flush()
    return user


async def update_user(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    changes: dict[str, object],
    actor: User,
) -> User:
    user = await get_user(db, user_id)
    before: dict[str, object] = {}
    after: dict[str, object] = {}

    if "role" in changes and changes["role"] is not None:
        role_row = await _role_by_name(db, str(changes["role"]))
        before["role"] = user.role_rel.name if user.role_rel else None
        user.role_id = role_row.id
        after["role"] = role_row.name

    if changes.get("full_name") is not None:
        before["full_name"] = user.full_name
        user.full_name = str(changes["full_name"])
        after["full_name"] = user.full_name

    if "organization_id" in changes:
        organization = changes["organization_id"]
        before["organization_id"] = user.organization_id
        if organization is None:
            user.organization_id = None
        elif isinstance(organization, int):
            user.organization_id = organization
        else:
            raise ValidationError("organization_id must be an integer")
        after["organization_id"] = user.organization_id

    if changes.get("is_active") is not None:
        before["is_active"] = user.is_active
        user.is_active = bool(changes["is_active"])
        after["is_active"] = user.is_active

    if changes.get("is_superuser") is not None:
        before["is_superuser"] = user.is_superuser
        user.is_superuser = bool(changes["is_superuser"])
        after["is_superuser"] = user.is_superuser

    if changes.get("clear_lock"):
        before["locked_until"] = (
            user.locked_until.isoformat() if user.locked_until else None
        )
        user.locked_until = None
        after["locked_until"] = None
    elif changes.get("locked_until") is not None:
        lock_value = changes["locked_until"]
        if not isinstance(lock_value, datetime):
            raise ValidationError("locked_until must be a timestamp")
        before["locked_until"] = (
            user.locked_until.isoformat() if user.locked_until else None
        )
        user.locked_until = lock_value
        after["locked_until"] = lock_value.isoformat()

    if not after:
        raise ValidationError("no supported change was requested")

    db.add(
        AuditLog(
            user_id=actor.id,
            action="iam_user_updated",
            resource_type="user",
            resource_id=str(user.id),
            old_value=before,
            new_value=after,
        )
    )
    await db.flush()
    return user


async def reset_user_password(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    password: str,
    actor: User,
) -> None:
    user = await get_user(db, user_id)
    user.password_hash = hash_password(password)
    db.add(
        AuditLog(
            user_id=actor.id,
            action="iam_password_reset",
            resource_type="user",
            resource_id=str(user.id),
            new_value={"by": str(actor.id)},
        )
    )
    await db.flush()


async def iam_roles(db: AsyncSession) -> list[tuple[Role, int]]:
    rows = (
        await db.execute(
            select(Role, func.count(User.id))
            .outerjoin(User, User.role_id == Role.id)
            .group_by(Role.id)
            .order_by(Role.name.asc())
        )
    ).all()
    return [(role, int(count)) for role, count in rows]


async def iam_organizations(db: AsyncSession) -> list[tuple[Organization, int]]:
    rows = (
        await db.execute(
            select(Organization, func.count(User.id))
            .outerjoin(User, User.organization_id == Organization.id)
            .group_by(Organization.id)
            .order_by(Organization.name.asc())
        )
    ).all()
    return [(org, int(count)) for org, count in rows]


def user_role_names(user: User) -> list[str]:
    """The role names assigned to the user, plus the administrator grant."""
    names: list[str] = []
    if user.role_rel is not None:
        names.append(user.role_rel.name)
    if user.is_superuser:
        names.append(RoleName.ADMINISTRATOR.value)
    return names


def user_effective_roles(user: User) -> list[str]:
    return effective_roles(user_role_names(user))


# ---------------------------------------------------------------------------
# Seed approvals
# ---------------------------------------------------------------------------


async def list_seed_requests(
    db: AsyncSession,
    *,
    status: str | None = None,
) -> tuple[list[SeedRequest], int]:
    stmt = select(SeedRequest)
    count_stmt = select(func.count()).select_from(SeedRequest)
    if status:
        stmt = stmt.where(SeedRequest.status == status)
        count_stmt = count_stmt.where(SeedRequest.status == status)
    total = (await db.execute(count_stmt)).scalar_one()
    rows = (
        await db.execute(stmt.order_by(SeedRequest.created_at.desc()).limit(500))
    ).scalars().all()
    return list(rows), int(total)


async def count_seed_requests_by_status(db: AsyncSession) -> dict[str, int]:
    rows = (
        await db.execute(
            select(SeedRequest.status, func.count()).group_by(SeedRequest.status)
        )
    ).all()
    return {str(status): int(count) for status, count in rows}


async def get_seed_request(db: AsyncSession, request_id: uuid.UUID) -> SeedRequest:
    request = (
        await db.execute(select(SeedRequest).where(SeedRequest.id == request_id))
    ).scalar_one_or_none()
    if request is None:
        raise NotFoundError("Seed request not found")
    return request


async def decide_seed_request(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    decision: str,
    notes: str | None,
    tracking_number: str | None,
    actor: User,
) -> SeedRequest:
    request = await get_seed_request(db, request_id)
    if request.status != SeedRequestStatus.PENDING.value:
        raise ConflictError(
            f"seed request is {request.status}, only pending requests can be decided"
        )
    before = {"status": request.status}
    if decision == "approve":
        request.status = SeedRequestStatus.APPROVED.value
    elif decision == "reject":
        request.status = SeedRequestStatus.REJECTED.value
    else:
        raise ValidationError(f"unsupported decision: {decision}")
    if notes is not None:
        request.notes = notes
    if tracking_number is not None:
        request.tracking_number = tracking_number
    request.reviewer_id = actor.id
    request.reviewed_at = datetime.now(UTC)
    db.add(
        AuditLog(
            user_id=actor.id,
            action=f"seed_request_{decision}",
            resource_type="seed_request",
            resource_id=str(request.id),
            old_value=before,
            new_value={
                "status": request.status,
                "notes": request.notes,
                "tracking_number": request.tracking_number,
            },
        )
    )
    await db.flush()
    return request


async def ship_seed_request(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    tracking_number: str,
    notes: str | None,
    actor: User,
) -> SeedRequest:
    request = await get_seed_request(db, request_id)
    if request.status != SeedRequestStatus.APPROVED.value:
        raise ConflictError(
            f"seed request is {request.status}, only approved requests can ship"
        )
    before = {"status": request.status}
    request.status = SeedRequestStatus.SHIPPED.value
    request.tracking_number = tracking_number
    if notes is not None:
        request.notes = notes
    request.reviewer_id = actor.id
    request.reviewed_at = datetime.now(UTC)
    db.add(
        AuditLog(
            user_id=actor.id,
            action="seed_request_shipped",
            resource_type="seed_request",
            resource_id=str(request.id),
            old_value=before,
            new_value={
                "status": request.status,
                "tracking_number": tracking_number,
            },
        )
    )
    await db.flush()
    return request


async def list_seed_inventory(
    db: AsyncSession,
) -> tuple[list[SeedInventory], int]:
    total = (await db.execute(select(func.count()).select_from(SeedInventory))).scalar_one()
    rows = (
        await db.execute(
            select(SeedInventory).order_by(SeedInventory.id.asc()).limit(500)
        )
    ).scalars().all()
    return list(rows), int(total)


# ---------------------------------------------------------------------------
# Operations — queue and BLAST
# ---------------------------------------------------------------------------


async def queue_counts(db: AsyncSession) -> dict[str, int]:
    analysis = (
        await db.execute(
            select(AnalysisJob.status, func.count()).group_by(AnalysisJob.status)
        )
    ).all()
    blast = (
        await db.execute(select(BlastJob.status, func.count()).group_by(BlastJob.status))
    ).all()
    counts = {
        "analysis_queued": 0,
        "analysis_running": 0,
        "analysis_succeeded": 0,
        "analysis_failed": 0,
        "blast_queued": 0,
        "blast_running": 0,
        "blast_succeeded": 0,
        "blast_failed": 0,
    }
    for status, count in analysis:
        key = f"analysis_{_status_slug(status)}"
        if key in counts:
            counts[key] = int(count)
    for status, count in blast:
        key = f"blast_{_status_slug(status)}"
        if key in counts:
            counts[key] = int(count)
    return counts


def _status_slug(status: object) -> str:
    text = str(status)
    if text.endswith(".queued"):
        return "queued"
    if text.endswith(".running"):
        return "running"
    if text.endswith(".succeeded"):
        return "succeeded"
    if text.endswith(".failed"):
        return "failed"
    return text.rsplit(".", 1)[-1]


async def list_analysis_jobs(
    db: AsyncSession,
    *,
    status: str | None = None,
    page: int = 1,
    page_size: int = 50,
) -> tuple[list[AnalysisJob], int]:
    stmt = select(AnalysisJob)
    count_stmt = select(func.count()).select_from(AnalysisJob)
    if status:
        stmt = stmt.where(AnalysisJob.status == status)
        count_stmt = count_stmt.where(AnalysisJob.status == status)
    total = (await db.execute(count_stmt)).scalar_one()
    rows = (
        await db.execute(
            stmt.order_by(AnalysisJob.created_at.desc())
            .offset(max(page - 1, 0) * page_size)
            .limit(min(page_size, 200))
        )
    ).scalars().all()
    return list(rows), int(total)


async def list_blast_jobs(
    db: AsyncSession,
    *,
    status: str | None = None,
    page: int = 1,
    page_size: int = 50,
) -> tuple[list[BlastJob], int]:
    stmt = select(BlastJob)
    count_stmt = select(func.count()).select_from(BlastJob)
    if status:
        stmt = stmt.where(BlastJob.status == status)
        count_stmt = count_stmt.where(BlastJob.status == status)
    total = (await db.execute(count_stmt)).scalar_one()
    rows = (
        await db.execute(
            stmt.order_by(BlastJob.submitted_at.desc())
            .offset(max(page - 1, 0) * page_size)
            .limit(min(page_size, 200))
        )
    ).scalars().all()
    return list(rows), int(total)


async def cancel_analysis_job(
    db: AsyncSession,
    *,
    job_id: uuid.UUID,
    actor: User,
) -> AnalysisJob:
    job = (
        await db.execute(select(AnalysisJob).where(AnalysisJob.id == job_id))
    ).scalar_one_or_none()
    if job is None:
        raise NotFoundError("Analysis job not found")
    terminal = {
        AnalysisJobStatus.SUCCEEDED.value,
        AnalysisJobStatus.FAILED.value,
        AnalysisJobStatus.CANCELLED.value,
    }
    if job.status in terminal:
        raise ConflictError(f"analysis job is already {job.status}")
    before = {"status": job.status}
    job.status = AnalysisJobStatus.CANCELLED.value
    job.error_message = "cancelled by an administrator"
    job.completed_at = datetime.now(UTC)
    db.add(
        AuditLog(
            user_id=actor.id,
            action="analysis_job_cancelled",
            resource_type="analysis_job",
            resource_id=str(job.id),
            old_value=before,
            new_value={"status": job.status},
        )
    )
    await db.flush()
    return job


async def list_blast_databases(db: AsyncSession) -> list[BlastDatabase]:
    rows = (
        await db.execute(select(BlastDatabase).order_by(BlastDatabase.name.asc()))
    ).scalars().all()
    return list(rows)


async def set_blast_database_active(
    db: AsyncSession,
    *,
    database_id: int,
    is_active: bool,
    reason: str | None,
    actor: User,
) -> BlastDatabase:
    database = (
        await db.execute(select(BlastDatabase).where(BlastDatabase.id == database_id))
    ).scalar_one_or_none()
    if database is None:
        raise NotFoundError("BLAST database not found")
    before = {"is_active": database.is_active}
    database.is_active = is_active
    db.add(
        AuditLog(
            user_id=actor.id,
            action="blast_database_activated"
            if is_active
            else "blast_database_deactivated",
            resource_type="blast_database",
            resource_id=str(database.id),
            old_value=before,
            new_value={"is_active": is_active, "reason": reason},
        )
    )
    await db.flush()
    return database


# ---------------------------------------------------------------------------
# Entity governance
# ---------------------------------------------------------------------------


async def list_mutant_lines(
    db: AsyncSession,
    *,
    query: str | None = None,
    only_hidden: bool = False,
    page: int = 1,
    page_size: int = 50,
) -> tuple[list[MutantLine], int]:
    stmt = select(MutantLine).where(MutantLine.is_deleted.is_(False))
    count_stmt = (
        select(func.count()).select_from(MutantLine).where(MutantLine.is_deleted.is_(False))
    )
    if query:
        needle = query.strip()
        stmt = stmt.where(
            MutantLine.name.contains(needle) | MutantLine.public_id.contains(needle)
        )
        count_stmt = count_stmt.where(
            MutantLine.name.contains(needle) | MutantLine.public_id.contains(needle)
        )
    if only_hidden:
        stmt = stmt.where(MutantLine.is_public.is_(False))
        count_stmt = count_stmt.where(MutantLine.is_public.is_(False))
    total = (await db.execute(count_stmt)).scalar_one()
    rows = (
        await db.execute(
            stmt.order_by(MutantLine.id.asc())
            .offset(max(page - 1, 0) * page_size)
            .limit(min(page_size, 200))
        )
    ).scalars().all()
    return list(rows), int(total)


async def set_mutant_line_visibility(
    db: AsyncSession,
    *,
    line_id: int,
    is_public: bool,
    release_id: int | None,
    reason: str | None,
    actor: User,
) -> MutantLine:
    line = (
        await db.execute(select(MutantLine).where(MutantLine.id == line_id))
    ).scalar_one_or_none()
    if line is None:
        raise NotFoundError("Mutant line not found")
    if is_public and not line.public_id:
        # A published mutant requires a stable public identifier; publishing
        # without one would expose an internal key as public identity.
        raise ConflictError(
            "mutant line has no public_id; assign one before publishing it"
        )
    before = {"is_public": line.is_public, "release_id": line.release_id}
    line.is_public = is_public
    if release_id is not None:
        line.release_id = release_id
    db.add(
        AuditLog(
            user_id=actor.id,
            action="entity_published" if is_public else "entity_hidden",
            resource_type="mutant_line",
            resource_id=str(line.id),
            old_value=before,
            new_value={
                "is_public": line.is_public,
                "release_id": line.release_id,
                "reason": reason,
            },
        )
    )
    await db.flush()
    return line


async def governance_summary(db: AsyncSession) -> dict[str, int]:
    total = (
        await db.execute(
            select(func.count()).select_from(MutantLine).where(
                MutantLine.is_deleted.is_(False)
            )
        )
    ).scalar_one()
    public = (
        await db.execute(
            select(func.count()).select_from(MutantLine).where(
                MutantLine.is_deleted.is_(False), MutantLine.is_public.is_(True)
            )
        )
    ).scalar_one()
    without_public_id = (
        await db.execute(
            select(func.count()).select_from(MutantLine).where(
                MutantLine.is_deleted.is_(False),
                MutantLine.public_id.is_(None),
            )
        )
    ).scalar_one()
    annotation_sets = (
        await db.execute(select(func.count()).select_from(GeneAnnotationSet))
    ).scalar_one()
    return {
        "mutant_lines_total": int(total),
        "mutant_lines_public": int(public),
        "mutant_lines_hidden": int(total) - int(public),
        "mutant_lines_without_public_id": int(without_public_id),
        "annotation_sets_total": int(annotation_sets),
    }


# ---------------------------------------------------------------------------
# Tokens
# ---------------------------------------------------------------------------


def _hash_token(plaintext: str) -> str:
    return hashlib.sha256(plaintext.encode("utf-8")).hexdigest()


async def list_tokens(db: AsyncSession) -> list[PersonalAccessToken]:
    rows = (
        await db.execute(
            select(PersonalAccessToken).order_by(PersonalAccessToken.created_at.desc())
        )
    ).scalars().all()
    return list(rows)


async def create_token(
    db: AsyncSession,
    *,
    name: str,
    scopes: list[str],
    expires_at: datetime | None,
    actor: User,
) -> tuple[PersonalAccessToken, str]:
    """Create a token and return the row plus the plaintext, shown once."""
    plaintext = "smdb_" + secrets.token_urlsafe(32)
    token = PersonalAccessToken(
        name=name,
        prefix=plaintext[:12],
        token_hash=_hash_token(plaintext),
        scopes=list(scopes),
        created_by=actor.id,
        expires_at=expires_at,
    )
    db.add(token)
    await db.flush()
    db.add(
        AuditLog(
            user_id=actor.id,
            action="token_created",
            resource_type="personal_access_token",
            resource_id=str(token.id),
            new_value={"name": name, "prefix": token.prefix, "scopes": list(scopes)},
        )
    )
    await db.flush()
    return token, plaintext


async def revoke_token(
    db: AsyncSession,
    *,
    token_id: uuid.UUID,
    reason: str | None,
    actor: User,
) -> PersonalAccessToken:
    token = (
        await db.execute(
            select(PersonalAccessToken).where(PersonalAccessToken.id == token_id)
        )
    ).scalar_one_or_none()
    if token is None:
        raise NotFoundError("Token not found")
    if token.revoked_at is not None:
        raise ConflictError("token is already revoked")
    revoked_at = datetime.now(UTC)
    token.revoked_at = revoked_at
    if reason:
        token.reason = reason
    db.add(
        AuditLog(
            user_id=actor.id,
            action="token_revoked",
            resource_type="personal_access_token",
            resource_id=str(token.id),
            old_value={"revoked_at": None},
            new_value={
                "revoked_at": revoked_at.isoformat(),
                "reason": reason,
            },
        )
    )
    await db.flush()
    return token


# ---------------------------------------------------------------------------
# System storage
# ---------------------------------------------------------------------------


async def storage_overview(db: AsyncSession) -> dict[str, object]:
    assets_total = (
        await db.execute(select(func.count()).select_from(MediaAsset))
    ).scalar_one()
    ready = (
        await db.execute(
            select(func.count())
            .select_from(MediaAsset)
            .where(MediaAsset.status == MediaAssetStatus.READY.value)
        )
    ).scalar_one()
    archived = (
        await db.execute(
            select(func.count())
            .select_from(MediaAsset)
            .where(MediaAsset.status == MediaAssetStatus.ARCHIVED.value)
        )
    ).scalar_one()
    total_bytes = (
        await db.execute(select(func.coalesce(func.sum(MediaAsset.size_bytes), 0)))
    ).scalar_one()
    datasets = (
        await db.execute(select(func.count()).select_from(DataSet))
    ).scalar_one()
    provenance = (
        await db.execute(select(func.count()).select_from(Provenance))
    ).scalar_one()
    return {
        # The object store itself is not probed here: these are counts from
        # the PostgreSQL ledger, not a health check. `None` is an unmeasured
        # value, deliberately rendered as "—" by the console; a fabricated
        # `True` would look like a healthy probe that never happened.
        "object_store_reachable": None,
        "object_store_detail": "asset counts measured from PostgreSQL; object store not probed",
        "assets_total": int(assets_total),
        "assets_ready": int(ready),
        "assets_archived": int(archived),
        "total_bytes": int(total_bytes),
        "datasets_total": int(datasets),
        "provenance_rows": int(provenance),
    }


async def list_storage_objects(
    db: AsyncSession,
    *,
    purpose: str | None = None,
    status: str | None = None,
    page: int = 1,
    page_size: int = 50,
) -> tuple[list[MediaAsset], int, int]:
    stmt = select(MediaAsset)
    count_stmt = select(func.count()).select_from(MediaAsset)
    if purpose:
        stmt = stmt.where(MediaAsset.purpose == purpose)
        count_stmt = count_stmt.where(MediaAsset.purpose == purpose)
    if status:
        stmt = stmt.where(MediaAsset.status == status)
        count_stmt = count_stmt.where(MediaAsset.status == status)
    total = (await db.execute(count_stmt)).scalar_one()
    total_bytes = (
        await db.execute(
            select(func.coalesce(func.sum(MediaAsset.size_bytes), 0)).where(
                *([MediaAsset.purpose == purpose] if purpose else [])
            )
        )
    ).scalar_one()
    rows = (
        await db.execute(
            stmt.order_by(MediaAsset.created_at.desc())
            .offset(max(page - 1, 0) * page_size)
            .limit(min(page_size, 200))
        )
    ).scalars().all()
    return list(rows), int(total), int(total_bytes)


async def set_storage_object_status(
    db: AsyncSession,
    *,
    asset_id: uuid.UUID,
    status: str,
    reason: str | None,
    actor: User,
) -> MediaAsset:
    asset = (
        await db.execute(select(MediaAsset).where(MediaAsset.id == asset_id))
    ).scalar_one_or_none()
    if asset is None:
        raise NotFoundError("Storage object not found")
    if status not in (MediaAssetStatus.READY.value, MediaAssetStatus.ARCHIVED.value):
        raise ValidationError(f"unsupported status: {status}")
    before = {"status": asset.status}
    asset.status = status
    if status == MediaAssetStatus.ARCHIVED.value:
        asset.archived_at = datetime.now(UTC)
    else:
        asset.archived_at = None
    db.add(
        AuditLog(
            user_id=actor.id,
            action=f"storage_object_{status}",
            resource_type="media_asset",
            resource_id=str(asset.id),
            old_value=before,
            new_value={"status": status, "reason": reason},
        )
    )
    await db.flush()
    return asset


def default_token_expiry(days: int = 90) -> datetime:
    """Expiry helper for the console's default token lifetime."""
    return datetime.now(UTC) + timedelta(days=days)


__all__ = [
    "cancel_analysis_job",
    "count_seed_requests_by_status",
    "create_token",
    "create_user",
    "decide_seed_request",
    "default_token_expiry",
    "get_seed_request",
    "get_user",
    "governance_summary",
    "iam_organizations",
    "iam_roles",
    "list_analysis_jobs",
    "list_blast_databases",
    "list_blast_jobs",
    "list_mutant_lines",
    "list_seed_inventory",
    "list_seed_requests",
    "list_storage_objects",
    "list_tokens",
    "list_users",
    "queue_counts",
    "reset_user_password",
    "revoke_token",
    "set_blast_database_active",
    "set_mutant_line_visibility",
    "set_storage_object_status",
    "ship_seed_request",
    "storage_overview",
    "update_user",
    "user_effective_roles",
    "user_role_names",
]
