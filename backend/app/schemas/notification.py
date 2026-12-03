"""Уведомления об упоминаниях и ответах в комментариях (4.5)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class NotificationRead(BaseModel):
    id: str
    kind: str
    diagram_id: str
    diagram_title: str
    comment_id: str
    element_id: str | None
    author_id: str | None
    author_name: str | None
    body: str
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


__all__ = [
    "NotificationPage",
    "NotificationPatch",
    "NotificationRead",
    "NotificationReadAll",
]
