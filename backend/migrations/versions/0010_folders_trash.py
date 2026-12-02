"""Папки библиотеки и корзина схем (1.8.4).

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-02
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "folder",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("owner_id", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("owner_id", "name", name="uq_folder_owner_name"),
    )
    op.create_index("ix_folder_owner_id", "folder", ["owner_id"], unique=False)

    with op.batch_alter_table("diagram") as batch:
        batch.add_column(sa.Column("folder_id", sa.String(length=36), nullable=True))
        batch.add_column(sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
        batch.create_foreign_key(
            "fk_diagram_folder_id",
            "folder",
            ["folder_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_index("ix_diagram_folder_id", ["folder_id"])
        batch.create_index("ix_diagram_deleted_at", ["deleted_at"])


def downgrade() -> None:
    with op.batch_alter_table("diagram") as batch:
        batch.drop_index("ix_diagram_deleted_at")
        batch.drop_index("ix_diagram_folder_id")
        batch.drop_constraint("fk_diagram_folder_id", type_="foreignkey")
        batch.drop_column("deleted_at")
        batch.drop_column("folder_id")
    op.drop_index("ix_folder_owner_id", table_name="folder")
    op.drop_table("folder")
