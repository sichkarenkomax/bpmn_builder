"""Схемы комментариев к элементу схемы (1.3.8, 4.5–4.6).

Автор берётся из сессии (4.2): клиент не может прислать чужой `author_id`.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

CommentStatus = Literal["all", "open", "resolved"]


class CommentCreate(BaseModel):
    element_id: str | None = Field(default=None, max_length=255)
    body: str = Field(min_length=1, max_length=4000)


class CommentUpdate(BaseModel):
    body: str | None = Field(default=None, min_length=1, max_length=4000)
    resolved: bool | None = None


class CommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    diagram_id: str
    element_id: str | None
    body: str
    author_id: str | None
    resolved_at: datetime | None
    created_at: datetime


class CommentPage(BaseModel):
    items: list[CommentRead]
    total: int
    limit: int
    offset: int


class CommentSubscriptionUpdate(BaseModel):
    element_id: str | None = Field(default=None, max_length=255)
    subscribed: bool


class CommentSubscriptionRead(BaseModel):
    element_id: str | None
    subscribed: bool


__all__ = [
    "CommentCreate",
    "CommentPage",
    "CommentRead",
    "CommentStatus",
    "CommentSubscriptionRead",
    "CommentSubscriptionUpdate",
    "CommentUpdate",
]
