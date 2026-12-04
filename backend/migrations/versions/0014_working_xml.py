"""Рабочая копия XML отдельно от версий истории.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-04
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("diagram", sa.Column("working_xml", sa.Text(), nullable=True))
    # Старые базы продолжают открываться: текущая версия становится рабочей копией.
    op.execute(
        """
        UPDATE diagram
        SET working_xml = (
            SELECT diagram_version.xml
            FROM diagram_version
            WHERE diagram_version.id = diagram.current_version_id
        )
        WHERE working_xml IS NULL
        """
    )


def downgrade() -> None:
    op.drop_column("diagram", "working_xml")
