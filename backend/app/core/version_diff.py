"""Сравнение версий BPMN XML для истории (4.7).

Версия — полный XML, поэтому «что изменилось» считается по элементам с `id`:
так правка подписи, удаление задачи и перенос фигуры видны отдельно, без
построчного diff, который шумит из-за перестановки атрибутов и отступов.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from lxml import etree

#: Больше изменений в один ответ не отдаём: панель истории показывает сводку,
#: а не пытается отрисовать гигантский diff.
MAX_CHANGES = 500


@dataclass(frozen=True)
class FieldChange:
    field: str
    before: str | None
    after: str | None


@dataclass
class ElementChange:
    id: str
    type: str
    name: str | None
    fields: list[FieldChange] = field(default_factory=list)


@dataclass(frozen=True)
class ElementSnapshot:
    id: str
    type: str
    name: str | None
    fields: dict[str, str]


@dataclass
class VersionDiff:
    base_id: str
    target_id: str
    added: list[ElementChange]
    removed: list[ElementChange]
    changed: list[ElementChange]
    truncated: bool = False


def _local(name: str) -> str:
    return name.rsplit("}", 1)[-1]


def _tag(node: etree._Element) -> str:
    qname = etree.QName(node)
    return f"{node.prefix}:{qname.localname}" if node.prefix else qname.localname


def _attribute_name(name: str) -> str:
    return _local(name)


def _fields(node: etree._Element, prefix: str = "") -> dict[str, str]:
    """Поля элемента и вложенных узлов без `id` (например, координат Bounds)."""
    result: dict[str, str] = {}
    for name, value in node.attrib.items():
        key = _attribute_name(str(name))
        if key == "xmlns" or key.startswith("xmlns:"):
            continue
        result[f"{prefix}@{key}"] = str(value)
    text = (node.text or "").strip()
    if text and len(node) == 0:
        result[f"{prefix}#text"] = text
    for child in node:
        if isinstance(child.tag, str):
            child_prefix = f"{prefix}{_tag(child)}/"
            result.update(_fields(child, child_prefix))
    return result


def _collect(xml: str) -> dict[str, ElementSnapshot]:
    root = etree.fromstring(xml.encode("utf-8"))
    result: dict[str, ElementSnapshot] = {}

    def walk(node: etree._Element) -> None:
        element_id = node.get("id")
        if element_id:
            result[element_id] = ElementSnapshot(
                id=element_id,
                type=_tag(node),
                name=node.get("name"),
                fields=_fields(node),
            )
        for child in node:
            if isinstance(child.tag, str):
                walk(child)

    walk(root)
    return result


def _changes(values: dict[str, ElementSnapshot], limit: int) -> list[ElementChange]:
    return [
        ElementChange(id=item.id, type=item.type, name=item.name)
        for item in list(values.values())[:limit]
    ]


def diff_versions(base_xml: str, target_xml: str, *, base_id: str, target_id: str) -> VersionDiff:
    base = _collect(base_xml)
    target = _collect(target_xml)

    added_ids = [key for key in target if key not in base]
    removed_ids = [key for key in base if key not in target]
    changed: list[ElementChange] = []
    for key, after in target.items():
        before = base.get(key)
        if before is None:
            continue
        names = sorted(set(before.fields) | set(after.fields))
        fields = [
            FieldChange(field=name, before=before.fields.get(name), after=after.fields.get(name))
            for name in names
            if before.fields.get(name) != after.fields.get(name)
        ]
        if fields:
            changed.append(
                ElementChange(id=after.id, type=after.type, name=after.name, fields=fields)
            )

    total = len(added_ids) + len(removed_ids) + len(changed)
    return VersionDiff(
        base_id=base_id,
        target_id=target_id,
        added=_changes({key: target[key] for key in added_ids}, MAX_CHANGES),
        removed=_changes({key: base[key] for key in removed_ids}, MAX_CHANGES),
        changed=changed[:MAX_CHANGES],
        truncated=total > MAX_CHANGES,
    )


__all__ = ["ElementChange", "FieldChange", "VersionDiff", "diff_versions"]
