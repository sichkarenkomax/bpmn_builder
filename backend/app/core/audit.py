"""Журнал аудита 4.16–4.17.

Запись добавляется в ту же транзакцию, что и изменение: если изменение
откатилось, события в журнале тоже не будет.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.acl import Principal
from app.db.models import AuditEvent


async def record_audit(
    session: AsyncSession,
    principal: Principal,
    *,
    action: str,
    subject_type: str,
    subject_id: str,
    subject_name: str | None = None,
    details: dict[str, Any] | None = None,
) -> AuditEvent:
    event = AuditEvent(
        actor_id=principal.id,
        actor_name=principal.display_name,
        action=action,
        subject_type=subject_type,
        subject_id=subject_id,
        subject_name=subject_name,
        details=details or {},
    )
    session.add(event)
    return event


__all__ = ["record_audit"]
