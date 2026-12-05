"""4.7: diff версий, retention и живые события комментариев."""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from app.core.collab import CollabHub, fragment_to_xml, seed_fragment_from_xml
from app.core.config import Settings
from app.core.live import LiveHub
from app.core.version_diff import diff_versions
from app.core.version_retention import prune_versions, run_retention
from app.db.base import Base
from app.db.models import Diagram, DiagramVersion, SimulationRun
from pycrdt import Doc, XmlElement, XmlFragment
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

XML = """<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="http://example.com/bpmn">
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


def test_xml_comments_survive_crdt() -> None:
    xml = XML.replace(
        "  <bpmn:process",
        "  <!-- процесс продаж -->\n  <bpmn:process",
    ).replace(
        "  </bpmn:process>",
        "    <!-- конец процесса -->\n  </bpmn:process>",
    )
    doc: Doc[Any] = Doc()
    fragment = doc.get("bpmn", type=XmlFragment)

    assert seed_fragment_from_xml(fragment, xml)
    result = fragment_to_xml(fragment)

    assert result is not None
    assert "<!-- процесс продаж -->" in result
    assert "<!-- конец процесса -->" in result
    assert result.count("процесс продаж") == 1


@pytest.mark.asyncio
async def test_collab_rooms_sync_through_redis(monkeypatch: pytest.MonkeyPatch) -> None:
    import app.core.collab as collab
    from fakeredis import FakeServer
    from fakeredis.aioredis import FakeRedis

    server = FakeServer()
    redis = FakeRedis(server=server, decode_responses=True)
    monkeypatch.setattr(collab, "get_redis", lambda: redis)

    async def no_state(*args: Any, **kwargs: Any) -> None:
        return None

    async def no_working(*args: Any, **kwargs: Any) -> bool:
        return True

    monkeypatch.setattr(collab, "_store_state", no_state)
    monkeypatch.setattr(collab, "_store_working", no_working)

    doc: Doc[Any] = Doc()
    fragment = doc.get("bpmn", type=XmlFragment)
    assert seed_fragment_from_xml(fragment, XML)
    state = doc.get_update()

    first = collab.CollabRoom("shared", state)
    second = collab.CollabRoom("shared", state)
    first._origin = "instance-a"
    second._origin = "instance-b"
    await first.start()
    await second.start()
    try:
        await asyncio.sleep(0.5)
        definitions = first.fragment.children[0]
        assert isinstance(definitions, XmlElement)
        process = next(
            child
            for child in definitions.children
            if isinstance(child, XmlElement) and child.tag == "bpmn:process"
        )
        task = next(
            child
            for child in process.children
            if isinstance(child, XmlElement) and child.tag == "bpmn:userTask"
        )
        task.attributes["name"] = "Синхронно"

        deadline = asyncio.get_running_loop().time() + 3.0
        remote = fragment_to_xml(second.fragment) or ""
        while "Синхронно" not in remote and asyncio.get_running_loop().time() < deadline:
            await asyncio.sleep(0.05)
            remote = fragment_to_xml(second.fragment) or ""
        assert "Синхронно" in remote
    finally:
        await first.stop()
        await second.stop()
        await redis.aclose()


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
    room, connection_id = await hub.open("d2")
    xml = fragment_to_xml(room.fragment)
    assert xml is not None and "Task_1" in xml
    assert hub.is_open("d2")

    await hub.leave(room, connection_id)
    await asyncio.sleep(0.08)
    assert not hub.is_open("d2")
    await hub.close()
    await engine.dispose()


async def _checkpoint_diagram(factory: Any, diagram_id: str) -> None:
    async with factory() as session:
        session.add(
            Diagram(
                id=diagram_id,
                title="Выход",
                etag="x",
                working_xml=XML,
            )
        )
        await session.commit()


def _add_task(room: Any, name: str) -> None:
    root = room.fragment.children[0]
    process = next(child for child in root.children if child.tag == "bpmn:process")
    process.children.append(XmlElement("bpmn:task", {"id": f"Task_{name}", "name": name}))


async def _wait_checkpoint(room: Any, user_id: str) -> None:
    task = room._checkpoint_tasks.get(user_id)
    if task is not None:
        await task


async def _versions(factory: Any) -> list[DiagramVersion]:
    async with factory() as session:
        return list(
            await session.scalars(select(DiagramVersion).order_by(DiagramVersion.created_at))
        )


@pytest.mark.asyncio
async def test_retention_keeps_pinned_and_obeys_count(
    engine: Any,
) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    now = datetime.now(UTC)
    async with factory() as session:
        session.add(Diagram(id="limit", title="Лимит", etag="x", current_version_id="current"))
        for version_id, created_at, pinned in [
            ("current", now, False),
            ("new", now - timedelta(hours=1), False),
            ("pinned", now - timedelta(days=40), True),
            ("old", now - timedelta(days=40), False),
        ]:
            session.add(
                DiagramVersion(
                    id=version_id,
                    diagram_id="limit",
                    xml=XML,
                    message=version_id,
                    created_at=created_at,
                    pinned=pinned,
                )
            )
        await session.commit()

        removed = await prune_versions(
            session,
            "limit",
            "current",
            max_count=2,
            retention_days=30,
            keep_all_hours=0,
        )
        await session.commit()
        left = set(await session.scalars(select(DiagramVersion.id)))

    assert left == {"current", "pinned"}
    assert removed == 2
    await engine.dispose()


async def test_run_retention_uses_diagram_override(engine: Any) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    now = datetime.now(UTC)
    async with factory() as session:
        session.add(
            Diagram(
                id="short",
                title="Короткий срок",
                etag="x",
                current_version_id="short-new",
                version_retention_days=1,
            )
        )
        session.add(DiagramVersion(id="short-new", diagram_id="short", xml=XML, created_at=now))
        session.add(
            DiagramVersion(
                id="short-old",
                diagram_id="short",
                xml=XML,
                created_at=now - timedelta(days=10),
            )
        )
        await session.commit()

    monkeypatch = pytest.MonkeyPatch()
    monkeypatch.setattr("app.core.version_retention.get_session_factory", lambda: factory)
    try:
        removed = await run_retention()
    finally:
        monkeypatch.undo()
    assert removed == 1
    async with factory() as session:
        left = set(await session.scalars(select(DiagramVersion.id)))
    assert left == {"short-new"}
    await engine.dispose()


async def test_leave_creates_checkpoint_with_author(
    engine: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await _checkpoint_diagram(factory, "leave-1")
    settings = Settings(
        collab_checkpoint_delay_seconds=0.01,
        collab_checkpoint_min_interval_seconds=0,
        collab_checkpoint_max_participants=0,
    )
    monkeypatch.setattr("app.core.collab.get_settings", lambda: settings)
    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)
    hub = CollabHub()
    room, connection_id = await hub.open("leave-1", "u1", "Алиса")
    _add_task(room, "AfterLeave")
    await hub.leave(room, connection_id)
    await _wait_checkpoint(room, "u1")

    versions = await _versions(factory)
    assert len(versions) == 1
    assert versions[0].author_id == "u1"
    assert versions[0].message == "Выход участника: Алиса"
    await hub.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_leave_skips_unchanged_and_recent_versions(
    engine: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await _checkpoint_diagram(factory, "leave-2")
    async with factory() as session:
        session.add(
            DiagramVersion(
                id="recent",
                diagram_id="leave-2",
                xml=XML,
                message="Создание",
                created_at=datetime.now(UTC),
            )
        )
        await session.commit()
    settings = Settings(
        collab_checkpoint_delay_seconds=0.01,
        collab_checkpoint_min_interval_seconds=180,
        collab_checkpoint_max_participants=0,
    )
    monkeypatch.setattr("app.core.collab.get_settings", lambda: settings)
    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)
    hub = CollabHub()

    # XML не менялся — версия не нужна.
    room, connection_id = await hub.open("leave-2", "u1", "Алиса")
    await hub.leave(room, connection_id)
    await _wait_checkpoint(room, "u1")
    assert len(await _versions(factory)) == 1

    # XML изменился, но последняя версия моложе порога.
    room, connection_id = await hub.open("leave-2", "u1", "Алиса")
    _add_task(room, "Recent")
    assert "Task_Recent" in (fragment_to_xml(room.fragment) or "")
    await hub.leave(room, connection_id)
    await _wait_checkpoint(room, "u1")
    assert len(await _versions(factory)) == 1
    async with factory() as session:
        current = await session.get(Diagram, "leave-2")
        assert current is not None and "Task_Recent" in (current.working_xml or "")

    # После истечения интервала тот же выход уже создаёт снимок.
    async with factory() as session:
        version = await session.get(DiagramVersion, "recent")
        assert version is not None
        version.created_at = datetime.now(UTC) - timedelta(minutes=10)
        await session.commit()
    room, connection_id = await hub.open("leave-2", "u1", "Алиса")
    await hub.leave(room, connection_id)
    await _wait_checkpoint(room, "u1")
    assert len(await _versions(factory)) == 2
    await hub.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_one_tab_close_is_not_a_leave(engine: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await _checkpoint_diagram(factory, "leave-3")
    settings = Settings(
        collab_checkpoint_delay_seconds=0.01,
        collab_checkpoint_min_interval_seconds=0,
        collab_checkpoint_max_participants=0,
    )
    monkeypatch.setattr("app.core.collab.get_settings", lambda: settings)
    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)
    hub = CollabHub()
    room, first = await hub.open("leave-3", "u1", "Алиса")
    _, second = await hub.open("leave-3", "u1", "Алиса")
    _add_task(room, "TwoTabs")

    await hub.leave(room, first)
    await asyncio.sleep(0.02)
    assert await _versions(factory) == []

    await hub.leave(room, second)
    await _wait_checkpoint(room, "u1")
    versions = await _versions(factory)
    assert len(versions) == 1
    assert versions[0].message == "Выход участника: Алиса"
    await hub.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_reconnect_cancels_pending_checkpoint(
    engine: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await _checkpoint_diagram(factory, "leave-4")
    settings = Settings(
        collab_checkpoint_delay_seconds=0.05,
        collab_checkpoint_min_interval_seconds=0,
        collab_checkpoint_max_participants=0,
    )
    monkeypatch.setattr("app.core.collab.get_settings", lambda: settings)
    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)
    hub = CollabHub()
    room, connection_id = await hub.open("leave-4", "u1", "Алиса")
    _add_task(room, "Reconnect")
    await hub.leave(room, connection_id)
    await hub.open("leave-4", "u1", "Алиса")
    await asyncio.sleep(0.1)
    assert await _versions(factory) == []
    await hub.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_crowded_room_skips_auto_checkpoint(
    engine: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await _checkpoint_diagram(factory, "leave-5")
    settings = Settings(
        collab_checkpoint_delay_seconds=0.01,
        collab_checkpoint_min_interval_seconds=0,
        collab_checkpoint_max_participants=2,
    )
    monkeypatch.setattr("app.core.collab.get_settings", lambda: settings)
    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)
    hub = CollabHub()
    rooms = [await hub.open("leave-5", f"u{index}", f"User {index}") for index in range(4)]
    room = rooms[0][0]
    _add_task(room, "Crowded")

    await hub.leave(room, rooms[0][1])
    await _wait_checkpoint(room, "u0")
    assert await _versions(factory) == []

    await hub.leave(room, rooms[1][1])
    await _wait_checkpoint(room, "u1")
    assert len(await _versions(factory)) == 1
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
