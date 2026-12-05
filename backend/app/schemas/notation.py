"""Публичное описание нотации для пикера на фронтенде (5.6.1)."""

from __future__ import annotations

from pydantic import BaseModel


class NotationRead(BaseModel):
    name: str
    title: str
    diagram_type: str
    description: str
    icon: str
    builtin: bool


__all__ = ["NotationRead"]
