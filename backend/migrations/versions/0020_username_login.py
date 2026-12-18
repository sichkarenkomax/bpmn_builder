"""Логин для входа и необязательный email у учётной записи.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-18
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("user_account", sa.Column("username", sa.String(length=64), nullable=True))
    op.create_index("ix_user_account_username", "user_account", ["username"], unique=True)
    op.alter_column(
        "user_account",
        "email",
        existing_type=sa.String(length=320),
        nullable=True,
    )


def downgrade() -> None:
    op.alter_column(
        "user_account",
        "email",
        existing_type=sa.String(length=320),
        nullable=False,
    )
    op.drop_index("ix_user_account_username", table_name="user_account")
    op.drop_column("user_account", "username")
