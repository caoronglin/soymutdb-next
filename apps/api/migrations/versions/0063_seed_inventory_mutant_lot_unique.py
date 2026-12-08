"""Add unique constraint on seed_inventory(mutant_line_id, seed_lot) for idempotent seed imports.

Revision ID: 0063
Revises: 0062
Create Date: 2026-12-07
"""

from __future__ import annotations

from alembic import op

revision: str = "0063"
down_revision: str = "0062"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_unique_constraint(
        "uq_seed_inventory_mutant_lot",
        "seed_inventory",
        ["mutant_line_id", "seed_lot"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "uq_seed_inventory_mutant_lot",
        "seed_inventory",
        type_="unique",
    )
