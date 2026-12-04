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
from typing import Any, cast

from lxml import etree
from pycrdt import Doc, TransactionEvent, XmlElement, XmlFragment, XmlText
from pycrdt.websocket import YRoom

from app.bpmn import BpmnError, parse_and_validate_bpmn
from app.core.db import get_session_factory
from app.core.events import DIAGRAM_SAVED
from app.core.events import publish as publish_event
from app.core.version_retention import prune_versions
from app.db.models import Diagram, DiagramCollab, DiagramVersion

logger = logging.getLogger(__name__)

#: Имя корневого общего типа в документе. Менять нельзя: у открытых вкладок
#: документ уже создан с этим именем.
FRAGMENT_NAME = "bpmn"

#: Пауза после последней правки перед сохранением состояния и версии.
FLUSH_DELAY = 0.8

#: Сообщение версии, созданной совместным редактированием.
COLLAB_VERSION_MESSAGE = "Совместное редактирование"

#: Сколько секунд пустая комната ждёт возвращения участника. Переподключение
#: после обрыва сети не должно создавать новый документ и терять состояние.
ROOM_IDLE_TIMEOUT = 30.0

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


def _tag(node: etree._Element) -> str:
    qname = etree.QName(node)
    return f"{node.prefix}:{qname.localname}" if node.prefix else qname.localname


def _attribute_name(node: etree._Element, name: str) -> str:
    """Превращает Clark-имя `{uri}local` в префиксное, как в исходном XML."""
    if not name.startswith("{"):
        return name
    uri, _, local = name[1:].partition("}")
    prefix = next((item for item, value in node.nsmap.items() if value == uri), None)
    return f"{prefix}:{local}" if prefix else local


def _convert(node: etree._Element, *, root: bool = False) -> XmlElement:
    """Строит Yjs-дерево из XML так же, как это делает клиент."""
    attributes: dict[str, str] = {}
    if root:
        for prefix, uri in node.nsmap.items():
            attributes[f"xmlns:{prefix}" if prefix else "xmlns"] = uri
    for name, value in node.attrib.items():
        attributes[_attribute_name(node, str(name))] = str(value)
    contents: list[XmlElement | XmlText] = []
    if node.text and node.text.strip():
        contents.append(XmlText(node.text))
    for child in node:
        if isinstance(child.tag, str):
            contents.append(_convert(child))
        if child.tail and child.tail.strip():
            contents.append(XmlText(child.tail))
    return XmlElement(_tag(node), attributes, contents)


def seed_fragment_from_xml(fragment: XmlFragment, xml: str) -> bool:
    """Заполняет пустую комнату текущей версией диаграммы.

    Делать это на сервере, а не в первом клиенте, важно: два редактора,
    вошедшие одновременно, иначе вставили бы два корневых `definitions`.
    """
    if len(fragment.children) > 0:
        return False
    try:
        root = etree.fromstring(xml.encode("utf-8"))
    except etree.XMLSyntaxError:
        return False
    fragment.children.append(_convert(root, root=True))
    return True


async def _load_state(diagram_id: str) -> bytes | None:
    factory = get_session_factory()
    async with factory() as session:
        row = await session.get(DiagramCollab, diagram_id)
        return bytes(row.state) if row is not None else None


async def _load_current_xml(diagram_id: str) -> str | None:
    """Текущий XML для первого заполнения комнаты, если состояния ещё нет."""
    factory = get_session_factory()
    async with factory() as session:
        diagram = await session.get(Diagram, diagram_id)
        if diagram is None or diagram.current_version_id is None:
            return None
        version = await session.get(DiagramVersion, diagram.current_version_id)
        return version.xml if version is not None else None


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
        await prune_versions(session, diagram.id, version.id)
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
        self._close_task: asyncio.Task[None] | None = None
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
        close_task = self._close_task
        if close_task is not None and close_task is not asyncio.current_task():
            close_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await close_task
        self._close_task = None

    def replace_with_xml(self, xml: str) -> bool:
        """Заменяет документ снимком версии (откат 4.7).

        Клиенты получают обычное Yjs-обновление и перерисовывают холст, поэтому
        откат не требует закрывать вкладки и не оставляет комнату со старым
        состоянием. Версию создаёт HTTP-роут: так в аудите сохраняется автор и
        сообщение «Восстановлена версия».
        """
        try:
            root = etree.fromstring(xml.encode("utf-8"))
        except etree.XMLSyntaxError:
            return False
        for index in range(len(self.fragment.children) - 1, -1, -1):
            del self.fragment.children[index]
        self.fragment.children.append(_convert(root, root=True))
        self._last_xml = fragment_to_xml(self.fragment)
        return True

    async def flush(self) -> None:
        """Сохраняет состояние документа и — если XML изменился — версию."""
        xml = fragment_to_xml(self.fragment)
        if xml is None:
            return
        try:
            await _store_state(self.diagram_id, self.ydoc.get_update())
        except Exception:  # noqa: BLE001 - сбой БД не должен ронять комнату
            logger.exception("collab: не удалось сохранить состояние")
        if xml == self._last_xml:
            return
        try:
            saved = await _store_version(self.diagram_id, xml)
        except Exception:  # noqa: BLE001 - сбой БД не должен ронять комнату
            logger.exception("collab: версия не сохранена")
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
    """Реестр комнат: одна комната на диаграмму, пустая закрывается по таймауту."""

    def __init__(self) -> None:
        self._rooms: dict[str, CollabRoom] = {}
        self._lock = asyncio.Lock()

    def is_open(self, diagram_id: str) -> bool:
        """В комнате есть документ: HTTP-PUT может обогнать CRDT-снимок."""
        return diagram_id in self._rooms

    def get(self, diagram_id: str) -> CollabRoom | None:
        return self._rooms.get(diagram_id)

    async def open(self, diagram_id: str) -> CollabRoom:
        async with self._lock:
            room = self._rooms.get(diagram_id)
            if room is None:
                state = await _load_state(diagram_id)
                room = CollabRoom(diagram_id, state)
                if fragment_to_xml(room.fragment) is None:
                    xml = await _load_current_xml(diagram_id)
                    if xml is not None and seed_fragment_from_xml(room.fragment, xml):
                        room._last_xml = fragment_to_xml(room.fragment)
                await room.start()
                self._rooms[diagram_id] = room
            if room._close_task is not None:
                room._close_task.cancel()
                room._close_task = None
            room.clients += 1
            return room

    async def leave(self, room: CollabRoom) -> None:
        async with self._lock:
            room.clients = max(0, room.clients - 1)
            if room.clients > 0 or room._close_task is not None:
                return
            room._close_task = asyncio.create_task(self._close_when_idle(room))

    async def _close_when_idle(self, room: CollabRoom) -> None:
        try:
            await asyncio.sleep(ROOM_IDLE_TIMEOUT)
        except asyncio.CancelledError:
            raise
        async with self._lock:
            if room.clients > 0 or self._rooms.get(room.diagram_id) is not room:
                return
            self._rooms.pop(room.diagram_id, None)
            room._close_task = None
        await room.stop()

    async def close(self) -> None:
        rooms = list(self._rooms.values())
        self._rooms.clear()
        for room in rooms:
            await room.stop()


collab_hub = CollabHub()
