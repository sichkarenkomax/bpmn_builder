"""Проверка обновлений (6.6)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class UpdateRead(BaseModel):
    current_version: str
    latest_version: str
    update_available: bool = False
    tag: str | None = None
    url: str | None = None
    notes: str = ""
    published_at: datetime | None = None
    checked: bool = True


__all__ = ["UpdateRead"]
