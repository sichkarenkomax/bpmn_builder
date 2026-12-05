"""Единый центр уведомлений: комментарии (4.5) и события модулей (5.5.4)."""

from __future__ import annotations

from datetime import UTC, datetime

from app.api.deps import get_current_user, get_session
from app.core.acl import Principal
from app.db.models import Comment, Diagram, Notification, User
from app.schemas.notification import (
    NotificationPage,
    NotificationPatch,
    NotificationRead,
    NotificationReadAll,
)
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/notifications", tags=["notifications"])


def _as_read(
    notification: Notification,
    comment: Comment | None,
    diagram: Diagram | None,
    author: User | None,
) -> NotificationRead:
    module_body = notification.body or ""
    return NotificationRead(
        id=notification.id,
        kind=notification.kind,
        diagram_id=notification.diagram_id,
        diagram_title=diagram.title if diagram is not None else None,
        comment_id=notification.comment_id,
        element_id=comment.element_id if comment is not None else None,
        author_id=comment.author_id if comment is not None else None,
        author_name=author.display_name if author is not None else None,
        module=notification.module,
        object_type=notification.object_type,
        object_id=notification.object_id,
        title=notification.title,
        url=notification.url,
        body=comment.body if comment is not None else module_body,
        created_at=notification.created_at,
        read_at=notification.read_at,
    )


@router.get("", response_model=NotificationPage)
async def list_notifications(
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
    unread_only: bool = Query(default=False, alias="unread_only"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> NotificationPage:
    conditions = [Notification.user_id == principal.id]
    if unread_only:
        conditions.append(Notification.read_at.is_(None))

    total = await session.scalar(select(func.count()).select_from(Notification).where(*conditions))
    unread = await session.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == principal.id, Notification.read_at.is_(None))
    )
    rows = (
        await session.execute(
            select(Notification, Comment, Diagram, User)
            .outerjoin(Comment, Comment.id == Notification.comment_id)
            .outerjoin(Diagram, Diagram.id == Notification.diagram_id)
            .outerjoin(User, User.id == Comment.author_id)
            .where(*conditions)
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(limit)
            .offset(offset)
        )
    ).all()
    return NotificationPage(
        items=[_as_read(*row) for row in rows],
        total=total or 0,
        unread=unread or 0,
        limit=limit,
        offset=offset,
    )


@router.patch("/{notification_id}", status_code=status.HTTP_204_NO_CONTENT)
async def update_notification(
    notification_id: str,
    payload: NotificationPatch,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> Response:
    notification = await session.get(Notification, notification_id)
    if notification is None or notification.user_id != principal.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="уведомление не найдено")
    notification.read_at = datetime.now(UTC) if payload.read else None
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/read-all", response_model=NotificationReadAll)
async def read_all_notifications(
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> NotificationReadAll:
    rows = list(
        await session.scalars(
            select(Notification).where(
                Notification.user_id == principal.id,
                Notification.read_at.is_(None),
            )
        )
    )
    now = datetime.now(UTC)
    for notification in rows:
        notification.read_at = now
    await session.commit()
    return NotificationReadAll(updated=len(rows))


__all__ = ["router"]
