"""Починка схемы учётных записей после замены миграции 0006.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-02

Миграция `0006` была переписана с тем же revision id: сначала она создавала
`app_user`/`auth_session`, затем — `user_account`/`user_session`. Базы, которые
успели обновиться до замены, остаются на `0006`, и Alembic считает их
актуальными, хотя модели уже смотрят в новые таблицы. Здесь приводим такую
схему к текущей; на свежей базе миграция ничего не делает.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _tables() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _columns(table: str) -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table)}


def _indexes(table: str) -> set[str]:
    return {index["name"] for index in sa.inspect(op.get_bind()).get_indexes(table)}


def _rename_index(old: str, new: str) -> None:
    """Имена индексов не влияют на работу, но должны совпадать со свежей схемой."""
    if op.get_bind().dialect.name != "postgresql":
        return
    op.execute(f'ALTER INDEX IF EXISTS "{old}" RENAME TO "{new}"')


def upgrade() -> None:
    tables = _tables()

    if "app_user" in tables and "user_account" not in tables:
        op.rename_table("app_user", "user_account")
        columns = _columns("user_account")
        if "display_name" not in columns:
            op.add_column(
                "user_account",
                sa.Column("display_name", sa.String(length=255), nullable=True),
            )
            op.execute("UPDATE user_account SET display_name = name")
            op.alter_column("user_account", "display_name", nullable=False)
            op.drop_column("user_account", "name")
        if "is_admin" not in columns:
            op.add_column(
                "user_account",
                sa.Column(
                    "is_admin",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                ),
            )
        op.alter_column(
            "user_account",
            "email",
            existing_type=sa.String(length=255),
            type_=sa.String(length=320),
        )
        _rename_index("ix_app_user_email", "ix_user_account_email")

    if "auth_session" in tables and "user_session" not in tables:
        op.rename_table("auth_session", "user_session")
        _rename_index("ix_auth_session_user_id", "ix_user_session_user_id")
        _rename_index("ix_auth_session_token_hash", "ix_user_session_token_hash")

    # Индекс ACL из переписанной 0006 тоже мог не примениться к старой базе.
    if "diagram_acl" in _tables() and "ix_diagram_acl_user_id" not in _indexes("diagram_acl"):
        op.create_index("ix_diagram_acl_user_id", "diagram_acl", ["user_id"], unique=False)


def downgrade() -> None:
    """Обратное переименование не делаем: имена из 0006 — уже не рабочая схема."""
