"""WebSocket живых обновлений комментариев и уведомлений (4.7)."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.api.deps import principal_from_token
from app.core.acl import ensure_diagram_access
from app.core.db import get_session_factory
from app.core.live import live_hub
from app.db.models import Diagram
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

logger = logging.getLogger(__name__)

router = APIRouter(tags=["live"])

WS_UNAUTHORIZED = 4401
WS_FORBIDDEN = 4403
WS_NOT_FOUND = 4404
WS_INTERNAL = 1011

#: Пинг держит соединение через прокси и вовремя замечает закрытую вкладку.
HEARTBEAT_SECONDS = 20.0


async def _authorize(websocket: WebSocket, diagram_id: str) -> str:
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
        await ensure_diagram_access(session, diagram, principal, "viewer")
        return principal.id
    finally:
        await session.close()


async def _reject(websocket: WebSocket, code: int) -> None:
    await websocket.accept()
    await websocket.close(code=code)


async def _stream(
    websocket: WebSocket,
    queue: asyncio.Queue[dict[str, Any]],
    *,
    event_type: str,
) -> None:
    await websocket.accept()
    await websocket.send_json({"type": "ready", "channel": event_type})
    try:
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=HEARTBEAT_SECONDS)
            except TimeoutError:
                event = {"type": "ping"}
            await websocket.send_json(event)
    except (WebSocketDisconnect, RuntimeError):
        return
    except Exception:  # noqa: BLE001 - закрытый сокет не должен шуметь в логах
        logger.debug("live: соединение закрыто", exc_info=True)


@router.websocket("/diagrams/{diagram_id}/live")
async def diagram_live(websocket: WebSocket, diagram_id: str) -> None:
    try:
        await _authorize(websocket, diagram_id)
    except HTTPException as exc:
        await _reject(
            websocket,
            {401: WS_UNAUTHORIZED, 403: WS_FORBIDDEN, 404: WS_NOT_FOUND}.get(
                exc.status_code, WS_FORBIDDEN
            ),
        )
        return
    except Exception:  # pragma: no cover - недоступная БД
        logger.exception("live: не удалось проверить доступ")
        await _reject(websocket, WS_INTERNAL)
        return

    queue = live_hub.subscribe_diagram(diagram_id)
    try:
        await _stream(websocket, queue, event_type="diagram")
    finally:
        live_hub.unsubscribe_diagram(diagram_id, queue)


@router.websocket("/notifications/live")
async def notifications_live(websocket: WebSocket) -> None:
    session = get_session_factory()()
    try:
        principal = await principal_from_token(
            websocket.query_params.get("token", ""),
            websocket.app.state.settings,
            session,
        )
    except HTTPException as exc:
        await _reject(
            websocket,
            {401: WS_UNAUTHORIZED, 403: WS_FORBIDDEN}.get(exc.status_code, WS_FORBIDDEN),
        )
        return
    except Exception:  # pragma: no cover - недоступная БД
        logger.exception("live: не удалось проверить пользователя")
        await _reject(websocket, WS_INTERNAL)
        return
    finally:
        await session.close()

    queue = live_hub.subscribe_user(principal.id)
    try:
        await _stream(websocket, queue, event_type="notifications")
    finally:
        live_hub.unsubscribe_user(principal.id, queue)


__all__ = ["router"]
