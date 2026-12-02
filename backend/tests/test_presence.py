"""4.3: присутствие на диаграмме — комнаты, курсоры и WebSocket."""

from __future__ import annotations

import math
from typing import Any

import pytest
from app.core.acl import Principal
from app.core.presence import (
    CURSOR_COLORS,
    PresenceHub,
    cursor_color,
    parse_cursor_message,
    presence_hub,
)
from fastapi import HTTPException, WebSocketDisconnect
from fastapi.testclient import TestClient


@pytest.fixture
def no_redis(monkeypatch: pytest.MonkeyPatch) -> None:
    """Локальный Redis не обязателен: хаб работает и без него."""

    def unavailable() -> Any:
        raise ConnectionError("redis is down")

    monkeypatch.setattr("app.core.presence.get_redis", unavailable)


@pytest.fixture
def hub(no_redis: None) -> PresenceHub:
    return PresenceHub()


def inbox() -> tuple[list[dict[str, Any]], Any]:
    messages: list[dict[str, Any]] = []

    async def send(message: dict[str, Any]) -> None:
        messages.append(message)

    return messages, send


@pytest.mark.asyncio
async def test_connect_announces_participants_and_join(hub: PresenceHub) -> None:
    alice_messages, alice_send = inbox()
    bob_messages, bob_send = inbox()

    await hub.connect("d1", user_id="u1", name="Алиса", send=alice_send)
    bob = await hub.connect("d1", user_id="u2", name="Боб", send=bob_send)

    assert alice_messages[0]["type"] == "presence"
    assert [item["name"] for item in alice_messages[0]["participants"]] == ["Алиса"]
    assert bob_messages[0]["type"] == "presence"
    assert {item["name"] for item in bob_messages[0]["participants"]} == {"Алиса", "Боб"}
    assert alice_messages[-1] == {
        "type": "join",
        "participant": {
            "connection_id": bob.connection_id,
            "user_id": "u2",
            "name": "Боб",
            "color": cursor_color("u2"),
        },
    }


@pytest.mark.asyncio
async def test_cursor_goes_to_others_only(hub: PresenceHub) -> None:
    author_messages, author_send = inbox()
    viewer_messages, viewer_send = inbox()

    author = await hub.connect("d1", user_id="u1", name="Алиса", send=author_send)
    await hub.connect("d1", user_id="u2", name="Боб", send=viewer_send)
    author_messages.clear()

    await hub.cursor("d1", author.connection_id, 120.5, -30)

    assert author_messages == []
    assert viewer_messages[-1] == {
        "type": "cursor",
        "connection_id": author.connection_id,
        "user_id": "u1",
        "name": "Алиса",
        "color": cursor_color("u1"),
        "x": 120.5,
        "y": -30.0,
    }


@pytest.mark.asyncio
async def test_disconnect_leaves_and_empties_room(hub: PresenceHub) -> None:
    alice_messages, alice_send = inbox()
    bob_messages, bob_send = inbox()

    alice = await hub.connect("d1", user_id="u1", name="Алиса", send=alice_send)
    bob = await hub.connect("d1", user_id="u2", name="Боб", send=bob_send)
    alice_messages.clear()

    await hub.disconnect("d1", bob.connection_id)

    assert alice_messages == [{"type": "leave", "connection_id": bob.connection_id}]
    assert hub.participants("d1") == [
        {
            "connection_id": alice.connection_id,
            "user_id": "u1",
            "name": "Алиса",
            "color": cursor_color("u1"),
        }
    ]

    await hub.disconnect("d1", alice.connection_id)
    assert hub.participants("d1") == []


def test_cursor_color_is_stable_and_from_palette() -> None:
    assert cursor_color("user-1") == cursor_color("user-1")
    assert cursor_color("user-1") in CURSOR_COLORS


@pytest.mark.parametrize(
    "payload",
    [
        None,
        {},
        {"type": "cursor"},
        {"type": "cursor", "x": "1", "y": 2},
        {"type": "cursor", "x": True, "y": 2},
        {"type": "cursor", "x": math.inf, "y": 2},
        {"type": "cursor", "x": math.nan, "y": 2},
        {"type": "cursor", "x": 1, "y": 2_000_000},
        {"type": "join", "x": 1, "y": 2},
    ],
)
def test_parse_cursor_rejects_garbage(payload: object) -> None:
    assert parse_cursor_message(payload) is None


def test_parse_cursor_accepts_numbers() -> None:
    assert parse_cursor_message({"type": "cursor", "x": 10, "y": -2.5}) == (10.0, -2.5)


class _FakeSession:
    def __init__(self, diagram: object) -> None:
        self._diagram = diagram

    async def get(self, model: object, key: str) -> object:
        return self._diagram

    async def close(self) -> None:
        return None


class _Diagram:
    """Достаточно полей для `ensure_diagram_access`: админ проходит сразу."""

    id = "d1"
    owner_id = "local"


@pytest.mark.asyncio
async def test_websocket_sends_presence_and_relays_cursor(
    monkeypatch: pytest.MonkeyPatch,
    no_redis: None,
) -> None:
    from app.main import create_app

    async def fake_principal(token: str, settings: object, session: object) -> Principal:
        return Principal(id="local", email=None, display_name="Локальный", is_admin=True)

    monkeypatch.setattr("app.api.routes.presence.principal_from_token", fake_principal)
    monkeypatch.setattr(
        "app.api.routes.presence.get_session_factory",
        lambda: lambda: _FakeSession(_Diagram()),
    )
    app = create_app()
    diagram_id = "websocket-test"

    with TestClient(app) as client:  # noqa: SIM117 — второго закрываем внутри
        with client.websocket_connect(f"/api/v1/diagrams/{diagram_id}/presence") as first:
            assert first.receive_json()["type"] == "presence"

            with client.websocket_connect(f"/api/v1/diagrams/{diagram_id}/presence") as second:
                second_snapshot = second.receive_json()
                assert second_snapshot["type"] == "presence"
                assert len(second_snapshot["participants"]) == 2
                assert first.receive_json()["type"] == "join"

                second.send_json({"type": "cursor", "x": 15, "y": 25})
                cursor = first.receive_json()
                assert cursor["type"] == "cursor"
                assert (cursor["x"], cursor["y"]) == (15.0, 25.0)

            assert first.receive_json()["type"] == "leave"

    assert presence_hub.participants(diagram_id) == []


def test_websocket_rejection_uses_permanent_close_code(
    monkeypatch: pytest.MonkeyPatch,
    no_redis: None,
) -> None:
    """Отказ в доступе — код 4401 после рукопожатия, а не HTTP 403."""
    from app.main import create_app

    async def denied(token: str, settings: object, session: object) -> Principal:
        raise HTTPException(status_code=401, detail="нужен вход")

    monkeypatch.setattr("app.api.routes.presence.principal_from_token", denied)
    monkeypatch.setattr(
        "app.api.routes.presence.get_session_factory",
        lambda: lambda: _FakeSession(_Diagram()),
    )

    with (
        TestClient(create_app()) as client,
        pytest.raises(WebSocketDisconnect) as closed,
        client.websocket_connect("/api/v1/diagrams/d1/presence") as socket,
    ):
        socket.receive_json()

    assert closed.value.code == 4401
