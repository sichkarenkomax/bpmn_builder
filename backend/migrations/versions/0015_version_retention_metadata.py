"""Метаданные, закрепление и настройки retention версий.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-04
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "diagram_version",
        sa.Column("reason", sa.String(length=32), nullable=False, server_default="manual"),
    )
    op.add_column(
        "diagram_version",
        sa.Column("pinned", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("diagram", sa.Column("version_retention_days", sa.Integer(), nullable=True))
    op.add_column("diagram", sa.Column("version_limit", sa.Integer(), nullable=True))

    # Старые снимки восстанавливают причину по сообщению, которое писало ядро.
    op.execute(
        """
        UPDATE diagram_version
        SET reason = CASE
            WHEN message LIKE 'Создание%' THEN 'initial'
            WHEN message LIKE 'Восстановлена версия%' THEN 'restore'
            WHEN message LIKE 'Выход участника%' THEN 'participant_left'
            WHEN message = 'Совместное редактирование' THEN 'autosave'
            ELSE 'manual'
        END
        """
    )


def downgrade() -> None:
    op.drop_column("diagram", "version_limit")
    op.drop_column("diagram", "version_retention_days")
    op.drop_column("diagram_version", "pinned")
    op.drop_column("diagram_version", "reason")
