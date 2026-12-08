"""Admin governance schemas — IAM, seed approvals, operations, entities, tokens, storage.

These six surfaces are the admin console's governed modules. Every write
schema is explicit about what the caller may change; nothing is inferred
from a generic "payload" dict, so the OpenAPI contract documents the
allowed changes instead of hiding them.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

# ---------------------------------------------------------------------------
# IAM — users, roles, organizations
# ---------------------------------------------------------------------------


class AdminUserSummary(BaseModel):
    id: str
    username: str
    email: str
    full_name: str | None = None
    role: str | None = None
    effective_roles: list[str] = Field(default_factory=list)
    organization: str | None = None
    is_active: bool = True
    is_superuser: bool = False
    locked_until: datetime | None = None
    last_login_at: datetime | None = None
    created_at: datetime | None = None


class AdminUserListResponse(BaseModel):
    items: list[AdminUserSummary] = Field(default_factory=list)
    total: int = 0
    page: int = 1
    page_size: int = 50


class AdminRoleSummary(BaseModel):
    name: str
    grants: list[str] = Field(default_factory=list)
    user_count: int = 0


class AdminOrganizationSummary(BaseModel):
    id: int
    name: str
    user_count: int = 0


class AdminIamOverview(BaseModel):
    """Counts the console header renders; measured, never assumed."""

    users_total: int = 0
    users_active: int = 0
    users_locked: int = 0
    roles: list[AdminRoleSummary] = Field(default_factory=list)
    organizations: list[AdminOrganizationSummary] = Field(default_factory=list)


class AdminUserCreateRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    email: EmailStr
    password: str = Field(min_length=12, max_length=256)
    full_name: str | None = Field(default=None, max_length=256)
    role: str = Field(default="viewer", max_length=64)
    organization_id: int | None = None


class AdminUserUpdateRequest(BaseModel):
    """Partial update. ``None`` means "unchanged"; there is no "unset"."""

    full_name: str | None = Field(default=None, max_length=256)
    role: str | None = Field(default=None, max_length=64)
    organization_id: int | None = None
    is_active: bool | None = None
    is_superuser: bool | None = None
    locked_until: datetime | None = None
    clear_lock: bool = False


class AdminPasswordResetRequest(BaseModel):
    password: str = Field(min_length=12, max_length=256)


class AdminUserDetailResponse(AdminUserSummary):
    """Detail adds the fields only the single-user view may show."""

    roles_catalog: list[AdminRoleSummary] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Seed approvals
# ---------------------------------------------------------------------------


class AdminSeedRequestSummary(BaseModel):
    id: str
    requester_name: str
    requester_email: str
    requester_institution: str
    mutant_line: str | None = None
    purpose: str = ""
    quantity_requested: float | None = None
    status: str
    reviewer: str | None = None
    reviewed_at: datetime | None = None
    tracking_number: str | None = None
    notes: str | None = None
    created_at: datetime | None = None


class AdminSeedRequestListResponse(BaseModel):
    items: list[AdminSeedRequestSummary] = Field(default_factory=list)
    total: int = 0
    pending: int = 0


class AdminSeedDecisionRequest(BaseModel):
    decision: Literal["approve", "reject"]
    notes: str | None = Field(default=None, max_length=2000)
    tracking_number: str | None = Field(default=None, max_length=128)


class AdminSeedShipRequest(BaseModel):
    tracking_number: str = Field(min_length=1, max_length=128)
    notes: str | None = Field(default=None, max_length=2000)


class AdminSeedInventoryRow(BaseModel):
    id: int
    mutant_line: str | None = None
    seed_lot: str
    quantity_grams: float
    location: str | None = None
    harvest_date: date | None = None
    viability_pct: float | None = None
    notes: str | None = None


class AdminSeedInventoryResponse(BaseModel):
    items: list[AdminSeedInventoryRow] = Field(default_factory=list)
    total: int = 0


# ---------------------------------------------------------------------------
# Operations — queue and BLAST
# ---------------------------------------------------------------------------


class AdminQueueCounts(BaseModel):
    analysis_queued: int = 0
    analysis_running: int = 0
    analysis_succeeded: int = 0
    analysis_failed: int = 0
    blast_queued: int = 0
    blast_running: int = 0
    blast_succeeded: int = 0
    blast_failed: int = 0


class AdminJobRow(BaseModel):
    id: str
    kind: Literal["analysis", "blast"]
    analysis_type: str
    status: str
    user: str | None = None
    created_at: datetime | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    error_message: str | None = None


class AdminJobListResponse(BaseModel):
    items: list[AdminJobRow] = Field(default_factory=list)
    total: int = 0
    counts: AdminQueueCounts = Field(default_factory=AdminQueueCounts)


class AdminBlastDatabaseRow(BaseModel):
    id: int
    name: str
    db_type: str
    engine: str
    sequence_type: str | None = None
    assembly_id: int | None = None
    is_active: bool = True
    is_default: bool = False
    build_status: str | None = None
    sequence_count: int = 0
    total_length: int = 0
    source_url: str | None = None
    annotation_version: str | None = None


class AdminBlastDatabaseListResponse(BaseModel):
    items: list[AdminBlastDatabaseRow] = Field(default_factory=list)
    total: int = 0


class AdminBlastDatabaseToggleRequest(BaseModel):
    is_active: bool
    reason: str | None = Field(default=None, max_length=1000)


# ---------------------------------------------------------------------------
# Entity governance
# ---------------------------------------------------------------------------


class AdminEntityRow(BaseModel):
    kind: Literal["mutant_line"]
    id: int
    public_id: str | None = None
    name: str
    is_public: bool = False
    release_id: int | None = None
    assembly: str | None = None
    created_at: datetime | None = None


class AdminEntityListResponse(BaseModel):
    items: list[AdminEntityRow] = Field(default_factory=list)
    total: int = 0
    hidden: int = 0


class AdminEntityVisibilityRequest(BaseModel):
    is_public: bool
    release_id: int | None = None
    reason: str | None = Field(default=None, max_length=1000)


class AdminEntityGovernanceSummary(BaseModel):
    mutant_lines_total: int = 0
    mutant_lines_public: int = 0
    mutant_lines_hidden: int = 0
    mutant_lines_without_public_id: int = 0
    annotation_sets_total: int = 0


# ---------------------------------------------------------------------------
# Tokens
# ---------------------------------------------------------------------------


class AdminTokenRow(BaseModel):
    id: str
    name: str
    prefix: str
    scopes: list[str] = Field(default_factory=list)
    created_by: str | None = None
    created_at: datetime | None = None
    last_used_at: datetime | None = None
    expires_at: datetime | None = None
    revoked_at: datetime | None = None
    is_active: bool = True


class AdminTokenListResponse(BaseModel):
    items: list[AdminTokenRow] = Field(default_factory=list)
    total: int = 0


class AdminTokenCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    scopes: list[str] = Field(default_factory=list)
    expires_at: datetime | None = None


class AdminTokenCreatedResponse(BaseModel):
    """The plaintext token is returned exactly once, here."""

    id: str
    name: str
    prefix: str
    token: str
    scopes: list[str] = Field(default_factory=list)
    expires_at: datetime | None = None


# ---------------------------------------------------------------------------
# System storage
# ---------------------------------------------------------------------------


class AdminStorageObjectRow(BaseModel):
    id: str
    object_key: str
    original_filename: str
    purpose: str
    content_type: str
    size_bytes: int
    checksum_sha256: str
    status: str
    alt_text: str | None = None
    uploaded_by: str | None = None
    created_at: datetime | None = None


class AdminStorageListResponse(BaseModel):
    items: list[AdminStorageObjectRow] = Field(default_factory=list)
    total: int = 0
    total_bytes: int = 0


class AdminStorageOverview(BaseModel):
    """Object-store facts measured from the database.

    ``object_store_reachable`` is reported as measured: when the store cannot
    be reached the overview says so instead of reporting a healthy zero.
    """

    # Tri-state on purpose: `None` means "not probed", never "healthy".
    # A boolean default of True would fabricate a绿灯 the service did not measure.
    object_store_reachable: bool | None = None
    object_store_detail: str
    assets_total: int = 0
    assets_ready: int = 0
    assets_archived: int = 0
    total_bytes: int = 0
    datasets_total: int = 0
    provenance_rows: int = 0


class AdminStorageAssetStatusRequest(BaseModel):
    status: Literal["ready", "archived"]
    reason: str | None = Field(default=None, max_length=1000)


class AdminStorageBackupRow(BaseModel):
    name: str
    created_at: datetime | None = None
    size_bytes: int | None = None
    detail: str | None = None


class AdminStorageBackupResponse(BaseModel):
    configured: bool
    items: list[AdminStorageBackupRow] = Field(default_factory=list)
    detail: str


__all__ = [
    "AdminBlastDatabaseListResponse",
    "AdminBlastDatabaseRow",
    "AdminBlastDatabaseToggleRequest",
    "AdminEntityGovernanceSummary",
    "AdminEntityListResponse",
    "AdminEntityRow",
    "AdminEntityVisibilityRequest",
    "AdminIamOverview",
    "AdminJobListResponse",
    "AdminJobRow",
    "AdminOrganizationSummary",
    "AdminPasswordResetRequest",
    "AdminQueueCounts",
    "AdminRoleSummary",
    "AdminSeedDecisionRequest",
    "AdminSeedInventoryResponse",
    "AdminSeedInventoryRow",
    "AdminSeedRequestListResponse",
    "AdminSeedRequestSummary",
    "AdminSeedShipRequest",
    "AdminStorageAssetStatusRequest",
    "AdminStorageBackupResponse",
    "AdminStorageBackupRow",
    "AdminStorageListResponse",
    "AdminStorageObjectRow",
    "AdminStorageOverview",
    "AdminTokenCreateRequest",
    "AdminTokenCreatedResponse",
    "AdminTokenListResponse",
    "AdminTokenRow",
    "AdminUserCreateRequest",
    "AdminUserDetailResponse",
    "AdminUserListResponse",
    "AdminUserSummary",
    "AdminUserUpdateRequest",
]
