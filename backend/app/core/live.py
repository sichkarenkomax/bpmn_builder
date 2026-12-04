"""Живые события комментариев и уведомлений (4.7).

Процесс держит подписчиков на диаграмму и на пользователя. Событие несёт
только идентификаторы и действие: клиент перезапрашивает данные через обычный
API, поэтому права доступа проверяются ещё раз, а в сокет не утекает текст
чужого комментария.
"""

from __future__ import annotations

import asyncio
import contextlib
from typing import Any

#: Медленный клиент не должен копить события и занимать память: храним
#: последние события, затем отбрасываем самые старые.
QUEUE_SIZE = 100


class LiveHub:
    def __init__(self) -> None:
        self._diagrams: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}
        self._users: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}

    def subscribe_diagram(self, diagram_id: str) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=QUEUE_SIZE)
        self._diagrams.setdefault(diagram_id, set()).add(queue)
        return queue

    def unsubscribe_diagram(
        self, diagram_id: str, queue: asyncio.Queue[dict[str, Any]]
    ) -> None:
        queues = self._diagrams.get(diagram_id)
        if queues is None:
            return
        queues.discard(queue)
        if not queues:
            self._diagrams.pop(diagram_id, None)

    def subscribe_user(self, user_id: str) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=QUEUE_SIZE)
        self._users.setdefault(user_id, set()).add(queue)
        return queue

    def unsubscribe_user(self, user_id: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        queues = self._users.get(user_id)
        if queues is None:
            return
        queues.discard(queue)
        if not queues:
            self._users.pop(user_id, None)

    @staticmethod
    def _put(queues: set[asyncio.Queue[dict[str, Any]]], event: dict[str, Any]) -> None:
        for queue in queues:
            if queue.full():
                with contextlib.suppress(asyncio.QueueEmpty):
                    queue.get_nowait()
            queue.put_nowait(event)

    def publish_diagram(self, diagram_id: str, event: dict[str, Any]) -> None:
        queues = self._diagrams.get(diagram_id)
        if queues:
            self._put(queues, event)

    def publish_user(self, user_id: str, event: dict[str, Any]) -> None:
        queues = self._users.get(user_id)
        if queues:
            self._put(queues, event)


live_hub = LiveHub()

__all__ = ["LiveHub", "live_hub"]
