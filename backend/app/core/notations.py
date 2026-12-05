"""Реестр нотаций (5.6.1).

Нотация описывает не только подпись в списке, но и пустой документ, который
создаётся по выбору пользователя, и правило определения типа сохранённой
схемы. Модуль добавляет нотацию через `ModuleSpec.notations`, не меняя ядро.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass

from app.bpmn.model import BpmnDocument
from app.bpmn.serialize import create_empty_choreography, create_empty_document

__all__ = [
    "NotationSpec",
    "all_notations",
    "builtin_notations",
    "detect_notation",
    "notation_by_name",
]


@dataclass(frozen=True)
class NotationSpec:
    name: str
    title: str
    diagram_type: str
    description: str
    icon: str
    create_document: Callable[[str], BpmnDocument]
    detect: Callable[[BpmnDocument], bool]
    builtin: bool = False


def _is_process(document: BpmnDocument) -> bool:
    return not document.choreographies


def _is_choreography(document: BpmnDocument) -> bool:
    return bool(document.choreographies)


PROCESS_NOTATION = NotationSpec(
    name="process",
    title="Процесс",
    diagram_type="process",
    description="Последовательность задач, событий и шлюзов внутри организации",
    icon="process",
    create_document=create_empty_document,
    detect=_is_process,
    builtin=True,
)

CHOREOGRAPHY_NOTATION = NotationSpec(
    name="choreography",
    title="Хореография",
    diagram_type="choreography",
    description="Обмен сообщениями между участниками: у каждой задачи две дорожки",
    icon="choreography",
    create_document=create_empty_choreography,
    detect=_is_choreography,
    builtin=True,
)


def builtin_notations() -> tuple[NotationSpec, ...]:
    return (PROCESS_NOTATION, CHOREOGRAPHY_NOTATION)


def all_notations(modules: Iterable[object] = ()) -> tuple[NotationSpec, ...]:
    """Встроенные нотации + нотации включённых модулей (без дублей имён)."""
    result = list(builtin_notations())
    seen = {spec.name for spec in result}
    for module in modules:
        for spec in getattr(module, "notations", ()) or ():
            if spec.name in seen:
                continue
            result.append(spec)
            seen.add(spec.name)
    return tuple(result)


def notation_by_name(name: str | None, modules: Iterable[object] = ()) -> NotationSpec | None:
    if not name:
        return None
    return next((spec for spec in all_notations(modules) if spec.name == name), None)


def detect_notation(document: BpmnDocument, modules: Iterable[object] = ()) -> NotationSpec:
    """Первый подходящий детектор; process — безопасный запасной вариант."""
    specs = all_notations(modules)
    for spec in specs:
        if spec.name != "process" and spec.detect(document):
            return spec
    return specs[0]
