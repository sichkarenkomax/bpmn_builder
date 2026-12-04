"""Схемы вложений (4.8)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class AttachmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    diagram_id: str
    element_id: str | None
    filename: str
    content_type: str | None
    size: int
    created_at: datetime
    previewable: bool = False
