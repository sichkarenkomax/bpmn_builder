"""Совместное редактирование диаграммы на CRDT (4.4).

Документ Yjs хранит BPMN XML деревом: корневой `bpmn:definitions` и все
вложенные узлы. Клиенты обмениваются обновлениями по протоколу Yjs через
WebSocket, поэтому правки, сделанные во время разрыва связи, сливаются после
переподключения без потери изменений.

Сервер держит комнату на диаграмму, чтобы новый участник получил состояние
сразу, и раз в `FLUSH_DELAY` секунд после последней правки:

* сохраняет двоичное состояние документа в `diagram_collab` — из него комната
  поднимается после перезапуска;
* материализует XML и создаёт новую версию диаграммы, если XML валиден.

Материализация не блокирует совместную работу: пока документ временно
невалиден, участники продолжают редактировать, а версия появится на следующем
удачном снимке.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import logging
import re
from typing import Any, cast

from pycrdt import Doc, TransactionEvent, XmlElement, XmlFragment, XmlText
from pycrdt.websocket import YRoom

from app.bpmn import BpmnError, parse_and_validate_bpmn
from app.core.db import get_session_factory
from app.core.events import DIAGRAM_SAVED
from app.core.events import publish as publish_event
from app.db.models import Diagram, DiagramCollab, DiagramVersion

logger = logging.getLogger(__name__)

_SAFE_ID = re.compile(r"[^0-9a-zA-Z_-]")


def safe_log_id(value: str) -> str:
    """id диаграммы для лога без управляющих символов (CodeQL log injection)."""
    return _SAFE_ID.sub("", value)[:36]


#: Имя корневого общего типа в документе. Менять нельзя: у открытых вкладок
#: документ уже создан с этим именем.
FRAGMENT_NAME = "bpmn"

#: Пауза после последней правки перед сохранением состояния и версии.
FLUSH_DELAY = 0.8

#: Сообщение версии, созданной совместным редактированием.
COLLAB_VERSION_MESSAGE = "Совместное редактирование"

_XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n'


def _etag(xml: str) -> str:
    return hashlib.sha256(xml.encode("utf-8")).hexdigest()[:32]


def _escape_text(value: str) -> str:
    return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _escape_attribute(value: str) -> str:
    return (
        value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    )


def _attributes(node: XmlElement) -> list[tuple[str, str]]:
    """Атрибуты `XmlElement`: pycrdt отдаёт пары при итерации, но не `.items()`."""
    return [(str(name), str(value)) for name, value in cast(Any, node.attributes)]


def _render(node: XmlElement | XmlText | XmlFragment) -> str:
    if isinstance(node, XmlFragment):
        return "".join(_render(child) for child in node.children)
    if isinstance(node, XmlText):
        return _escape_text(str(node))
    tag = node.tag
    if not tag:
        return ""
    attrs = "".join(f' {name}="{_escape_attribute(value)}"' for name, value in _attributes(node))
    if len(node.children) == 0:
        return f"<{tag}{attrs}/>"
    inner = "".join(_render(child) for child in node.children)
    return f"<{tag}{attrs}>{inner}</{tag}>"


def fragment_to_xml(fragment: XmlFragment) -> str | None:
    """Сериализует общий документ в BPMN XML; пустой документ — `None`.

    Порядок узлов и атрибутов повторяет тот, что записал клиент, поэтому
    нетронутая диаграмма даёт тот же ETag и лишняя версия не создаётся.
    """
    if len(fragment.children) == 0:
        return None
    return _XML_DECLARATION + "".join(_render(child) for child in fragment.children)


async def _load_state(diagram_id: str) -> bytes | None:
    factory = get_session_factory()
    async with factory() as session:
        row = await session.get(DiagramCollab, diagram_id)
        return bytes(row.state) if row is not None else None


async def _store_state(diagram_id: str, state: bytes) -> None:
    factory = get_session_factory()
    async with factory() as session:
        row = await session.get(DiagramCollab, diagram_id)
        if row is None:
            session.add(DiagramCollab(diagram_id=diagram_id, state=state))
        else:
            row.state = state
        await session.commit()


async def _store_version(diagram_id: str, xml: str) -> bool:
    """Сохраняет материализованный XML новой версией диаграммы.

    Возвращает `True`, если документ разобран и версия создана или уже
    совпадала с текущей. Невалидный промежуточный XML не сохраняется.
    """
    factory = get_session_factory()
    async with factory() as session:
        diagram = await session.get(Diagram, diagram_id)
        if diagram is None:
            return True
        etag = _etag(xml)
        if diagram.etag == etag:
            return True
        try:
            document, _ = parse_and_validate_bpmn(xml)
        except BpmnError as exc:
            logger.debug("collab: промежуточный XML не сохранён (%s)", exc.message)
            return False

        version = DiagramVersion(
            diagram_id=diagram.id,
            xml=xml,
            message=COLLAB_VERSION_MESSAGE,
        )
        session.add(version)
        await session.flush()
        diagram.current_version_id = version.id
        diagram.etag = etag
        diagram.diagram_type = "choreography" if document.choreographies else "process"
        await session.commit()
        await publish_event(
            DIAGRAM_SAVED,
            {"diagram_id": diagram.id, "version_id": version.id, "etag": etag},
        )
        return True


class CollabRoom:
    """Комната одной диаграммы: Yjs-документ, клиенты и отложенное сохранение."""

    def __init__(self, diagram_id: str, state: bytes | None) -> None:
        self.diagram_id = diagram_id
        self.room = YRoom()
        if state:
            self.room.ydoc.apply_update(state)
        self.ydoc: Doc[Any] = self.room.ydoc
        self.fragment: XmlFragment = self.ydoc.get(FRAGMENT_NAME, type=XmlFragment)
        self.clients = 0
        self._wake = asyncio.Event()
        self._flush_task: asyncio.Task[None] | None = None
        self._room_task: asyncio.Task[None] | None = None
        self._last_xml: str | None = fragment_to_xml(self.fragment)
        self.ydoc.observe(self._on_update)

    def _on_update(self, event: TransactionEvent) -> None:
        # Внутри callback нельзя читать документ: транзакция ещё открыта.
        if event.update:
            self._wake.set()

    async def start(self) -> None:
        self._room_task = asyncio.create_task(self.room.start())
        await self.room.started.wait()
        self._flush_task = asyncio.create_task(self._flush_loop())

    async def stop(self) -> None:
        if self._flush_task is not None:
            self._flush_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._flush_task
            self._flush_task = None
        await self.flush()
        if self._room_task is not None:
            with contextlib.suppress(RuntimeError):  # комната уже остановлена
                await self.room.stop()
            if not self._room_task.done():
                self._room_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._room_task
            self._room_task = None

    async def flush(self) -> None:
        """Сохраняет состояние документа и — если XML изменился — версию."""
        xml = fragment_to_xml(self.fragment)
        if xml is None:
            return
        try:
            await _store_state(self.diagram_id, self.ydoc.get_update())
        except Exception:  # noqa: BLE001 - сбой БД не должен ронять комнату
            logger.exception(
                "collab: не удалось сохранить состояние %s", safe_log_id(self.diagram_id)
            )
        if xml == self._last_xml:
            return
        try:
            saved = await _store_version(self.diagram_id, xml)
        except Exception:  # noqa: BLE001 - сбой БД не должен ронять комнату
            logger.exception("collab: версия не сохранена %s", safe_log_id(self.diagram_id))
            return
        if saved:
            self._last_xml = xml

    async def _flush_loop(self) -> None:
        while True:
            await self._wake.wait()
            self._wake.clear()
            await asyncio.sleep(FLUSH_DELAY)
            if self._wake.is_set():
                # Пока ждали, пришла ещё одна правка: продлеваем паузу.
                continue
            await self.flush()


class CollabHub:
    """Реестр комнат: одна комната на диаграмму, живёт до остановки приложения."""

    def __init__(self) -> None:
        self._rooms: dict[str, CollabRoom] = {}
        self._lock = asyncio.Lock()

    async def open(self, diagram_id: str) -> CollabRoom:
        async with self._lock:
            room = self._rooms.get(diagram_id)
            if room is None:
                room = CollabRoom(diagram_id, await _load_state(diagram_id))
                await room.start()
                self._rooms[diagram_id] = room
            room.clients += 1
            return room

    def leave(self, room: CollabRoom) -> None:
        room.clients = max(0, room.clients - 1)

    async def close(self) -> None:
        rooms = list(self._rooms.values())
        self._rooms.clear()
        for room in rooms:
            await room.stop()


collab_hub = CollabHub()
