"""Совместное редактирование диаграммы на CRDT (4.4).

Документ Yjs хранит BPMN XML деревом: корневой `bpmn:definitions` и все
вложенные узлы. Клиенты обмениваются обновлениями по протоколу Yjs через
WebSocket, поэтому правки, сделанные во время разрыва связи, сливаются после
переподключения без потери изменений.

Сервер держит комнату на диаграмму, чтобы новый участник получил состояние
сразу, и раз в `FLUSH_DELAY` секунд после последней правки сохраняет двоичное
состояние в `diagram_collab` и материализует XML в рабочую копию.

Контрольная точка истории создаётся не на каждое изменение, а после выхода
участника: с задержкой на переподключение, только если XML отличается от
предыдущей версии и прошёл минимальный интервал между авто-снимками.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import hashlib
import json
import logging
import uuid
from datetime import UTC, datetime
from typing import Any, cast

from lxml import etree
from pycrdt import Doc, TransactionEvent, XmlElement, XmlFragment, XmlText
from pycrdt.websocket import YRoom
from redis.exceptions import RedisError
from sqlalchemy import select

from app.bpmn import BpmnError, parse_and_validate_bpmn
from app.core.config import get_settings
from app.core.db import get_redis, get_session_factory
from app.core.events import DIAGRAM_SAVED
from app.core.events import publish as publish_event
from app.core.presence import presence_hub
from app.db.models import Diagram, DiagramCollab, DiagramVersion

logger = logging.getLogger(__name__)

#: Имя корневого общего типа в документе. Менять нельзя: у открытых вкладок
#: документ уже создан с этим именем.
FRAGMENT_NAME = "bpmn"

#: XML-комментарии bpmn-js не держит в модели, поэтому в CRDT их хранит
#: узел-маркер с текстом во вложенном `XmlText` (см. `frontend/src/lib/collab.ts`).
COMMENT_TAG = "__bs_comment__"

#: Один канал на диаграмму: обновления Yjs расходятся между инстансами.
COLLAB_CHANNEL_PREFIX = "bpmn:studio:collab:"

#: Ключ короткой блокировки первого заполнения комнаты из XML.
_SEED_LOCK_PREFIX = "bpmn:studio:collab-seed:"

#: Уникальный id процесса: свои сообщения из Redis не применяем повторно.
_INSTANCE_ID = uuid.uuid4().hex

#: Пауза после последней правки перед сохранением состояния и версии.
FLUSH_DELAY = 0.8

#: Сколько секунд пустая комната ждёт возвращения участника. Переподключение
#: после обрыва сети не должно создавать новый документ и терять состояние.
ROOM_IDLE_TIMEOUT = 30.0

_XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n'


def _etag(xml: str) -> str:
    return hashlib.sha256(xml.encode("utf-8")).hexdigest()[:32]


def _b64(value: bytes) -> str:
    return base64.b64encode(value).decode("ascii")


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
    if tag == COMMENT_TAG:
        return f"<!--{''.join(str(child) for child in node.children)}-->"
    if not tag:
        return ""
    attrs = "".join(f' {name}="{_escape_attribute(value)}"' for name, value in _attributes(node))
    if len(node.children) == 0:
        return f"<{tag}{attrs}/>"
    inner = "".join(_render(child) for child in node.children)
    return f"<{tag}{attrs}>{inner}</{tag}>"


def _comment(text: str) -> XmlElement:
    return XmlElement(COMMENT_TAG, {}, [XmlText(text)])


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
        if isinstance(child, etree._Comment):
            contents.append(_comment(child.text or ""))
        elif isinstance(child.tag, str):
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
    """Рабочая копия для первого заполнения комнаты, если состояния ещё нет."""
    factory = get_session_factory()
    async with factory() as session:
        diagram = await session.get(Diagram, diagram_id)
        if diagram is None:
            return None
        if diagram.working_xml is not None:
            return diagram.working_xml
        if diagram.current_version_id is None:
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


async def _store_working(diagram_id: str, xml: str) -> bool:
    """Обновляет рабочую копию, не создавая версию истории (4.7.1).

    Возвращает `True`, если документ разобран и рабочая копия сохранена или
    уже совпадала с текущей. Невалидный промежуточный XML не сохраняется.
    """
    factory = get_session_factory()
    async with factory() as session:
        diagram = await session.get(Diagram, diagram_id)
        if diagram is None:
            return True
        etag = _etag(xml)
        if diagram.etag == etag and diagram.working_xml == xml:
            return True
        try:
            document, _ = parse_and_validate_bpmn(xml)
        except BpmnError as exc:
            logger.debug("collab: промежуточный XML не сохранён (%s)", exc.message)
            return False

        diagram.working_xml = xml
        diagram.etag = etag
        diagram.diagram_type = "choreography" if document.choreographies else "process"
        await session.commit()
        await publish_event(
            DIAGRAM_SAVED,
            {"diagram_id": diagram.id, "version_id": diagram.current_version_id, "etag": etag},
        )
        return True


async def _create_checkpoint(diagram_id: str, author_id: str, message: str) -> str | None:
    """Создаёт контрольную точку, если рабочая копия отличается от последней.

    Проверка и вставка идут под блокировкой комнаты, поэтому одновременный
    выход нескольких участников не создаёт дубликаты.
    """
    settings = get_settings()
    factory = get_session_factory()
    async with factory() as session:
        diagram = await session.get(Diagram, diagram_id)
        if diagram is None or diagram.working_xml is None:
            return None
        latest = await session.scalar(
            select(DiagramVersion)
            .where(DiagramVersion.diagram_id == diagram_id)
            .order_by(DiagramVersion.created_at.desc(), DiagramVersion.id.desc())
            .limit(1)
        )
        if latest is not None:
            if latest.xml == diagram.working_xml:
                return None
            created = latest.created_at
            if created.tzinfo is None:
                created = created.replace(tzinfo=UTC)
            if (datetime.now(UTC) - created).total_seconds() < (
                settings.collab_checkpoint_min_interval_seconds
            ):
                return None

        version = DiagramVersion(
            diagram_id=diagram_id,
            xml=diagram.working_xml,
            message=message[:255],
            reason="participant_left",
            author_id=author_id,
        )
        session.add(version)
        await session.flush()
        diagram.current_version_id = version.id
        await session.commit()
        await publish_event(
            DIAGRAM_SAVED,
            {"diagram_id": diagram_id, "version_id": version.id, "etag": diagram.etag},
        )
        return version.id


class CollabRoom:
    """Комната одной диаграммы: Yjs-документ, клиенты и отложенное сохранение."""

    def __init__(self, diagram_id: str, state: bytes | None) -> None:
        self.diagram_id = diagram_id
        self.room = YRoom()
        if state:
            self.room.ydoc.apply_update(state)
        self.ydoc: Doc[Any] = self.room.ydoc
        self.fragment: XmlFragment = self.ydoc.get(FRAGMENT_NAME, type=XmlFragment)
        #: connection_id → user_id: одна вкладка — одно соединение.
        self.connections: dict[str, str] = {}
        self.user_names: dict[str, str] = {}
        self._checkpoint_tasks: dict[str, asyncio.Task[None]] = {}
        self._checkpoint_lock = asyncio.Lock()
        self._wake = asyncio.Event()
        self._flush_task: asyncio.Task[None] | None = None
        self._room_task: asyncio.Task[None] | None = None
        self._close_task: asyncio.Task[None] | None = None
        self._redis_task: asyncio.Task[None] | None = None
        self._stopping = False
        self._applying_remote = False
        #: Идентификатор процесса/комнаты в Redis; тесты могут подменить.
        self._origin = _INSTANCE_ID
        self._last_xml: str | None = fragment_to_xml(self.fragment)
        self.ydoc.observe(self._on_update)

    @property
    def clients(self) -> int:
        return len(self.connections)

    def _on_update(self, event: TransactionEvent) -> None:
        # Внутри callback нельзя читать документ: транзакция ещё открыта.
        if event.update:
            if not self._applying_remote:
                self._queue_broadcast(event.update)
            self._wake.set()

    def _queue_broadcast(self, update: bytes) -> None:
        """Передаёт локальное обновление другим инстансам, не блокируя транзакцию."""
        with contextlib.suppress(RuntimeError):  # нет запущенного цикла (тесты)
            asyncio.create_task(self._publish({"type": "update", "update": _b64(update)}))

    async def _publish(self, message: dict[str, Any]) -> None:
        payload = json.dumps({"origin": self._origin, **message}, separators=(",", ":"))
        try:
            await asyncio.wait_for(
                get_redis().publish(COLLAB_CHANNEL_PREFIX + self.diagram_id, payload),
                timeout=1.0,
            )
        except (RedisError, OSError, TimeoutError):
            logger.debug("collab: Redis недоступен, обновление остаётся локальным")

    async def _listen_redis(self) -> None:
        """Применяет обновления соседних процессов и отдаёт им своё состояние."""
        channel = COLLAB_CHANNEL_PREFIX + self.diagram_id
        pubsub = None
        try:
            pubsub = get_redis().pubsub()
            await asyncio.wait_for(pubsub.subscribe(channel), timeout=1.0)
            await self._publish({"type": "hello"})
            while not self._stopping:
                message = await asyncio.wait_for(
                    pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0),
                    timeout=2.0,
                )
                if not message or message.get("type") != "message":
                    continue
                try:
                    payload = json.loads(message["data"])
                except (TypeError, ValueError):
                    continue
                if payload.get("origin") == self._origin:
                    continue
                kind = payload.get("type")
                if kind == "hello":
                    state = self.ydoc.get_update()
                    await self._publish({"type": "state", "update": _b64(state)})
                elif kind in {"update", "state"}:
                    await self._apply_remote(payload.get("update"))
        except (RedisError, OSError, TimeoutError):
            logger.debug("collab: межпроцессная синхронизация недоступна")
        except asyncio.CancelledError:
            raise
        finally:
            if pubsub is not None:
                try:
                    await pubsub.unsubscribe(channel)
                    await pubsub.aclose()
                except (RedisError, OSError):
                    pass

    async def _apply_remote(self, encoded: Any) -> None:
        if not isinstance(encoded, str):
            return
        try:
            update = base64.b64decode(encoded, validate=True)
        except (ValueError, TypeError):
            return
        self._applying_remote = True
        try:
            self.ydoc.apply_update(update)
        except Exception:  # noqa: BLE001 - чужое битое обновление не должно ронять комнату
            logger.warning("collab: пропущено битое обновление Redis", exc_info=True)
        finally:
            self._applying_remote = False

    async def start(self) -> None:
        self._room_task = asyncio.create_task(self.room.start())
        await self.room.started.wait()
        self._flush_task = asyncio.create_task(self._flush_loop())
        self._redis_task = asyncio.create_task(self._listen_redis())

    async def stop(self) -> None:
        self._stopping = True
        if self._redis_task is not None:
            self._redis_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._redis_task
            self._redis_task = None
        for task in self._checkpoint_tasks.values():
            task.cancel()
        if self._checkpoint_tasks:
            await asyncio.gather(*self._checkpoint_tasks.values(), return_exceptions=True)
            self._checkpoint_tasks.clear()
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
        """Сохраняет состояние документа и рабочую копию XML."""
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
            saved = await _store_working(self.diagram_id, xml)
        except Exception:  # noqa: BLE001 - сбой БД не должен ронять комнату
            logger.exception("collab: рабочая копия не сохранена")
            return
        if saved:
            self._last_xml = xml

    def schedule_checkpoint(self, user_id: str) -> None:
        """Планирует снимок после выхода; повторный выход не дублирует задачу."""
        existing = self._checkpoint_tasks.get(user_id)
        if existing is not None and not existing.done():
            return
        task = asyncio.create_task(self._checkpoint_after_leave(user_id))
        self._checkpoint_tasks[user_id] = task

        def _done(_: asyncio.Task[None]) -> None:
            if self._checkpoint_tasks.get(user_id) is task:
                self._checkpoint_tasks.pop(user_id, None)

        task.add_done_callback(_done)

    def cancel_checkpoint(self, user_id: str) -> None:
        """Участник вернулся в другой вкладке — выход отменяется."""
        task = self._checkpoint_tasks.pop(user_id, None)
        if task is not None and not task.done():
            task.cancel()

    async def _checkpoint_after_leave(self, user_id: str) -> None:
        settings = get_settings()
        try:
            await asyncio.sleep(settings.collab_checkpoint_delay_seconds)
        except asyncio.CancelledError:
            return
        async with self._checkpoint_lock:
            if any(owner == user_id for owner in self.connections.values()):
                return
            remaining_users = {owner for owner in self.connections.values() if owner != user_id}
            remaining_users.update(presence_hub.user_ids(self.diagram_id) - {user_id})
            limit = settings.collab_checkpoint_max_participants
            if limit > 0 and len(remaining_users) > limit:
                logger.info(
                    "collab: авто-версия %s пропущена — смотрят %d участников",
                    self.diagram_id,
                    len(remaining_users),
                )
                return
            await self.flush()
            name = self.user_names.get(user_id, user_id)
            await _create_checkpoint(
                self.diagram_id,
                user_id,
                f"Выход участника: {name}",
            )
            self.user_names.pop(user_id, None)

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

    async def open(
        self,
        diagram_id: str,
        user_id: str = "local",
        display_name: str = "",
    ) -> tuple[CollabRoom, str]:
        async with self._lock:
            room = self._rooms.get(diagram_id)
            if room is None:
                state = await _load_state(diagram_id)
                room = CollabRoom(diagram_id, state)
                if fragment_to_xml(room.fragment) is None:
                    xml = await _load_current_xml(diagram_id)
                    if xml is not None:
                        await self._seed(diagram_id, room, xml)
                await room.start()
                self._rooms[diagram_id] = room
            if room._close_task is not None:
                room._close_task.cancel()
                room._close_task = None
            connection_id = uuid.uuid4().hex
            room.connections[connection_id] = user_id
            room.user_names[user_id] = display_name or user_id
            # Пользователь вернулся в другой вкладке до истечения задержки.
            room.cancel_checkpoint(user_id)
            return room, connection_id

    async def _seed(self, diagram_id: str, room: CollabRoom, xml: str) -> None:
        """Заполняет пустую комнату ровно один раз на все процессы.

        Без блокировки два инстанса, принявшие первых участников одновременно,
        вставили бы два независимых корневых `definitions`. Проигравший ждёт,
        пока победитель сохранит состояние, и загружает его.
        """
        key = _SEED_LOCK_PREFIX + diagram_id
        acquired = True
        try:
            acquired = bool(
                await asyncio.wait_for(
                    get_redis().set(key, _INSTANCE_ID, nx=True, ex=10), timeout=1.0
                )
            )
        except (RedisError, OSError, TimeoutError):
            # Redis не поднят: работаем как один процесс.
            acquired = True

        if not acquired:
            for _ in range(20):
                await asyncio.sleep(0.05)
                state = await _load_state(diagram_id)
                if state:
                    room.ydoc.apply_update(state)
                    room._last_xml = fragment_to_xml(room.fragment)
                    return
            acquired = True

        try:
            if seed_fragment_from_xml(room.fragment, xml):
                room._last_xml = fragment_to_xml(room.fragment)
                await room.flush()
        finally:
            with contextlib.suppress(RedisError, OSError):
                await get_redis().delete(key)

    async def leave(self, room: CollabRoom, connection_id: str) -> None:
        async with self._lock:
            user_id = room.connections.pop(connection_id, None)
            if user_id is None:
                return
            if any(owner == user_id for owner in room.connections.values()):
                return
            room.schedule_checkpoint(user_id)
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
