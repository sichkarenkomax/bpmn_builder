"""1.8.1: тип схемы виден в списке и не требует открытия диаграммы."""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient

FIXTURES = Path(__file__).parent / "fixtures" / "bpmn"


@pytest.mark.asyncio
async def test_process_type_is_default(db_client: AsyncClient) -> None:
    created = await db_client.post("/api/v1/diagrams", json={"title": "Процесс"})
    assert created.status_code == 201
    body = created.json()
    assert body["diagram_type"] == "process"

    listed = await db_client.get("/api/v1/diagrams")
    assert listed.status_code == 200
    assert listed.json()["items"][0]["diagram_type"] == "process"


@pytest.mark.asyncio
async def test_choreography_type_comes_from_xml(db_client: AsyncClient) -> None:
    xml = (FIXTURES / "choreography.bpmn").read_text(encoding="utf-8")
    created = await db_client.post(
        "/api/v1/diagrams",
        json={"title": "Хореография", "bpmn_xml": xml},
    )
    assert created.status_code == 201
    body = created.json()
    assert body["diagram_type"] == "choreography"

    listed = await db_client.get("/api/v1/diagrams")
    assert listed.status_code == 200
    items = listed.json()["items"]
    assert [item["diagram_type"] for item in items] == ["choreography"]
