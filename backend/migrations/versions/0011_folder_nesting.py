"""Вложенность папок библиотеки (1.8.6).

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-02
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("folder") as batch:
        batch.add_column(sa.Column("parent_id", sa.String(length=36), nullable=True))
        batch.create_foreign_key(
            "fk_folder_parent_id",
            "folder",
            ["parent_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_index("ix_folder_parent_id", ["parent_id"])


def downgrade() -> None:
    with op.batch_alter_table("folder") as batch:
        batch.drop_index("ix_folder_parent_id")
        batch.drop_constraint("fk_folder_parent_id", type_="foreignkey")
        batch.drop_column("parent_id")
