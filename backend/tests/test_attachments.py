"""Вложения схем и элементов (4.8): загрузка, проверка типа, доступ, удаление."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from app.api.routes import attachments as attachments_routes
from httpx import AsyncClient

API = "/api/v1"
FIXTURES = Path(__file__).parent / "fixtures" / "bpmn"


class FakeStorage:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        self.objects[key] = data

    async def get(self, key: str) -> bytes:
        return self.objects[key]

    async def delete(self, key: str) -> None:
        self.objects.pop(key, None)


@pytest.fixture
def storage(monkeypatch: pytest.MonkeyPatch) -> FakeStorage:
    fake = FakeStorage()
    monkeypatch.setattr(attachments_routes, "attachment_storage", fake)
    return fake


@pytest.fixture
def sample_xml() -> str:
    return (FIXTURES / "camunda-simple.bpmn").read_text(encoding="utf-8")


async def _create(client: AsyncClient, xml: str) -> dict[str, Any]:
    response = await client.post(
        f"{API}/diagrams",
        json={"title": "Вложения", "bpmn_xml": xml},
    )
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


async def test_upload_list_download_and_delete(
    db_client: AsyncClient, storage: FakeStorage, sample_xml: str
) -> None:
    diagram = await _create(db_client, sample_xml)
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 32

    response = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/attachments",
        files={"file": ("схема.png", png, "image/png")},
    )
    assert response.status_code == 201, response.text
    attachment = response.json()
    assert attachment["filename"] == "схема.png"
    assert attachment["content_type"] == "image/png"
    assert attachment["size"] == len(png)
    assert attachment["previewable"] is True
    assert len(storage.objects) == 1

    listed = await db_client.get(f"{API}/diagrams/{diagram['id']}/attachments")
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [attachment["id"]]

    content = await db_client.get(
        f"{API}/diagrams/{diagram['id']}/attachments/{attachment['id']}/content"
    )
    assert content.status_code == 200
    assert content.content == png
    assert content.headers["content-type"] == "image/png"
    assert content.headers["content-disposition"].startswith("inline;")
    assert content.headers["x-content-type-options"] == "nosniff"

    removed = await db_client.delete(
        f"{API}/diagrams/{diagram['id']}/attachments/{attachment['id']}"
    )
    assert removed.status_code == 204
    assert storage.objects == {}
    assert (await db_client.get(f"{API}/diagrams/{diagram['id']}/attachments")).json() == []


async def test_binds_to_existing_element_and_rejects_unknown(
    db_client: AsyncClient, storage: FakeStorage, sample_xml: str
) -> None:
    diagram = await _create(db_client, sample_xml)
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 16

    attached = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/attachments",
        data={"element_id": "Task_Review"},
        files={"file": ("task.png", png, "image/png")},
    )
    assert attached.status_code == 201, attached.text
    assert attached.json()["element_id"] == "Task_Review"

    unknown = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/attachments",
        data={"element_id": "NoSuchTask"},
        files={"file": ("task.png", png, "image/png")},
    )
    assert unknown.status_code == 404
    assert unknown.json()["detail"]["code"] == "ElementNotFound"


async def test_rejects_unsafe_type_and_too_large(
    db_client: AsyncClient, storage: FakeStorage, sample_xml: str
) -> None:
    diagram = await _create(db_client, sample_xml)

    script = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/attachments",
        files={"file": ("x.png", b"<script>alert(1)</script>", "image/png")},
    )
    assert script.status_code == 415
    assert script.json()["detail"]["code"] == "UnsupportedMediaType"
    assert storage.objects == {}

    db_client._transport.app.state.settings.attachment_max_bytes = 8  # type: ignore[attr-defined]
    too_big = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/attachments",
        files={"file": ("x.png", b"\x89PNG\r\n\x1a\n" + b"0" * 16, "image/png")},
    )
    assert too_big.status_code == 413
    assert too_big.json()["detail"]["code"] == "AttachmentTooLarge"


async def test_text_file_is_served_as_utf8(
    db_client: AsyncClient, storage: FakeStorage, sample_xml: str
) -> None:
    diagram = await _create(db_client, sample_xml)
    response = await db_client.post(
        f"{API}/diagrams/{diagram['id']}/attachments",
        files={"file": ("readme.txt", "привет".encode(), "text/plain")},
    )
    assert response.status_code == 201, response.text
    attachment = response.json()
    assert attachment["content_type"] == "text/plain"
    assert attachment["previewable"] is False

    download = await db_client.get(
        f"{API}/diagrams/{diagram['id']}/attachments/{attachment['id']}/content?download=true"
    )
    assert download.content.decode() == "привет"
    assert download.headers["content-disposition"].startswith("attachment;")
