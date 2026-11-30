"""Роли доступа к диаграмме: owner > editor > commenter > viewer (4.1)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Diagram, DiagramAcl

Role = Literal["viewer", "commenter", "editor", "owner"]

ROLES: tuple[Role, ...] = ("viewer", "commenter", "editor", "owner")
_RANK: dict[Role, int] = {role: index for index, role in enumerate(ROLES)}


@dataclass(frozen=True)
class Principal:
    """Текущий пользователь запроса.

    `anonymous` включается только в локальном/тестовом окружении: без входа
    в систему приложение работает как однопользовательское (см. настройки).
    """

    id: str
    email: str | None
    display_name: str
    is_admin: bool = False
    is_anonymous: bool = False


def role_allows(actual: Role | None, minimum: Role) -> bool:
    return actual is not None and _RANK[actual] >= _RANK[minimum]


def ensure_role(actual: Role | None, minimum: Role) -> None:
    if not role_allows(actual, minimum):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "Forbidden",
                "message": f"нужна роль не ниже {minimum}",
                "required": minimum,
                "actual": actual,
            },
        )


async def diagram_role(
    session: AsyncSession, diagram: Diagram, principal: Principal
) -> Role | None:
    """Роль пользователя на диаграмме; `None` — доступа нет.

    Локальный анонимный режим — администратор: старые диаграммы без `owner_id`
    остаются доступны, а при первом сохранении владелец проставляется.
    """
    if principal.is_admin:
        return "owner"
    if diagram.owner_id == principal.id:
        return "owner"
    acl = await session.scalar(
        select(DiagramAcl).where(
            DiagramAcl.diagram_id == diagram.id,
            DiagramAcl.user_id == principal.id,
        )
    )
    if acl is None or acl.role not in _RANK:
        return None
    return acl.role


async def ensure_diagram_access(
    session: AsyncSession,
    diagram: Diagram,
    principal: Principal,
    minimum: Role,
) -> Role:
    role = await diagram_role(session, diagram, principal)
    ensure_role(role, minimum)
    assert role is not None  # для mypy: ensure_role уже бросил бы исключение
    return role


__all__ = [
    "ROLES",
    "Principal",
    "Role",
    "diagram_role",
    "ensure_diagram_access",
    "ensure_role",
    "role_allows",
]
