"""Публичные ссылки с паролем/сроком и уведомления модулей (5.5.4).

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-05
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Владелец видит готовый адрес ссылки в любой момент; hash остаётся для
    # быстрого поиска при открытии.
    op.add_column("diagram_share", sa.Column("token", sa.String(length=64), nullable=True))
    op.add_column("diagram_share", sa.Column("password_hash", sa.String(length=255), nullable=True))
    op.add_column(
        "diagram_share", sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True)
    )

    op.alter_column("notification", "diagram_id", existing_type=sa.String(length=36), nullable=True)
    op.alter_column("notification", "comment_id", existing_type=sa.String(length=36), nullable=True)
    op.add_column("notification", sa.Column("module", sa.String(length=64), nullable=True))
    op.add_column("notification", sa.Column("object_type", sa.String(length=64), nullable=True))
    op.add_column("notification", sa.Column("object_id", sa.String(length=64), nullable=True))
    op.add_column("notification", sa.Column("title", sa.String(length=255), nullable=True))
    op.add_column("notification", sa.Column("body", sa.Text(), nullable=True))
    op.add_column("notification", sa.Column("url", sa.String(length=1024), nullable=True))
    op.add_column("notification", sa.Column("dedupe_key", sa.String(length=255), nullable=True))
    op.create_index(
        "ix_notification_user_dedupe",
        "notification",
        ["user_id", "dedupe_key"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("ix_notification_user_dedupe", table_name="notification")
    op.drop_column("notification", "dedupe_key")
    op.drop_column("notification", "url")
    op.drop_column("notification", "body")
    op.drop_column("notification", "title")
    op.drop_column("notification", "object_id")
    op.drop_column("notification", "object_type")
    op.drop_column("notification", "module")
    op.alter_column(
        "notification", "comment_id", existing_type=sa.String(length=36), nullable=False
    )
    op.alter_column(
        "notification", "diagram_id", existing_type=sa.String(length=36), nullable=False
    )

    op.drop_column("diagram_share", "expires_at")
    op.drop_column("diagram_share", "password_hash")
    op.drop_column("diagram_share", "token")
