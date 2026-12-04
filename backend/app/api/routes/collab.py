"""WebSocket совместного редактирования диаграммы (4.4).

Протокол — штатный Yjs sync: клиент `y-websocket` сам присылает state vector и
получает недостающие обновления после переподключения. Отдельного JSON-канала
нет: любые сообщения вне протокола Yjs игнорируются.

Токен передаётся в `?token=`, как у присутствия. Правка требует роли editor:
наблюдатель подключается к присутствию, но не к CRDT-документу.
"""

from __future__ import annotations

import logging

from app.api.deps import principal_from_token
from app.core.acl import Principal, ensure_diagram_access
from app.core.collab import collab_hub
from app.core.db import get_session_factory
from app.db.models import Diagram
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

logger = logging.getLogger(__name__)

router = APIRouter(tags=["collab"])


def _is_disconnect(error: BaseException) -> bool:
    """Отличает штатное закрытие сокета от настоящей ошибки комнаты.

    pycrdt обслуживает клиента внутри anyio task group, поэтому при закрытии
    браузера `WebSocketDisconnect` приходит завёрнутым в `ExceptionGroup`.
    """
    if isinstance(error, WebSocketDisconnect):
        return True
    if isinstance(error, BaseExceptionGroup):
        return bool(error.exceptions) and all(_is_disconnect(item) for item in error.exceptions)
    return False


WS_UNAUTHORIZED = 4401
WS_FORBIDDEN = 4403
WS_NOT_FOUND = 4404


class _WebSocketChannel:
    """Адаптер Starlette WebSocket под `pycrdt.Channel`."""

    def __init__(self, websocket: WebSocket, path: str) -> None:
        self._websocket = websocket
        self._path = path

    @property
    def path(self) -> str:
        return self._path

    def __aiter__(self) -> _WebSocketChannel:
        return self

    async def __anext__(self) -> bytes:
        return await self.recv()

    async def send(self, message: bytes) -> None:
        await self._websocket.send_bytes(message)

    async def recv(self) -> bytes:
        return await self._websocket.receive_bytes()


async def _authorize(websocket: WebSocket, diagram_id: str) -> Principal:
    session = get_session_factory()()
    try:
        principal = await principal_from_token(
            websocket.query_params.get("token", ""),
            websocket.app.state.settings,
            session,
        )
        diagram = await session.get(Diagram, diagram_id)
        if diagram is None:
            raise HTTPException(status_code=404, detail="диаграмма не найдена")
        await ensure_diagram_access(session, diagram, principal, "editor")
        return principal
    finally:
        await session.close()


@router.websocket("/diagrams/{diagram_id}/collab/{room_name}")
async def diagram_collab(websocket: WebSocket, diagram_id: str, room_name: str) -> None:
    """Подключает редактор к CRDT-комнате диаграммы."""
    try:
        principal = await _authorize(websocket, diagram_id)
    except HTTPException as exc:
        code = {
            401: WS_UNAUTHORIZED,
            403: WS_FORBIDDEN,
            404: WS_NOT_FOUND,
        }.get(exc.status_code, WS_FORBIDDEN)
        # Сначала accept, потом close: иначе uvicorn отвечает HTTP 403 и браузер
        # получает 1006 — y-websocket не считает закрытие постоянным и
        # переподключается бесконечно.
        await websocket.accept()
        await websocket.close(code=code)
        return
    except Exception:  # pragma: no cover - недоступная БД не должна вешать сокет
        logger.exception("collab: не удалось проверить доступ")
        await websocket.accept()
        await websocket.close(code=1011)
        return

    await websocket.accept()
    try:
        room, connection_id = await collab_hub.open(
            diagram_id, principal.id, principal.display_name
        )
    except Exception:
        logger.exception("collab: комната не открыта")
        await websocket.close(code=1011)
        return

    channel = _WebSocketChannel(websocket, f"/{diagram_id}/{room_name}")
    try:
        await room.room.serve(channel)
    except Exception as exc:  # noqa: BLE001 - обрыв сокета не должен оставлять клиента в комнате
        if not _is_disconnect(exc):
            logger.exception("collab: ошибка комнаты")
    finally:
        await collab_hub.leave(room, connection_id)
