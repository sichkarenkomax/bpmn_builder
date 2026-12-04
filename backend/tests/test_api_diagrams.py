"""API диаграмм: создание, чтение XML, версии, конфликты, ошибки."""

from __future__ import annotations

from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from app.core.collab import collab_hub
from httpx import AsyncClient

API = "/api/v1"
FIXTURES = Path(__file__).parent / "fixtures" / "bpmn"


@pytest.fixture
def sample_xml() -> str:
    return (FIXTURES / "camunda-simple.bpmn").read_text(encoding="utf-8")


async def _create(
    client: AsyncClient, title: str = "Процесс", xml: str | None = None
) -> dict[str, Any]:
    payload: dict[str, str] = {"title": title}
    if xml is not None:
        payload["bpmn_xml"] = xml
    response = await client.post(f"{API}/diagrams", json=payload)
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


async def test_create_empty_diagram_generates_valid_bpmn(db_client: AsyncClient) -> None:
    diagram = await _create(db_client, "Пустая")

    assert diagram["title"] == "Пустая"
    assert diagram["status"] == "draft"
    assert diagram["etag"]

    xml = (await db_client.get(f"{API}/diagrams/{diagram['id']}/bpmn")).text
    assert "bpmn:definitions" in xml
    assert 'id="Process_1"' in xml


async def test_create_with_xml_keeps_it_byte_for_byte(
    db_client: AsyncClient, sample_xml: str
) -> None:
    diagram = await _create(db_client, "Camunda", sample_xml)

    response = await db_client.get(f"{API}/diagrams/{diagram['id']}/bpmn")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/xml")
    assert response.text == sample_xml
    assert response.headers["etag"] == f'"{diagram["etag"]}"'


async def test_validation_returns_report_for_saved_diagram(
    db_client: AsyncClient, sample_xml: str
) -> None:
    diagram = await _create(db_client, "С проверкой", sample_xml)

    response = await db_client.get(f"{API}/diagrams/{diagram['id']}/validation")

    assert response.status_code == 200
    report = response.json()
    assert report["schema_version"] == "1.0"
    assert report["valid"] is True
    assert report["summary"] == {"errors": 0, "warnings": 0, "infos": 0}
    assert report["findings"] == []
    assert report["duration_ms"] >= 0


async def test_validation_missing_diagram_is_404(db_client: AsyncClient) -> None:
    response = await db_client.get(f"{API}/diagrams/nope/validation")

    assert response.status_code == 404


async def test_create_rejects_invalid_xml(db_client: AsyncClient) -> None:
    response = await db_client.post(
        f"{API}/diagrams",
        json={"title": "Плохая", "bpmn_xml": "<bpmn:definitions/>"},
    )

    assert response.status_code == 400
    detail = response.json()["detail"]
    assert detail["code"] in {"BpmnSchemaError", "BpmnSyntaxError"}
    assert detail["message"]


async def test_create_rejects_doctype_and_entities(db_client: AsyncClient) -> None:
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<!DOCTYPE definitions [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>\n'
        '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"'
        ' id="D" targetNamespace="http://x"><bpmn:process id="P">&xxe;</bpmn:process>'
        "</bpmn:definitions>"
    )

    response = await db_client.post(f"{API}/diagrams", json={"title": "XXE", "bpmn_xml": xml})

    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "BpmnSyntaxError"


async def test_create_rejects_oversized_xml(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.api.routes.diagrams.MAX_XML_BYTES", 100)

    response = await db_client.post(
        f"{API}/diagrams", json={"title": "Большая", "bpmn_xml": "x" * 200}
    )

    assert response.status_code == 413


async def test_put_requires_if_match(db_client: AsyncClient, sample_xml: str) -> None:
    diagram = await _create(db_client, "Без предусловия")

    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=sample_xml.encode(),
    )

    assert response.status_code == 428
    assert response.json()["detail"]["code"] == "IfMatchRequired"


async def test_put_rejects_oversized_content_length(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    diagram = await _create(db_client, "Большое тело")
    monkeypatch.setattr("app.api.routes.diagrams.MAX_XML_BYTES", 100)

    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=b"x" * 200,
        headers={"If-Match": f'"{diagram["etag"]}"'},
    )

    assert response.status_code == 413


async def test_put_rejects_oversized_stream_without_content_length(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    diagram = await _create(db_client, "Поток")
    monkeypatch.setattr("app.api.routes.diagrams.MAX_XML_BYTES", 100)

    async def chunks() -> AsyncIterator[bytes]:
        yield b"x" * 60
        yield b"x" * 60

    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=chunks(),
        headers={"If-Match": f'"{diagram["etag"]}"'},
    )

    assert response.status_code == 413


async def test_put_rejects_non_utf8_body(db_client: AsyncClient) -> None:
    diagram = await _create(db_client, "Кодировка")

    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=b"\xff\xfe<bpmn:definitions",
        headers={"If-Match": f'"{diagram["etag"]}"', "content-type": "application/xml"},
    )

    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "BpmnSyntaxError"


async def test_put_updates_working_copy_without_version(
    db_client: AsyncClient, sample_xml: str
) -> None:
    diagram = await _create(db_client, "Версии")
    first_etag = diagram["etag"]

    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=sample_xml.encode(),
        headers={
            "If-Match": f'"{diagram["etag"]}"',
            "content-type": "application/xml",
        },
    )

    assert response.status_code == 200
    saved = response.json()
    assert saved["etag"] != first_etag

    versions = (await db_client.get(f"{API}/diagrams/{diagram['id']}/versions")).json()
    assert len(versions) == 1
    assert (await db_client.get(f"{API}/diagrams/{diagram['id']}/bpmn")).text == sample_xml


async def test_manual_version_creates_checkpoint(db_client: AsyncClient, sample_xml: str) -> None:
    diagram = await _create(db_client, "Ручная версия", sample_xml)
    changed = sample_xml.replace('name="Проверить заявку"', 'name="Проверить срочно"')
    saved = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=changed.encode(),
        headers={"If-Match": f'"{diagram["etag"]}"'},
    )
    assert saved.status_code == 200

    created = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/versions", json={"message": "Перед согласованием"}
    )
    assert created.status_code == 201, created.text
    version = created.json()
    assert version["message"] == "Перед согласованием"
    assert version["is_current"] is True
    assert version["author_id"] == "local"

    versions = (await db_client.get(f"{API}/diagrams/{diagram['id']}/versions")).json()
    assert versions[0]["id"] == version["id"]
    assert len(versions) == 2


async def test_version_metadata_pin_and_delete(db_client: AsyncClient, sample_xml: str) -> None:
    diagram = await _create(db_client, "Метаданные", sample_xml)
    created = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/versions", json={"message": "Для аудита"}
    )
    assert created.status_code == 201, created.text
    version = created.json()
    assert version["reason"] == "manual"
    assert version["pinned"] is False

    initial = (await db_client.get(f"{API}/diagrams/{diagram['id']}/versions")).json()[-1]
    assert initial["reason"] == "initial"

    current = await db_client.delete(f"{API}/diagrams/{diagram['id']}/versions/{version['id']}")
    assert current.status_code == 409
    assert current.json()["detail"]["code"] == "CurrentVersion"

    second = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/versions", json={"message": "Вторая"}
    )
    assert second.status_code == 201
    pinned = await db_client.patch(
        f"{API}/diagrams/{diagram['id']}/versions/{version['id']}", json={"pinned": True}
    )
    assert pinned.status_code == 200, pinned.text
    assert pinned.json()["pinned"] is True

    blocked = await db_client.delete(f"{API}/diagrams/{diagram['id']}/versions/{version['id']}")
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "PinnedVersion"

    await db_client.patch(
        f"{API}/diagrams/{diagram['id']}/versions/{version['id']}", json={"pinned": False}
    )
    deleted = await db_client.delete(f"{API}/diagrams/{diagram['id']}/versions/{version['id']}")
    assert deleted.status_code == 204


async def test_version_preview_returns_xml_without_restore(
    db_client: AsyncClient, sample_xml: str
) -> None:
    diagram = await _create(db_client, "Предпросмотр", sample_xml)
    initial_id = diagram["current_version_id"]
    changed = sample_xml.replace('name="Проверить заявку"', 'name="Проверить срочно"')
    saved = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=changed.encode(),
        headers={"If-Match": f'"{diagram["etag"]}"'},
    )
    assert saved.status_code == 200
    checkpoint = await db_client.post(f"{API}/diagrams/{diagram['id']}/versions", json={})
    assert checkpoint.status_code == 201

    preview = await db_client.get(f"{API}/diagrams/{diagram['id']}/versions/{initial_id}/xml")
    assert preview.status_code == 200
    assert preview.headers["content-type"].startswith("application/xml")
    assert preview.text == sample_xml

    current = (await db_client.get(f"{API}/diagrams/{diagram['id']}")).json()
    assert current["current_version_id"] == checkpoint.json()["id"]
    assert (await db_client.get(f"{API}/diagrams/{diagram['id']}/bpmn")).text == changed


async def test_diagram_retention_overrides(db_client: AsyncClient, sample_xml: str) -> None:
    diagram = await _create(db_client, "Политика", sample_xml)
    updated = await db_client.patch(
        f"{API}/diagrams/{diagram['id']}",
        json={"version_retention_days": 30, "version_limit": 50},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["version_retention_days"] == 30
    assert updated.json()["version_limit"] == 50

    cleared = await db_client.patch(
        f"{API}/diagrams/{diagram['id']}",
        json={"version_retention_days": None, "version_limit": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["version_retention_days"] is None
    assert cleared.json()["version_limit"] is None


async def test_put_same_xml_does_not_create_version(
    db_client: AsyncClient, sample_xml: str
) -> None:
    diagram = await _create(db_client, "Идемпотентность", sample_xml)

    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=sample_xml.encode(),
        headers={"If-Match": f'"{diagram["etag"]}"'},
    )

    assert response.status_code == 200
    assert response.json()["etag"] == diagram["etag"]
    versions = (await db_client.get(f"{API}/diagrams/{diagram['id']}/versions")).json()
    assert len(versions) == 1


async def test_put_is_rejected_while_collab_room_is_open(
    db_client: AsyncClient, sample_xml: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    diagram = await _create(db_client, "Совместная правка")
    monkeypatch.setattr(collab_hub, "is_open", lambda _diagram_id: True)

    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=sample_xml.encode(),
        headers={"If-Match": f'"{diagram["etag"]}"'},
    )

    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "CollabActive"


async def test_versions_audit_diff_and_restore(db_client: AsyncClient, sample_xml: str) -> None:
    diagram = await _create(db_client, "История", sample_xml)
    old_id = diagram["current_version_id"]
    changed = sample_xml.replace('name="Проверить заявку"', 'name="Проверить заявку срочно"')
    changed = changed.replace(
        '<bpmn:endEvent id="EndEvent_1"',
        '<bpmn:task id="Task_New" name="Новая"/>\n    <bpmn:endEvent id="EndEvent_1"',
    )
    saved = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=changed.encode(),
        headers={"If-Match": f'"{diagram["etag"]}"'},
    )
    assert saved.status_code == 200, saved.text
    checkpoint = await db_client.post(f"{API}/diagrams/{diagram['id']}/versions", json={})
    assert checkpoint.status_code == 201, checkpoint.text
    new_id = checkpoint.json()["id"]

    versions = (await db_client.get(f"{API}/diagrams/{diagram['id']}/versions")).json()
    assert versions[0]["id"] == new_id
    assert versions[0]["is_current"] is True
    assert versions[0]["author_id"] == "local"
    assert versions[0]["size"] > 0

    diff = await db_client.get(
        f"{API}/diagrams/{diagram['id']}/versions/diff",
        params={"base": old_id, "target": new_id},
    )
    assert diff.status_code == 200, diff.text
    payload = diff.json()
    assert [item["id"] for item in payload["added"]] == ["Task_New"]
    task = next(item for item in payload["changed"] if item["id"] == "Task_Review")
    name = next(field for field in task["fields"] if field["field"] == "@name")
    assert name["before"] == "Проверить заявку"
    assert name["after"] == "Проверить заявку срочно"

    restored = await db_client.post(f"{API}/diagrams/{diagram['id']}/versions/{old_id}/restore")
    assert restored.status_code == 200, restored.text
    assert restored.json()["version_id"] != old_id
    assert (await db_client.get(f"{API}/diagrams/{diagram['id']}/bpmn")).text == sample_xml

    after = (await db_client.get(f"{API}/diagrams/{diagram['id']}/versions")).json()
    assert after[0]["is_current"] is True
    assert after[0]["message"].startswith("Восстановлена версия")


async def test_put_with_stale_etag_conflicts(db_client: AsyncClient, sample_xml: str) -> None:
    diagram = await _create(db_client, "Конфликт")

    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=sample_xml.encode(),
        headers={"If-Match": '"deadbeef"'},
    )

    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "EtagMismatch"


async def test_put_invalid_xml_returns_position(db_client: AsyncClient) -> None:
    diagram = await _create(db_client, "Ошибка")

    broken = '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL">'
    response = await db_client.put(
        f"{API}/diagrams/{diagram['id']}/bpmn",
        content=broken.encode(),
        headers={"If-Match": f'"{diagram["etag"]}"'},
    )

    assert response.status_code == 400
    assert response.json()["detail"]["line"] is not None


async def test_list_update_delete(db_client: AsyncClient) -> None:
    first = await _create(db_client, "Первая")
    await _create(db_client, "Вторая")

    listing = (await db_client.get(f"{API}/diagrams?limit=1")).json()
    assert listing["total"] == 2
    assert len(listing["items"]) == 1

    patched = await db_client.patch(
        f"{API}/diagrams/{first['id']}", json={"title": "Переименована", "status": "approved"}
    )
    assert patched.json()["title"] == "Переименована"
    assert patched.json()["status"] == "approved"

    deleted = await db_client.delete(f"{API}/diagrams/{first['id']}")
    assert deleted.status_code == 204
    assert (await db_client.get(f"{API}/diagrams/{first['id']}")).status_code == 404


async def test_description_can_be_set_cleared_and_kept(db_client: AsyncClient) -> None:
    response = await db_client.post(
        f"{API}/diagrams", json={"title": "С описанием", "description": "Заявки из CRM"}
    )
    assert response.status_code == 201
    created = response.json()
    assert created["description"] == "Заявки из CRM"

    kept = await db_client.patch(f"{API}/diagrams/{created['id']}", json={"title": "Новое имя"})
    assert kept.json()["description"] == "Заявки из CRM"

    changed = await db_client.patch(
        f"{API}/diagrams/{created['id']}", json={"description": "Новая редакция"}
    )
    assert changed.json()["description"] == "Новая редакция"

    cleared = await db_client.patch(f"{API}/diagrams/{created['id']}", json={"description": ""})
    assert cleared.json()["description"] is None

    listed = (await db_client.get(f"{API}/diagrams")).json()
    assert listed["items"][0]["description"] is None


async def test_unknown_diagram_returns_404(db_client: AsyncClient) -> None:
    assert (await db_client.get(f"{API}/diagrams/nope")).status_code == 404
    assert (await db_client.get(f"{API}/diagrams/nope/bpmn")).status_code == 404
    assert (await db_client.get(f"{API}/diagrams/nope/versions")).status_code == 404
