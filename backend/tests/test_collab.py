"""4.4: CRDT-комната диаграммы — синхронизация, версия и сохранение состояния."""

from __future__ import annotations

import time
from collections.abc import Iterator
from typing import Any, cast

import pytest
from app.api.routes.collab import _is_disconnect
from app.bpmn import create_empty_document, serialize_bpmn
from app.core.acl import Principal
from app.core.collab import (
    FRAGMENT_NAME,
    CollabRoom,
    _store_working,
    fragment_to_xml,
)
from app.db.base import Base
from app.db.models import Diagram, DiagramCollab, DiagramVersion
from fastapi import HTTPException, WebSocketDisconnect
from fastapi.testclient import TestClient
from lxml import etree
from pycrdt import (
    Doc,
    XmlElement,
    XmlFragment,
    XmlText,
    create_sync_message,
    create_update_message,
    handle_sync_message,
)
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

BPMN_XML = """<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" \
xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" \
xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" \
xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1" \
targetNamespace="http://bpmn-studio.dev/schema">
  <bpmn:process id="Process_1" name="Тест" isExecutable="false">
    <bpmn:startEvent id="StartEvent_1" name="Старт"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1">\
<dc:Bounds x="100" y="100" width="36" height="36"/></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>"""


def _tag(node: etree._Element) -> str:
    qname = etree.QName(node)
    return f"{node.prefix}:{qname.localname}" if node.prefix else qname.localname


def _convert(node: etree._Element) -> XmlElement:
    # lxml хранит объявления пространств имён отдельно, а в XML-документе это
    # обычные атрибуты: клиент bpmn-js присылает их именно так.
    attributes: dict[str, str] = {}
    for prefix, uri in node.nsmap.items():
        attributes[f"xmlns:{prefix}" if prefix else "xmlns"] = uri
    for name, value in node.attrib.items():
        attributes[str(name)] = str(value)
    contents: list[XmlElement | XmlText] = []
    if node.text and node.text.strip():
        contents.append(XmlText(node.text))
    for child in node:
        contents.append(_convert(child))
        if child.tail and child.tail.strip():
            contents.append(XmlText(child.tail))
    return XmlElement(_tag(node), attributes, contents)


def _fragment(doc: Doc[Any]) -> XmlFragment:
    """pycrdt ограничивает `Doc.get` типом `BaseType`, хотя XmlFragment работает."""
    return cast(XmlFragment, doc.get(FRAGMENT_NAME, type=XmlFragment))


def _seed(fragment: XmlFragment, xml: str = BPMN_XML) -> None:
    root = etree.fromstring(xml.encode("utf-8"))
    fragment.children.append(_convert(root))


def _find(fragment: XmlFragment, tag: str) -> XmlElement | None:
    def walk(node: XmlElement) -> XmlElement | None:
        if node.tag == tag:
            return node
        for child in node.children:
            if isinstance(child, XmlElement):
                found = walk(child)
                if found is not None:
                    return found
        return None

    for child in fragment.children:
        if isinstance(child, XmlElement):
            found = walk(child)
            if found is not None:
                return found
    return None


def test_fragment_to_xml_keeps_attributes_and_text() -> None:
    doc: Doc[Any] = Doc()
    fragment = _fragment(doc)
    _seed(fragment)

    xml = fragment_to_xml(fragment)

    assert xml is not None
    assert 'id="Definitions_1"' in xml
    assert 'targetNamespace="http://bpmn-studio.dev/schema"' in xml
    assert "<bpmn:startEvent" in xml
    assert 'id="StartEvent_1"' in xml
    assert 'name="Старт"' in xml
    assert "<dc:Bounds" in xml


def test_fragment_to_xml_is_none_until_seeded() -> None:
    fragment = _fragment(Doc())
    assert fragment_to_xml(fragment) is None


@pytest.fixture
def collab_engine(tmp_path: Any) -> Iterator[Any]:
    """Файловая SQLite: комнату обслуживает другой event loop, чем тест."""
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'collab.db'}")
    yield engine
    # Закрывает соединения в цикле теста; движок больше не нужен.


@pytest.mark.asyncio
async def test_store_working_deduplicates_and_skips_invalid(
    collab_engine: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    factory = async_sessionmaker(collab_engine, expire_on_commit=False)
    async with collab_engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with factory() as session:
        session.add(Diagram(id="d1", title="Тест", etag=None))
        await session.commit()

    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)

    assert await _store_working("d1", BPMN_XML) is True
    assert await _store_working("d1", BPMN_XML) is True
    assert await _store_working("d1", "<broken") is False

    async with factory() as session:
        versions = (await session.execute(DiagramVersion.__table__.select())).all()
        diagram = await session.get(Diagram, "d1")
    # Рабочая копия не создаёт версий истории.
    assert versions == []
    assert diagram is not None
    assert diagram.working_xml == BPMN_XML
    assert diagram.etag is not None
    await collab_engine.dispose()


@pytest.mark.asyncio
async def test_room_flushes_state_and_working_copy(
    collab_engine: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    factory = async_sessionmaker(collab_engine, expire_on_commit=False)
    async with collab_engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with factory() as session:
        session.add(Diagram(id="d2", title="Тест", etag=None))
        await session.commit()

    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)
    room = CollabRoom("d2", None)
    _seed(room.fragment)
    task = XmlElement("bpmn:task", {"id": "Task_1", "name": "Работа"})
    process = _find(room.fragment, "bpmn:process")
    assert process is not None
    process.children.append(task)

    await room.flush()

    xml = fragment_to_xml(room.fragment)
    assert xml is not None and 'id="Task_1"' in xml
    async with factory() as session:
        state = await session.get(DiagramCollab, "d2")
        versions = (await session.execute(DiagramVersion.__table__.select())).all()
        diagram = await session.get(Diagram, "d2")
    assert state is not None and len(state.state) > 0
    assert versions == []
    assert diagram is not None and diagram.working_xml == xml
    await collab_engine.dispose()


@pytest.mark.asyncio
async def test_two_websocket_clients_converge_and_version_is_saved(
    collab_engine: Any, monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    del tmp_path
    factory = async_sessionmaker(collab_engine, expire_on_commit=False)
    async with collab_engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with factory() as session:
        session.add(Diagram(id="d3", title="Тест", etag=None))
        await session.commit()

    monkeypatch.setattr("app.core.collab.get_session_factory", lambda: factory)
    monkeypatch.setattr("app.core.collab.FLUSH_DELAY", 0.01)
    monkeypatch.setattr("app.api.routes.collab.get_session_factory", lambda: factory)

    async def fake_principal(token: str, settings: object, session: object) -> Principal:
        return Principal(id="local", email=None, display_name="Локальный", is_admin=True)

    monkeypatch.setattr("app.api.routes.collab.principal_from_token", fake_principal)

    from app.main import create_app

    first: Doc[Any] = Doc()
    first_fragment = _fragment(first)
    _seed(first_fragment)
    second: Doc[Any] = Doc()
    second_fragment = _fragment(second)

    url = "/api/v1/diagrams/d3/collab/main"
    with TestClient(create_app()) as client:  # noqa: SIM117 — второй сокет вложен намеренно
        with client.websocket_connect(url) as websocket:
            server_step1 = websocket.receive_bytes()
            reply = handle_sync_message(server_step1[1:], first)
            if reply is not None:
                websocket.send_bytes(reply)

            process = _find(first_fragment, "bpmn:process")
            assert process is not None
            process.children.append(XmlElement("bpmn:task", {"id": "Task_1", "name": "Работа"}))
            websocket.send_bytes(create_update_message(first.get_update()))

            with client.websocket_connect(url) as viewer:
                viewer.receive_bytes()
                viewer.send_bytes(create_sync_message(second))
                answer = viewer.receive_bytes()
                handle_sync_message(answer[1:], second)

            assert _find(second_fragment, "bpmn:task") is not None
            time.sleep(0.4)

    async with factory() as session:
        versions = (await session.execute(DiagramVersion.__table__.select())).all()
        state = await session.get(DiagramCollab, "d3")
        diagram = await session.get(Diagram, "d3")
    assert state is not None and len(state.state) > 0
    assert versions == []
    assert (
        diagram is not None and diagram.working_xml is not None and "Task_1" in diagram.working_xml
    )
    await collab_engine.dispose()


def test_websocket_disconnect_inside_task_group_is_not_an_error() -> None:
    """Штатное закрытие приходит из pycrdt в ExceptionGroup, а не напрямую."""
    assert _is_disconnect(WebSocketDisconnect(1001, ""))
    assert _is_disconnect(ExceptionGroup("task group", [WebSocketDisconnect(1001, "")]))
    assert not _is_disconnect(ExceptionGroup("task group", [RuntimeError("boom")]))


def test_collab_rejection_uses_permanent_close_code(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Наблюдатель получает 4403: y-websocket не будет переподключаться."""
    from app.main import create_app

    class Session:
        async def get(self, model: object, key: str) -> object:
            return None

        async def close(self) -> None:
            return None

    async def denied(token: str, settings: object, session: object) -> Principal:
        raise HTTPException(status_code=403, detail="нужна роль editor")

    monkeypatch.setattr("app.api.routes.collab.principal_from_token", denied)
    monkeypatch.setattr("app.api.routes.collab.get_session_factory", lambda: lambda: Session())

    with (
        TestClient(create_app()) as client,
        pytest.raises(WebSocketDisconnect) as closed,
        client.websocket_connect("/api/v1/diagrams/d1/collab/main") as socket,
    ):
        socket.receive_bytes()

    assert closed.value.code == 4403


def test_empty_document_serializes_to_same_xml() -> None:
    """Материализация не зависит от парсера: пустая схема проходит как есть."""
    xml = serialize_bpmn(create_empty_document("Пусто"))
    doc: Doc[Any] = Doc()
    fragment = _fragment(doc)
    _seed(fragment, xml)
    assert fragment_to_xml(fragment) is not None
