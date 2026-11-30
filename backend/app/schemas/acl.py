"""Схемы выдачи прав на диаграмму (4.1)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ShareRole = Literal["viewer", "commenter", "editor"]


class AclGrant(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    role: ShareRole = "viewer"


class AclEntryRead(BaseModel):
    user_id: str
    email: str | None
    display_name: str | None
    role: str
