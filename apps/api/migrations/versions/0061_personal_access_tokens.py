"""Add the admin-issued personal access token ledger.

The token plaintext is never stored: this table keeps only a SHA-256 digest
and the display prefix. A leaked database row therefore cannot be replayed
against the API. Revocation and expiry are nullable timestamps so the console
can distinguish "never revoked" from a measured revocation time.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision: str = "0061"
down_revision: str | None = "0060"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.create_table(
        "personal_access_tokens",
        sa.Column("id", sa.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("prefix", sa.String(length=16), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("scopes", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.UUID(as_uuid=True), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_pat_created_by", ondelete="SET NULL"
        ),
        sa.UniqueConstraint("token_hash", name="uq_pat_token_hash"),
    )
    op.create_index("ix_personal_access_tokens_prefix", "personal_access_tokens", ["prefix"])
    op.create_index(
        "ix_pat_active", "personal_access_tokens", ["revoked_at", "expires_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_pat_active", table_name="personal_access_tokens")
    op.drop_index(
        "ix_personal_access_tokens_prefix", table_name="personal_access_tokens"
    )
    op.drop_table("personal_access_tokens")
