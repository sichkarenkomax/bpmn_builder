"""Retention-политика истории версий (4.7).

Каждая версия — полный XML, поэтому хранить их все бессрочно нельзя. Политика
сохраняет:

* все версии за последние сутки — чтобы можно было откатиться на любой шаг;
* по одной версии в час до недели;
* по одной версии в день до 90 дней;
* текущую версию и версии, на которые ссылаются прогоны и тест-кейсы.

Старое удаляется при создании новой версии. Это ограничивает историю примерно
250 снимками на активную схему и не ломает привязку симуляций.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import DiagramVersion, SimulationRun, TestCase

KEEP_ALL = timedelta(days=1)
KEEP_HOURLY = timedelta(days=7)
RETENTION = timedelta(days=90)
MAX_KEPT = 500


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def prune_versions(
    session: AsyncSession,
    diagram_id: str,
    current_version_id: str | None,
) -> int:
    """Удаляет устаревшие снимки; возвращает число удалённых версий."""
    rows = (
        await session.execute(
            select(DiagramVersion.id, DiagramVersion.created_at)
            .where(DiagramVersion.diagram_id == diagram_id)
            .order_by(DiagramVersion.created_at.desc(), DiagramVersion.id.desc())
        )
    ).all()
    if len(rows) <= 1:
        return 0

    protected = {
        value
        for value in await session.scalars(
            select(SimulationRun.version_id).where(
                SimulationRun.diagram_id == diagram_id,
                SimulationRun.version_id.is_not(None),
            )
        )
        if value
    }
    protected.update(
        value
        for value in await session.scalars(
            select(TestCase.version_id).where(
                TestCase.diagram_id == diagram_id,
                TestCase.version_id.is_not(None),
            )
        )
        if value
    )
    if current_version_id:
        protected.add(current_version_id)

    now = datetime.now(UTC)
    keep: set[str] = set()
    seen_hours: set[tuple[int, int, int, int]] = set()
    seen_days: set[tuple[int, int, int]] = set()

    for version_id, created_at in rows:
        created = _utc(created_at)
        age = now - created
        if version_id in keep:
            continue
        if version_id in protected:
            keep.add(version_id)
            continue
        if age <= KEEP_ALL:
            keep.add(version_id)
            continue
        if age <= KEEP_HOURLY:
            hour_bucket = (created.year, created.month, created.day, created.hour)
            if hour_bucket not in seen_hours:
                seen_hours.add(hour_bucket)
                keep.add(version_id)
            continue
        if age <= RETENTION:
            day_bucket = (created.year, created.month, created.day)
            if day_bucket not in seen_days:
                seen_days.add(day_bucket)
                keep.add(version_id)

    # Жёсткий предел: даже сутки интенсивной совместной работы не должны
    # раздувать историю безгранично. Самые новые снимки важнее.
    if len(keep) > MAX_KEPT:
        removable = [version_id for version_id, _ in rows if version_id in keep]
        keep = set(removable[:MAX_KEPT]) | protected

    stale = [
        version_id
        for version_id, _ in rows
        if version_id not in keep and version_id not in protected
    ]
    if stale:
        await session.execute(delete(DiagramVersion).where(DiagramVersion.id.in_(stale)))
    return len(stale)


__all__ = ["KEEP_ALL", "KEEP_HOURLY", "MAX_KEPT", "RETENTION", "prune_versions"]
