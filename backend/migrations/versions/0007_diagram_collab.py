"""Состояние CRDT-документа диаграммы для совместного редактирования (4.4).

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-02
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "diagram_collab",
        sa.Column("diagram_id", sa.String(length=36), nullable=False),
        sa.Column("state", sa.LargeBinary(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["diagram_id"], ["diagram.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("diagram_id"),
    )


def downgrade() -> None:
    op.drop_table("diagram_collab")
