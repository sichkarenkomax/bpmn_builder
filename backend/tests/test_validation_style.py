"""Правила хорошего тона BPMN — спринт 2.5, задача 2.5.1."""

from __future__ import annotations

from pathlib import Path

from app.bpmn import parse_and_validate_bpmn
from app.bpmn.model import (
    Artifact,
    ArtifactType,
    Bounds,
    BpmnDocument,
    Flow,
    FlowType,
    Lane,
    Node,
    NodeType,
    Process,
    Waypoint,
)
from app.schemas.validation import ValidationReport
from app.validation import build_engine
from app.validation.config import parse_rule_config


def _flow(
    flow_id: str,
    source: str,
    target: str,
    *,
    waypoints: list[tuple[float, float]] | None = None,
) -> Flow:
    return Flow(
        id=flow_id,
        type=FlowType.SEQUENCE,
        source_ref=source,
        target_ref=target,
        waypoints=[Waypoint(x=x, y=y) for x, y in waypoints or []],
    )


def _bounds(x: float, y: float, width: float = 100, height: float = 80) -> Bounds:
    return Bounds(x=x, y=y, width=width, height=height)


def clean_document() -> BpmnDocument:
    return BpmnDocument(
        id="Definitions_Clean",
        processes=[
            Process(
                id="Process_Clean",
                name="Обработка заявки",
                lanes=[Lane(id="Lane_1", name="Менеджер", flow_node_refs=["Start", "Task"])],
                nodes=[
                    Node(
                        id="Start",
                        type=NodeType.START_EVENT,
                        name="Заявка",
                        bounds=_bounds(60, 60, 36, 36),
                    ),
                    Node(
                        id="Task",
                        type=NodeType.USER_TASK,
                        name="Проверить заявку",
                        bounds=_bounds(160, 40),
                    ),
                    Node(
                        id="End",
                        type=NodeType.END_EVENT,
                        name="Готово",
                        bounds=_bounds(320, 60, 36, 36),
                    ),
                ],
                flows=[
                    _flow("F1", "Start", "Task", waypoints=[(96, 78), (160, 78)]),
                    _flow("F2", "Task", "End", waypoints=[(260, 78), (320, 78)]),
                ],
            )
        ],
    )


def style_codes(report: ValidationReport) -> set[str]:
    return {item.rule_id for item in report.findings}


def run_style(document: BpmnDocument) -> ValidationReport:
    engine = build_engine(parse_rule_config({}), categories=frozenset({"style"}))
    return engine.validate(document)


def test_clean_reference_diagram_has_no_style_findings() -> None:
    report = run_style(clean_document())

    assert report.findings == []
    assert report.valid is True


def test_multiple_start_and_end_events_are_recommendations() -> None:
    document = clean_document()
    process = document.processes[0]
    process.nodes.append(Node(id="Start_2", type=NodeType.START_EVENT, name="Второй старт"))
    process.nodes.append(Node(id="End_2", type=NodeType.END_EVENT, name="Второй финиш"))

    report = run_style(document)

    assert {"BPMN-STYLE-001", "BPMN-STYLE-002"} <= style_codes(report)
    assert all(item.severity == "info" for item in report.findings)
    assert report.valid is True


def test_unbalanced_start_and_end_events() -> None:
    document = clean_document()
    document.processes[0].nodes.append(Node(id="Start_2", type=NodeType.START_EVENT, name="Второй"))

    report = run_style(document)

    assert "BPMN-STYLE-008" in style_codes(report)


def test_task_names_should_be_verbs() -> None:
    document = clean_document()
    document.processes[0].nodes.extend(
        [
            Node(id="Task_Noun", type=NodeType.USER_TASK, name="Проверка заявки"),
            Node(id="Task_Empty", type=NodeType.USER_TASK, name=None),
        ]
    )

    report = run_style(document)

    findings = [item for item in report.findings if item.rule_id == "BPMN-STYLE-003"]
    assert {item.element_id for item in findings} == {"Task_Noun", "Task_Empty"}


def test_tasks_without_flows_and_idle_gateway() -> None:
    process = Process(
        id="Process",
        nodes=[
            Node(id="Task", type=NodeType.TASK, name="Проверить"),
            Node(id="Gateway", type=NodeType.EXCLUSIVE_GATEWAY, name="Развилка"),
        ],
    )

    report = run_style(BpmnDocument(id="Definitions", processes=[process]))

    codes = style_codes(report)
    assert {"BPMN-STYLE-004", "BPMN-STYLE-005", "BPMN-STYLE-006"} <= codes


def test_lane_without_name_is_reported() -> None:
    document = clean_document()
    document.processes[0].lanes = [Lane(id="Lane_2", name=None, flow_node_refs=["Task"])]

    report = run_style(document)

    assert "BPMN-STYLE-007" in style_codes(report)


def test_overlapping_nodes_and_crossing_flows() -> None:
    process = Process(
        id="Process",
        nodes=[
            Node(id="A", type=NodeType.TASK, name="Проверить", bounds=_bounds(10, 10)),
            Node(id="B", type=NodeType.TASK, name="Согласовать", bounds=_bounds(40, 30)),
            Node(id="C", type=NodeType.TASK, name="Отправить", bounds=_bounds(300, 10)),
        ],
        flows=[
            _flow("F1", "Start", "A", waypoints=[(0, 0), (100, 100)]),
            _flow("F2", "B", "C", waypoints=[(0, 100), (100, 0)]),
        ],
    )

    report = run_style(BpmnDocument(id="Definitions", processes=[process]))

    codes = style_codes(report)
    assert "BPMN-STYLE-009" in codes
    assert "BPMN-STYLE-010" in codes


def test_annotation_is_not_validated() -> None:
    # Заметка — самостоятельный блок, а не комментарий нотации: без ассоциации
    # она не должна давать находок.
    document = clean_document()
    document.processes[0].artifacts.append(
        Artifact(id="Annotation_1", type=ArtifactType.TEXT_ANNOTATION, text="Пояснение")
    )

    report = run_style(document)

    assert not any(item.rule_id.startswith("BPMN-STYLE-") for item in report.findings)


def test_style_set_can_be_switched_off_entirely() -> None:
    document = clean_document()
    document.processes[0].nodes.append(Node(id="Task_Noun", type=NodeType.TASK, name="Проверка"))

    report = build_engine(parse_rule_config({"style": {"enabled": False}})).validate(document)

    assert not any(item.rule_id.startswith("BPMN-STYLE-") for item in report.findings)


def test_style_group_can_be_switched_off() -> None:
    config = parse_rule_config({"style": {"groups": {"layout": False}}})
    process = Process(
        id="Process",
        nodes=[
            Node(id="A", type=NodeType.TASK, name="Проверить", bounds=_bounds(10, 10)),
            Node(id="B", type=NodeType.TASK, name="Согласовать", bounds=_bounds(20, 20)),
        ],
    )

    report = build_engine(config).validate(BpmnDocument(id="Definitions", processes=[process]))

    assert "BPMN-STYLE-009" not in style_codes(report)


def test_unknown_style_group_is_config_warning() -> None:
    config = parse_rule_config({"style": {"groups": {"magic": False}}})

    assert any("неизвестная группа" in item for item in config.errors)


FIXTURES = Path(__file__).parent / "fixtures" / "bpmn"


def _fixture(name: str) -> BpmnDocument:
    document, _ = parse_and_validate_bpmn((FIXTURES / name).read_text(encoding="utf-8"))
    return document


def test_reference_fixture_has_zero_style_findings() -> None:
    report = run_style(_fixture("style-clean.bpmn"))

    assert report.findings == [], [item.rule_id for item in report.findings]


def test_findings_fixture_returns_every_expected_code() -> None:
    report = run_style(_fixture("style-findings.bpmn"))

    assert style_codes(report) == {f"BPMN-STYLE-{index:03d}" for index in range(1, 11)}


def test_strict_mode_turns_recommendations_into_warnings() -> None:
    document = clean_document()
    document.processes[0].nodes.append(Node(id="Task_Noun", type=NodeType.TASK, name="Проверка"))

    engine = build_engine(
        parse_rule_config({"style": {"strict": True}}), categories=frozenset({"style"})
    )
    report = engine.validate(document)

    style = [item for item in report.findings if item.rule_id.startswith("BPMN-STYLE-")]
    assert style
    assert all(item.severity == "warning" for item in style)
    assert report.valid is True
