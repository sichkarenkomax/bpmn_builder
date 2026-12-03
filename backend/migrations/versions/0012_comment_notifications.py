"""Подписки на ветки, уведомления и индексы комментариев (4.5–4.6).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-03
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index("ix_comment_diagram_created", "comment", ["diagram_id", "created_at"])
    op.create_index(
        "ix_comment_diagram_resolved_created",
        "comment",
        ["diagram_id", "resolved_at", "created_at"],
    )
    op.create_index(
        "ix_comment_diagram_author_created",
        "comment",
        ["diagram_id", "author_id", "created_at"],
    )
    op.create_index(
        "ix_comment_diagram_element_created",
        "comment",
        ["diagram_id", "element_id", "created_at"],
    )

    op.create_table(
        "comment_subscription",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("diagram_id", sa.String(length=36), nullable=False),
        sa.Column("element_id", sa.String(length=255), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["diagram_id"], ["diagram.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "diagram_id",
            "element_id",
            "user_id",
            name="uq_comment_subscription",
        ),
    )
    op.create_index(
        "ix_comment_subscription_diagram_id",
        "comment_subscription",
        ["diagram_id"],
    )
    op.create_index("ix_comment_subscription_user_id", "comment_subscription", ["user_id"])
    op.create_index(
        "ix_comment_subscription_thread",
        "comment_subscription",
        ["diagram_id", "element_id"],
    )

    op.create_table(
        "notification",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("diagram_id", sa.String(length=36), nullable=False),
        sa.Column("comment_id", sa.String(length=36), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("author_id", sa.String(length=36), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["comment_id"], ["comment.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["diagram_id"], ["diagram.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "comment_id",
            "kind",
            name="uq_notification_comment_kind",
        ),
    )
    op.create_index("ix_notification_comment_id", "notification", ["comment_id"])
    op.create_index("ix_notification_diagram_id", "notification", ["diagram_id"])
    op.create_index("ix_notification_user_id", "notification", ["user_id"])
    op.create_index(
        "ix_notification_user_unread",
        "notification",
        ["user_id", "read_at", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_notification_user_unread", table_name="notification")
    op.drop_index("ix_notification_user_id", table_name="notification")
    op.drop_index("ix_notification_diagram_id", table_name="notification")
    op.drop_index("ix_notification_comment_id", table_name="notification")
    op.drop_table("notification")

    op.drop_index("ix_comment_subscription_thread", table_name="comment_subscription")
    op.drop_index("ix_comment_subscription_user_id", table_name="comment_subscription")
    op.drop_index("ix_comment_subscription_diagram_id", table_name="comment_subscription")
    op.drop_table("comment_subscription")

    op.drop_index("ix_comment_diagram_element_created", table_name="comment")
    op.drop_index("ix_comment_diagram_author_created", table_name="comment")
    op.drop_index("ix_comment_diagram_resolved_created", table_name="comment")
    op.drop_index("ix_comment_diagram_created", table_name="comment")
