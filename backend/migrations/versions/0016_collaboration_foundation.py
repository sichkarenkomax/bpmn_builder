"""4.9–4.12: публичные ссылки, безопасность, общие раскладки и группы.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-05
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "diagram_share",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "diagram_id",
            sa.String(length=36),
            sa.ForeignKey("diagram.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("label", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("created_by", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_diagram_share_diagram_id", "diagram_share", ["diagram_id"])
    op.create_index("ix_diagram_share_token_hash", "diagram_share", ["token_hash"], unique=True)

    op.create_table(
        "security_setting",
        sa.Column("id", sa.String(length=32), primary_key=True),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("updated_by", sa.String(length=64), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "shared_properties_layout",
        sa.Column("id", sa.String(length=32), primary_key=True),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("updated_by", sa.String(length=64), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "access_group",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column(
            "parent_id",
            sa.String(length=36),
            sa.ForeignKey("access_group.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_by", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_access_group_parent_id", "access_group", ["parent_id"])

    op.create_table(
        "access_group_member",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "group_id",
            sa.String(length=36),
            sa.ForeignKey("access_group.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("user_account.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("group_id", "user_id", name="uq_access_group_member"),
    )
    op.create_index("ix_access_group_member_group_id", "access_group_member", ["group_id"])
    op.create_index("ix_access_group_member_user_id", "access_group_member", ["user_id"])

    op.create_table(
        "folder_group_access",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "folder_id",
            sa.String(length=36),
            sa.ForeignKey("folder.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "group_id",
            sa.String(length=36),
            sa.ForeignKey("access_group.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("role", sa.String(length=32), nullable=False, server_default="viewer"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("folder_id", "group_id", name="uq_folder_group_access"),
    )
    op.create_index("ix_folder_group_access_folder_id", "folder_group_access", ["folder_id"])
    op.create_index("ix_folder_group_access_group_id", "folder_group_access", ["group_id"])


def downgrade() -> None:
    op.drop_table("folder_group_access")
    op.drop_table("access_group_member")
    op.drop_table("access_group")
    op.drop_table("shared_properties_layout")
    op.drop_table("security_setting")
    op.drop_table("diagram_share")


__all__ = ["downgrade", "revision", "upgrade"]
