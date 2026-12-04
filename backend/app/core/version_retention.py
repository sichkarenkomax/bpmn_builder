"""Retention-политика истории версий (4.7.2).

Политика по умолчанию:

* все версии за последние сутки;
* по одной версии в час до недели;
* по одной версии в день до 90 дней;
* не больше 500 версий на схему.

Срок и максимум можно переопределить для конкретной схемы. Закреплённые и
текущая версии, а также версии из прогонов и тест-кейсов не удаляются.

Чистка запускается фоновым процессом дважды в сутки, а не на каждое сохранение.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.db import get_session_factory
from app.db.models import Diagram, DiagramVersion, SimulationRun, TestCase

logger = logging.getLogger(__name__)


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def prune_versions(
    session: AsyncSession,
    diagram_id: str,
    current_version_id: str | None,
    *,
    retention_days: int | None = None,
    max_count: int | None = None,
    keep_all_hours: int | None = None,
    hourly_days: int | None = None,
) -> int:
    """Удаляет устаревшие и лишние снимки; возвращает число удалённых версий."""
    settings = get_settings()
    retention_days = settings.version_retention_days if retention_days is None else retention_days
    max_count = settings.version_retention_max_count if max_count is None else max_count
    keep_all_hours = (
        settings.version_retention_keep_all_hours if keep_all_hours is None else keep_all_hours
    )
    hourly_days = settings.version_retention_hourly_days if hourly_days is None else hourly_days

    rows = (
        await session.execute(
            select(
                DiagramVersion.id,
                DiagramVersion.created_at,
                DiagramVersion.pinned,
            )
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
    protected.update(version_id for version_id, _, pinned in rows if pinned)

    now = datetime.now(UTC)
    keep_all = timedelta(hours=keep_all_hours)
    hourly = timedelta(days=hourly_days)
    retention = timedelta(days=retention_days)
    keep: set[str] = set()
    seen_hours: set[tuple[int, int, int, int]] = set()
    seen_days: set[tuple[int, int, int]] = set()

    for version_id, created_at, _ in rows:
        created = _utc(created_at)
        age = now - created
        if version_id in protected:
            keep.add(version_id)
            continue
        if age <= keep_all:
            keep.add(version_id)
            continue
        if age <= hourly:
            hour_bucket = (created.year, created.month, created.day, created.hour)
            if hour_bucket not in seen_hours:
                seen_hours.add(hour_bucket)
                keep.add(version_id)
            continue
        if age <= retention:
            day_bucket = (created.year, created.month, created.day)
            if day_bucket not in seen_days:
                seen_days.add(day_bucket)
                keep.add(version_id)

    # Ограничение по количеству сильнее возрастной политики, но не трогает
    # текущую, закреплённые и привязанные версии.
    if max_count > 0:
        protected_count = sum(1 for version_id, _, _ in rows if version_id in protected)
        allowed = max(0, max_count - protected_count)
        limited: set[str] = set()
        for version_id, _, _ in rows:
            if version_id in protected:
                continue
            if version_id in keep and len(limited) < allowed:
                limited.add(version_id)
        keep = (keep & protected) | limited

    stale = [
        version_id
        for version_id, _, _ in rows
        if version_id not in keep and version_id not in protected
    ]
    if stale:
        await session.execute(delete(DiagramVersion).where(DiagramVersion.id.in_(stale)))
    return len(stale)


async def run_retention() -> int:
    """Одна волна чистки по всем схемам; ошибка одной схемы не блокирует другие."""
    factory = get_session_factory()
    total = 0
    async with factory() as session:
        diagrams = (
            await session.execute(
                select(
                    Diagram.id,
                    Diagram.current_version_id,
                    Diagram.version_retention_days,
                    Diagram.version_limit,
                )
            )
        ).all()
        for (
            diagram_id,
            current_version_id,
            retention_days,
            max_count,
        ) in diagrams:
            try:
                total += await prune_versions(
                    session,
                    diagram_id,
                    current_version_id,
                    retention_days=retention_days,
                    max_count=max_count,
                )
            except Exception:  # noqa: BLE001 - одна схема не должна ломать волну
                logger.exception("retention: не удалось почистить схему %s", diagram_id)
        await session.commit()
    return total


async def retention_loop() -> None:
    """Фоновая чистка: первый запуск после короткой задержки, затем раз в 12 часов."""
    settings: Settings = get_settings()
    await asyncio.sleep(settings.version_cleanup_startup_delay_seconds)
    while True:
        try:
            removed = await run_retention()
            if removed:
                logger.info("retention: удалено версий — %d", removed)
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - фоновая задача не должна умирать
            logger.exception("retention: волна чистки не выполнена")
        await asyncio.sleep(settings.version_cleanup_interval_hours * 3600)


__all__ = ["prune_versions", "retention_loop", "run_retention"]
