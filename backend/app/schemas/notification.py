"""Единые уведомления: комментарии (4.5) и события модулей (5.5.4)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field


class NotificationRead(BaseModel):
    id: str
    kind: str
    #: Уведомление комментария: схема и ветка.
    diagram_id: str | None = None
    diagram_title: str | None = None
    comment_id: str | None = None
    element_id: str | None = None
    author_id: str | None = None
    author_name: str | None = None
    #: Событие модуля: имя модуля, объект и готовая ссылка на него.
    module: str | None = None
    object_type: str | None = None
    object_id: str | None = None
    title: str | None = None
    url: str | None = None
    body: str = ""
    created_at: datetime
    read_at: datetime | None


class NotificationPage(BaseModel):
    items: list[NotificationRead]
    total: int
    unread: int
    limit: int
    offset: int


class NotificationPatch(BaseModel):
    read: bool


class NotificationReadAll(BaseModel):
    updated: int


class NotificationCreate(BaseModel):
    """Событие модуля в общий центр; используется контрактом `notify`."""

    user_id: str = Field(min_length=1, max_length=64)
    module: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=255)
    body: str = Field(default="", max_length=5000)
    url: str | None = Field(default=None, max_length=1024)
    object_type: str | None = Field(default=None, max_length=64)
    object_id: str | None = Field(default=None, max_length=64)
    dedupe_key: str | None = Field(default=None, max_length=255)
    kind: str = Field(default="module", max_length=16)


__all__ = [
    "NotificationCreate",
    "NotificationPage",
    "NotificationPatch",
    "NotificationRead",
    "NotificationReadAll",
]
