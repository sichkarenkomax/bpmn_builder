"""Хореография: разбор, round-trip, валидация и симуляция (1.6.3)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from app.bpmn import parse_bpmn, serialize_bpmn, validate_bpmn_xsd
from app.bpmn.model import NodeType
from app.bpmn.normalize import normalize
from httpx import AsyncClient

API = "/api/v1"
FIXTURES = Path(__file__).parent / "fixtures" / "bpmn"


def choreography_xml() -> str:
    return (FIXTURES / "choreography.bpmn").read_text(encoding="utf-8")


def test_choreography_is_parsed_with_participants_and_flows() -> None:
    document = parse_bpmn(choreography_xml())

    assert document.processes == []
    assert len(document.choreographies) == 1
    choreography = document.choreographies[0]
    assert choreography.id == "Choreography_1"
    assert choreography.name == "Заказ товара"
    assert [participant.name for participant in choreography.participants] == [
        "Покупатель",
        "Поставщик",
    ]
    # В хореографии живут не только активности: события и шлюзы тоже допустимы.
    assert [node.type for node in choreography.nodes] == [
        NodeType.START_EVENT,
        NodeType.CHOREOGRAPHY_TASK,
        NodeType.EXCLUSIVE_GATEWAY,
        NodeType.CHOREOGRAPHY_TASK,
        NodeType.END_EVENT,
    ]
    first = choreography.nodes[1]
    assert first is not None
    assert first.participant_refs == ["Participant_1", "Participant_2"]
    assert first.initiating_participant_ref == "Participant_1"
    assert first.message_flow_refs == ["MessageFlow_1"]
    assert first.bounds is not None
    assert first.bounds.width == 160
    assert [message.name for message in document.messages] == ["Заказ", "Подтверждение"]
    assert [flow.id for flow in choreography.message_flows] == [
        "MessageFlow_1",
        "MessageFlow_2",
    ]
    assert choreography.message_flows[0].message_ref == "Message_1"
    assert [flow.id for flow in choreography.flows] == [
        "Flow_0",
        "Flow_1",
        "Flow_2",
        "Flow_3",
    ]


def test_choreography_source_is_returned_byte_for_byte() -> None:
    xml = choreography_xml()

    assert serialize_bpmn(parse_bpmn(xml)) == xml


def test_choreography_detached_roundtrip_keeps_geometry_and_participants() -> None:
    document = parse_bpmn(choreography_xml())
    xml = serialize_bpmn(document.detached())

    validate_bpmn_xsd(xml)
    reparsed = parse_bpmn(xml)

    assert normalize(reparsed) == normalize(document)


async def test_validation_does_not_report_choreography_as_broken_process(
    db_client: AsyncClient,
) -> None:
    created = await db_client.post(
        f"{API}/diagrams",
        json={"title": "Хореография", "bpmn_xml": choreography_xml()},
    )
    assert created.status_code == 201, created.text
    diagram: dict[str, Any] = created.json()

    response = await db_client.post(f"{API}/diagrams/{diagram['id']}/validate")

    assert response.status_code == 200, response.text
    report = response.json()
    assert report["summary"]["errors"] == 0
    assert report["findings"] == []


async def test_simulation_explains_choreography_is_not_executable(
    db_client: AsyncClient,
) -> None:
    created = await db_client.post(
        f"{API}/diagrams",
        json={"title": "Хореография", "bpmn_xml": choreography_xml()},
    )
    assert created.status_code == 201, created.text
    diagram: dict[str, Any] = created.json()

    response = await db_client.post(f"{API}/diagrams/{diagram['id']}/simulate", json={})

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["code"] == "ChoreographyNotExecutable"
    assert "хореография" in detail["message"]
