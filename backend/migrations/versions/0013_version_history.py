"""Индекс истории версий для списка и retention (4.7).

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-04
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "ix_diagram_version_diagram_created",
        "diagram_version",
        ["diagram_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_diagram_version_diagram_created", table_name="diagram_version")
