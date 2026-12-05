"""Реестр нотаций: встроенные и от включённых модулей (5.6.1)."""

from __future__ import annotations

from app.core.notations import all_notations
from app.schemas.notation import NotationRead
from fastapi import APIRouter, Request

router = APIRouter(tags=["notations"])


@router.get("/notations", response_model=list[NotationRead], summary="Доступные нотации")
async def list_notations(request: Request) -> list[NotationRead]:
    modules = getattr(request.app.state, "modules", ())
    return [
        NotationRead(
            name=spec.name,
            title=spec.title,
            diagram_type=spec.diagram_type,
            description=spec.description,
            icon=spec.icon,
            builtin=spec.builtin,
        )
        for spec in all_notations(modules)
    ]


__all__ = ["router"]
