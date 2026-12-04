"""4.7: diff версий, retention и живые события комментариев."""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from app.core.collab import CollabHub, fragment_to_xml, seed_fragment_from_xml
from app.core.live import LiveHub
from app.core.version_diff import diff_versions
from app.core.version_retention import prune_versions
from app.db.base import Base
from app.db.models import Diagram, DiagramVersion, SimulationRun
from pycrdt import Doc, XmlFragment
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

XML = """<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D">
  <bpmn:process id="Process_1" name="Процесс">
    <bpmn:startEvent id="Start_1" name="Старт"/>
    <bpmn:userTask id="Task_1" name="Работа"/>
    <bpmn:endEvent id="End_1" name="Конец"/>
  </bpmn:process>
</bpmn:definitions>"""

CHANGED = XML.replace('name="Работа"', 'name="Работа срочно"').replace(
    '<bpmn:endEvent id="End_1"',
    '<bpmn:task id="Task_2" name="Новая"/>\n    <bpmn:endEvent id="End_1"',
)


@pytest.fixture
def engine(tmp_path: Any) -> Iterator[Any]:
    yield create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'versions.db'}")


def test_diff_reports_added_removed_and_changed_fields() -> None:
    diff = diff_versions(XML, CHANGED, base_id="old", target_id="new")

    assert [item.id for item in diff.added] == ["Task_2"]
    assert diff.removed == []
    changed = {item.id: item for item in diff.changed}
    assert "Task_1" in changed
    name = next(field for field in changed["Task_1"].fields if field.field == "@name")
    assert (name.before, name.after) == ("Работа", "Работа срочно")


@pytest.mark.asyncio
async def test_retention_keeps_current_recent_and_referenced_versions(engine: Any) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    now = datetime.now(UTC)
    async with factory() as session:
        session.add(Diagram(id="d1", title="История", etag="x", current_version_id="current"))
        versions = [
            ("current", now),
            ("recent", now - timedelta(hours=2)),
            ("week", now - timedelta(days=3)),
            ("old", now - timedelta(days=100)),
            ("referenced", now - timedelta(days=100)),
        ]
        for version_id, created_at in versions:
            session.add(
                DiagramVersion(
                    id=version_id,
                    diagram_id="d1",
                    xml=XML,
                    message=version_id,
                    created_at=created_at,
                )
            )
        session.add(
            SimulationRun(
                id="run",
                diagram_id="d1",
                version_id="referenced",
                report={"ok": True},
            )
        )
        await session.commit()

        removed = await prune_versions(session, "d1", "current")
        await session.commit()

        left = set(await session.scalars(select(DiagramVersion.id)))

    assert removed == 1
    assert left == {"current", "recent", "week", "referenced"}
    await engine.dispose()


@pytest.mark.asyncio
async def test_collab_room_is_seeded_by_server_and_closes_when_idle(
    engine: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with factory() as session:
        session.add(
            Diagram(
                id="d2",
                title="Комната",
                etag="x",
                current_version_id="v1",
            )
        )
        session.add(DiagramVersion(id="v1", diagram_id="d2", xml=XML, message="Создание"))
        await session.commit()

    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)
    monkeypatch.setattr("app.core.collab.ROOM_IDLE_TIMEOUT", 0.01)
    hub = CollabHub()
    room = await hub.open("d2")
    xml = fragment_to_xml(room.fragment)
    assert xml is not None and "Task_1" in xml
    assert hub.is_open("d2")

    await hub.leave(room)
    await asyncio.sleep(0.08)
    assert not hub.is_open("d2")
    await hub.close()
    await engine.dispose()


def test_seed_does_not_duplicate_root() -> None:
    doc: Doc[Any] = Doc()
    fragment = doc.get("bpmn", type=XmlFragment)
    assert seed_fragment_from_xml(fragment, XML)
    assert not seed_fragment_from_xml(fragment, XML)
    assert len(fragment.children) == 1


@pytest.mark.asyncio
async def test_live_hub_separates_diagrams_and_users() -> None:
    hub = LiveHub()
    diagram_queue = hub.subscribe_diagram("d1")
    user_queue = hub.subscribe_user("u1")

    hub.publish_diagram("d1", {"type": "comment"})
    hub.publish_user("u1", {"type": "notification"})
    hub.publish_diagram("d2", {"type": "comment"})

    assert await diagram_queue.get() == {"type": "comment"}
    assert await user_queue.get() == {"type": "notification"}
    assert diagram_queue.empty()
    assert user_queue.empty()

    hub.unsubscribe_diagram("d1", diagram_queue)
    hub.unsubscribe_user("u1", user_queue)
    assert hub._diagrams == {}
    assert hub._users == {}
