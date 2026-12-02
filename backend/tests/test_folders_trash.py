"""1.8.4: папки библиотеки, мягкое удаление, корзина и массовые операции."""

from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

API = "/api/v1"


async def _create(client: AsyncClient, title: str) -> dict[str, Any]:
    response = await client.post(f"{API}/diagrams", json={"title": title})
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


async def _folder(client: AsyncClient, name: str) -> dict[str, Any]:
    response = await client.post(f"{API}/folders", json={"name": name})
    assert response.status_code == 201, response.text
    folder: dict[str, Any] = response.json()
    return folder


async def test_folder_crud_and_unique_name(db_client: AsyncClient) -> None:
    folder = await _folder(db_client, "  Продажи  ")
    assert folder["name"] == "Продажи"

    duplicate = await db_client.post(f"{API}/folders", json={"name": "Продажи"})
    assert duplicate.status_code == 409

    renamed = await db_client.patch(f"{API}/folders/{folder['id']}", json={"name": "Клиенты"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Клиенты"

    listing = (await db_client.get(f"{API}/folders")).json()
    assert [item["name"] for item in listing] == ["Клиенты"]

    deleted = await db_client.delete(f"{API}/folders/{folder['id']}")
    assert deleted.status_code == 204
    assert (await db_client.get(f"{API}/folders")).json() == []


async def test_nested_folders_move_and_cycle_guard(db_client: AsyncClient) -> None:
    root = await _folder(db_client, "Корень")
    child = await _folder(db_client, "Дочерняя")

    moved = await db_client.patch(f"{API}/folders/{child['id']}", json={"parent_id": root["id"]})
    assert moved.status_code == 200
    assert moved.json()["parent_id"] == root["id"]

    # Нельзя вложить корень в его же потомка.
    cycle = await db_client.patch(f"{API}/folders/{root['id']}", json={"parent_id": child["id"]})
    assert cycle.status_code == 409

    # Переименование без parent_id не сбрасывает вложенность.
    renamed = await db_client.patch(f"{API}/folders/{child['id']}", json={"name": "Дочерняя 2"})
    assert renamed.status_code == 200
    assert renamed.json()["parent_id"] == root["id"]

    # Удаление родителя поднимает детей на верхний уровень.
    assert (await db_client.delete(f"{API}/folders/{root['id']}")).status_code == 204
    listed = (await db_client.get(f"{API}/folders")).json()
    assert listed[0]["name"] == "Дочерняя 2"
    assert listed[0]["parent_id"] is None


async def test_bulk_move_delete_and_restore(db_client: AsyncClient) -> None:
    first = await _create(db_client, "Первая")
    second = await _create(db_client, "Вторая")
    folder = await _folder(db_client, "Архив")

    moved = await db_client.post(
        f"{API}/diagrams/bulk",
        json={"action": "move", "ids": [first["id"], second["id"]], "folder_id": folder["id"]},
    )
    assert moved.status_code == 200
    assert moved.json() == {"updated": 2}
    listed = (await db_client.get(f"{API}/diagrams")).json()["items"]
    assert {item["folder_id"] for item in listed} == {folder["id"]}

    deleted = await db_client.post(
        f"{API}/diagrams/bulk", json={"action": "delete", "ids": [first["id"], second["id"]]}
    )
    assert deleted.status_code == 200
    assert (await db_client.get(f"{API}/diagrams")).json()["total"] == 0
    assert (await db_client.get(f"{API}/diagrams/{first['id']}")).status_code == 404

    trash = (await db_client.get(f"{API}/diagrams?trashed=true")).json()
    assert trash["total"] == 2
    assert all(item["deleted_at"] for item in trash["items"])

    restored = await db_client.post(
        f"{API}/diagrams/bulk", json={"action": "restore", "ids": [first["id"]]}
    )
    assert restored.status_code == 200
    assert (await db_client.get(f"{API}/diagrams")).json()["total"] == 1
    assert (await db_client.get(f"{API}/diagrams?trashed=true")).json()["total"] == 1
    # Папка сохраняется при восстановлении.
    assert (await db_client.get(f"{API}/diagrams/{first['id']}")).json()["folder_id"] == folder[
        "id"
    ]


async def test_bulk_error_is_atomic(db_client: AsyncClient) -> None:
    first = await _create(db_client, "Первая")
    second = await _create(db_client, "Вторая")

    response = await db_client.post(
        f"{API}/diagrams/bulk",
        json={"action": "delete", "ids": [first["id"], "missing-id"]},
    )
    assert response.status_code == 404
    assert (await db_client.get(f"{API}/diagrams")).json()["total"] == 2

    # Ошибка доступа/состояния на второй схеме тоже не удаляет первую.
    await db_client.delete(f"{API}/diagrams/{second['id']}")
    response = await db_client.post(
        f"{API}/diagrams/bulk",
        json={"action": "delete", "ids": [first["id"], second["id"]]},
    )
    assert response.status_code == 404
    assert (await db_client.get(f"{API}/diagrams")).json()["total"] == 1


async def test_bulk_move_requires_folder_id(db_client: AsyncClient) -> None:
    diagram = await _create(db_client, "Схема")
    response = await db_client.post(
        f"{API}/diagrams/bulk", json={"action": "move", "ids": [diagram["id"]]}
    )
    assert response.status_code == 400


async def test_deleted_folder_leaves_diagrams_unfiled(db_client: AsyncClient) -> None:
    diagram = await _create(db_client, "Схема")
    folder = await _folder(db_client, "Временная")
    await db_client.post(
        f"{API}/diagrams/bulk",
        json={"action": "move", "ids": [diagram["id"]], "folder_id": folder["id"]},
    )

    assert (await db_client.delete(f"{API}/folders/{folder['id']}")).status_code == 204
    assert (await db_client.get(f"{API}/diagrams/{diagram['id']}")).json()["folder_id"] is None


async def test_trash_purges_expired_diagrams(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.api.routes.diagrams.TRASH_RETENTION_DAYS", 0)
    diagram = await _create(db_client, "Просроченная")
    assert (await db_client.delete(f"{API}/diagrams/{diagram['id']}")).status_code == 204

    trash = (await db_client.get(f"{API}/diagrams?trashed=true")).json()
    assert trash["total"] == 0
    assert (await db_client.get(f"{API}/diagrams/{diagram['id']}")).status_code == 404
