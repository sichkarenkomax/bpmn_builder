"""Схемы выдачи прав на диаграмму (4.1) и массовых прав папкам-группам (4.17)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ShareRole = Literal["viewer", "commenter", "editor"]


class AclGrant(BaseModel):
    """Выдача по `user_id` (выбор из справочника); email — для совместимости."""

    user_id: str | None = Field(default=None, max_length=64)
    email: str | None = Field(default=None, min_length=3, max_length=320)
    role: ShareRole = "viewer"


class AclEntryRead(BaseModel):
    user_id: str
    email: str | None
    display_name: str | None
    role: str


class BulkAccessRequest(BaseModel):
    """4.17: одна роль группе или пользователю сразу на несколько схем.

    Для группы права живут на папке схемы и наследуются вложенными папками;
    для пользователя пишется прямой ACL на каждую выбранную схему.
    `role = null` отзывает доступ.
    """

    diagram_ids: list[str] = Field(min_length=1, max_length=100)
    group_id: str | None = None
    user_id: str | None = None
    role: ShareRole | None = None


class BulkAccessItem(BaseModel):
    diagram_id: str
    title: str
    folder_id: str | None = None
    folder_name: str | None = None
    ok: bool
    message: str | None = None


class BulkAccessResult(BaseModel):
    """`applied=false` — ни одна схема не изменена (атомарность 4.17)."""

    applied: bool
    group_id: str | None = None
    user_id: str | None = None
    role: str | None
    items: list[BulkAccessItem] = Field(default_factory=list)


__all__ = [
    "AclEntryRead",
    "AclGrant",
    "BulkAccessItem",
    "BulkAccessRequest",
    "BulkAccessResult",
    "ShareRole",
]
