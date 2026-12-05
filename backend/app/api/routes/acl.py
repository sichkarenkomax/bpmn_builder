"""Выдача прав на диаграмму: только владелец (4.1)."""

from __future__ import annotations

from app.api.deps import get_session, owner_access
from app.core.acl import Principal
from app.core.live import live_hub
from app.db.models import Diagram, DiagramAcl, Notification, User
from app.schemas.acl import AclEntryRead, AclGrant
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(
    prefix="/diagrams/{diagram_id}/acl",
    tags=["acl"],
    dependencies=[Depends(owner_access)],
)


async def _entries(session: AsyncSession, diagram_id: str) -> list[AclEntryRead]:
    rows = await session.execute(
        select(DiagramAcl, User)
        .join(User, User.id == DiagramAcl.user_id, isouter=True)
        .where(DiagramAcl.diagram_id == diagram_id)
        .order_by(DiagramAcl.role, User.email)
    )
    return [
        AclEntryRead(
            user_id=acl.user_id,
            email=user.email if user is not None else None,
            display_name=user.display_name if user is not None else None,
            role=acl.role,
        )
        for acl, user in rows.all()
    ]


@router.get("", response_model=list[AclEntryRead])
async def list_acl(
    diagram_id: str, session: AsyncSession = Depends(get_session)
) -> list[AclEntryRead]:
    return await _entries(session, diagram_id)


@router.put("", response_model=list[AclEntryRead])
async def grant_access(
    diagram_id: str,
    payload: AclGrant,
    session: AsyncSession = Depends(get_session),
) -> list[AclEntryRead]:
    """Выдаёт или меняет роль по email; владельца менять нельзя."""
    diagram = await session.get(Diagram, diagram_id)
    if diagram is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="диаграмма не найдена")
    if payload.user_id:
        user = await session.get(User, payload.user_id)
    elif payload.email:
        user = await session.scalar(select(User).where(User.email == payload.email.strip().lower()))
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "UserRequired", "message": "выберите пользователя"},
        )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "UserNotFound", "message": "пользователь не найден"},
        )
    if diagram.owner_id == user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "OwnerRole", "message": "владелец не меняется через ACL"},
        )
    entry = await session.scalar(
        select(DiagramAcl).where(
            DiagramAcl.diagram_id == diagram_id,
            DiagramAcl.user_id == user.id,
        )
    )
    if entry is None:
        entry = DiagramAcl(diagram_id=diagram_id, user_id=user.id, role=payload.role)
        session.add(entry)
    else:
        entry.role = payload.role
    await session.commit()
    return await _entries(session, diagram_id)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_access(
    diagram_id: str,
    user_id: str,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(owner_access),
) -> Response:
    diagram = await session.get(Diagram, diagram_id)
    if diagram is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="диаграмма не найдена")
    if user_id in {diagram.owner_id, principal.id}:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "OwnerRole", "message": "нельзя отозвать доступ владельца"},
        )
    entry = await session.scalar(
        select(DiagramAcl).where(DiagramAcl.diagram_id == diagram_id, DiagramAcl.user_id == user_id)
    )
    if entry is not None:
        await session.delete(entry)
        # Отзыв доступа закрывает и уведомления по этой схеме: иначе текст
        # комментариев остался бы виден в чужом списке уведомлений.
        for notification in await session.scalars(
            select(Notification).where(
                Notification.diagram_id == diagram_id,
                Notification.user_id == user_id,
            )
        ):
            await session.delete(notification)
        await session.commit()
        live_hub.publish_user(user_id, {"type": "notification"})
    return Response(status_code=status.HTTP_204_NO_CONTENT)


__all__ = ["router"]
