"""Тип схемы (процесс / хореография) для библиотеки (1.8.1).

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-02
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "diagram",
        sa.Column(
            "diagram_type",
            sa.String(length=32),
            nullable=False,
            server_default="process",
        ),
    )
    # Старые схемы типа не имели: определяем хореографию по текущей версии.
    op.execute(
        """
        UPDATE diagram
           SET diagram_type = 'choreography'
         WHERE current_version_id IN (
               SELECT id FROM diagram_version WHERE xml LIKE '%<bpmn:choreography%'
         )
        """
    )


def downgrade() -> None:
    op.drop_column("diagram", "diagram_type")
