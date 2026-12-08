"""add an explicit live pointer to publication target leases

Revision ID: 0062
Revises: 0061
Create Date: 2026-11-26

Historical ``published`` rows are not proof that a deployment is still live:
after rollback, the restored predecessor remains ``published`` too.  The
lease's live pointer makes that distinction explicit and gives publication and
rollback one serialization point per target.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0062"
down_revision = "0061"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "publication_target_leases",
        sa.Column("current_publication_id", sa.Integer(), nullable=True),
    )
    op.create_foreign_key(
        "fk_publication_target_leases_current_publication",
        "publication_target_leases",
        "static_publications",
        ["current_publication_id"],
        ["id"],
        ondelete="SET NULL",
    )
    # Existing installations had no pointer. The newest non-rolled-back
    # published row is the only recoverable live candidate; targets without
    # one remain null and therefore fail closed on rollback.
    op.execute(
        """
        UPDATE publication_target_leases AS lease
        SET current_publication_id = (
            SELECT publication.id
            FROM static_publications AS publication
            WHERE publication.target = lease.target
              AND publication.status = 'published'
            ORDER BY publication.publication_id DESC
            LIMIT 1
        )
        """
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_publication_target_leases_current_publication",
        "publication_target_leases",
        type_="foreignkey",
    )
    op.drop_column("publication_target_leases", "current_publication_id")
