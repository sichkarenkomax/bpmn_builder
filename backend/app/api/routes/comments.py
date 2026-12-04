"""Комментарии-аннотации на холсте (1.3.8, 4.5–4.6).

Поток обсуждения плоский, как в таблице `comment` из ADR-003: каждый
комментарий — сообщение в ветке элемента. Resolve ставит `resolved_at`,
повторный resolve идемпотентен. Ветки поддерживают пагинацию и фильтры,
подписку и уведомления об упоминаниях (`@email`) и ответах.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime

from app.api.deps import (
    commenter_access,
    get_current_user,
    get_session,
    viewer_access,
)
from app.core.acl import Principal
from app.core.events import COMMENT_CREATED
from app.core.events import publish as publish_event
from app.core.live import live_hub
from app.db.models import (
    Comment,
    CommentSubscription,
    Diagram,
    DiagramAcl,
    Notification,
    User,
)
from app.schemas.comment import (
    CommentCreate,
    CommentPage,
    CommentRead,
    CommentStatus,
    CommentSubscriptionRead,
    CommentSubscriptionUpdate,
    CommentUpdate,
)
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/diagrams/{diagram_id}/comments", tags=["comments"])
subscriptions_router = APIRouter(
    prefix="/diagrams/{diagram_id}/comment-subscription",
    tags=["comments"],
)

#: Упоминание — email после `@`. Email однозначен даже при одинаковых именах.
_MENTION_RE = re.compile(r"(?<![\w.@])@([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})(?![\w.@-])")


async def _load_diagram(session: AsyncSession, diagram_id: str) -> Diagram:
    diagram = await session.get(Diagram, diagram_id)
    if diagram is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="диаграмма не найдена")
    return diagram


async def _load_comment(session: AsyncSession, diagram_id: str, comment_id: str) -> Comment:
    comment = await session.get(Comment, comment_id)
    if comment is None or comment.diagram_id != diagram_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="комментарий не найден")
    return comment


def _ensure_can_modify(comment: Comment, diagram: Diagram, principal: Principal) -> None:
    """Менять текст и удалять комментарий может только автор или владелец.

    Администратор в ACL получает роль owner, поэтому проверяем его наравне
    с владельцем. Resolve доступен любому commenter: это состояние ветки,
    а не чужой текст.
    """
    if principal.is_admin or principal.id == diagram.owner_id or principal.id == comment.author_id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={
            "code": "Forbidden",
            "message": "менять комментарий может только автор или владелец диаграммы",
        },
    )


def _thread_key(element_id: str | None) -> str:
    return (element_id or "").strip()


def _mentioned_emails(body: str) -> set[str]:
    return {match.group(1).lower() for match in _MENTION_RE.finditer(body)}


async def _users_with_access(
    session: AsyncSession, diagram: Diagram, users: list[User]
) -> list[User]:
    """Оставляет только активных пользователей, которым доступна схема.

    Иначе упоминание в комментарии раскрыло бы текст человеку без ACL.
    """
    if not users:
        return []
    user_ids = [user.id for user in users]
    acl_ids = set(
        await session.scalars(
            select(DiagramAcl.user_id).where(
                DiagramAcl.diagram_id == diagram.id,
                DiagramAcl.user_id.in_(user_ids),
            )
        )
    )
    return [
        user
        for user in users
        if user.is_active and (user.is_admin or diagram.owner_id == user.id or user.id in acl_ids)
    ]


async def _add_notification(
    session: AsyncSession,
    *,
    user_id: str,
    diagram_id: str,
    comment_id: str,
    kind: str,
    author_id: str | None,
) -> bool:
    exists = await session.scalar(
        select(Notification.id).where(
            Notification.user_id == user_id,
            Notification.comment_id == comment_id,
            Notification.kind == kind,
        )
    )
    if exists is not None:
        return False
    session.add(
        Notification(
            user_id=user_id,
            diagram_id=diagram_id,
            comment_id=comment_id,
            kind=kind,
            author_id=author_id,
        )
    )
    return True


async def _notify_mentions(
    session: AsyncSession,
    *,
    diagram: Diagram,
    comment: Comment,
    author_id: str | None,
) -> set[str]:
    emails = _mentioned_emails(comment.body)
    if not emails:
        return set()
    users = list(
        await session.scalars(
            select(User).where(
                func.lower(User.email).in_(emails),
                User.is_active.is_(True),
            )
        )
    )
    notified: set[str] = set()
    for user in await _users_with_access(session, diagram, users):
        if user.id == author_id:
            continue
        if await _add_notification(
            session,
            user_id=user.id,
            diagram_id=diagram.id,
            comment_id=comment.id,
            kind="mention",
            author_id=author_id,
        ):
            notified.add(user.id)
    return notified


async def _notify_subscribers(
    session: AsyncSession,
    *,
    diagram: Diagram,
    comment: Comment,
    author_id: str | None,
    mentioned_ids: set[str],
) -> set[str]:
    subscriber_ids = set(
        await session.scalars(
            select(CommentSubscription.user_id).where(
                CommentSubscription.diagram_id == diagram.id,
                CommentSubscription.element_id == _thread_key(comment.element_id),
            )
        )
    )
    subscriber_ids -= {author_id, *mentioned_ids, None}
    if not subscriber_ids:
        return set()
    users = list(
        await session.scalars(
            select(User).where(
                User.id.in_(subscriber_ids),
                User.is_active.is_(True),
            )
        )
    )
    notified: set[str] = set()
    for user in await _users_with_access(session, diagram, users):
        if await _add_notification(
            session,
            user_id=user.id,
            diagram_id=diagram.id,
            comment_id=comment.id,
            kind="comment",
            author_id=author_id,
        ):
            notified.add(user.id)
    return notified


async def _subscribe(session: AsyncSession, diagram_id: str, element_id: str, user_id: str) -> None:
    exists = await session.scalar(
        select(CommentSubscription.id).where(
            CommentSubscription.diagram_id == diagram_id,
            CommentSubscription.element_id == element_id,
            CommentSubscription.user_id == user_id,
        )
    )
    if exists is None:
        session.add(
            CommentSubscription(
                diagram_id=diagram_id,
                element_id=element_id,
                user_id=user_id,
            )
        )


@router.get("", response_model=CommentPage, dependencies=[Depends(viewer_access)])
async def list_comments(
    diagram_id: str,
    session: AsyncSession = Depends(get_session),
    element_id: str | None = Query(default=None, max_length=255),
    status_filter: CommentStatus = Query(default="all", alias="status"),
    author_id: str | None = Query(default=None, max_length=64),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> CommentPage:
    await _load_diagram(session, diagram_id)
    conditions = [Comment.diagram_id == diagram_id]
    if element_id is not None:
        conditions.append(Comment.element_id == element_id)
    if status_filter == "open":
        conditions.append(Comment.resolved_at.is_(None))
    elif status_filter == "resolved":
        conditions.append(Comment.resolved_at.is_not(None))
    if author_id is not None:
        conditions.append(Comment.author_id == author_id)

    total = await session.scalar(select(func.count()).select_from(Comment).where(*conditions))
    rows = await session.scalars(
        select(Comment)
        .where(*conditions)
        .order_by(Comment.created_at, Comment.id)
        .limit(limit)
        .offset(offset)
    )
    return CommentPage(
        items=[CommentRead.model_validate(item) for item in rows],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.post(
    "",
    response_model=CommentRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(commenter_access)],
)
async def create_comment(
    diagram_id: str,
    payload: CommentCreate,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> Comment:
    diagram = await _load_diagram(session, diagram_id)
    body = payload.body.strip()
    if not body:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="пустой комментарий")
    comment = Comment(
        diagram_id=diagram_id,
        element_id=payload.element_id,
        body=body,
        author_id=principal.id,
    )
    session.add(comment)
    await session.flush()

    thread = _thread_key(comment.element_id)
    await _subscribe(session, diagram_id, thread, principal.id)
    emails = _mentioned_emails(comment.body)
    mentioned_users = (
        list(
            await session.scalars(
                select(User).where(
                    func.lower(User.email).in_(emails),
                    User.is_active.is_(True),
                )
            )
        )
        if emails
        else []
    )
    mentioned_ids = {
        user.id for user in await _users_with_access(session, diagram, mentioned_users)
    }
    notified = await _notify_mentions(
        session, diagram=diagram, comment=comment, author_id=principal.id
    )
    notified |= await _notify_subscribers(
        session,
        diagram=diagram,
        comment=comment,
        author_id=principal.id,
        mentioned_ids=mentioned_ids,
    )
    await session.commit()
    await session.refresh(comment)
    live_hub.publish_diagram(
        diagram_id,
        {
            "type": "comment",
            "action": "created",
            "comment_id": comment.id,
            "element_id": comment.element_id,
            "author_id": comment.author_id,
        },
    )
    for user_id in notified:
        live_hub.publish_user(user_id, {"type": "notification"})
    await publish_event(
        COMMENT_CREATED,
        {
            "diagram_id": diagram_id,
            "comment_id": comment.id,
            "element_id": comment.element_id,
            "author_id": comment.author_id,
            "mentioned_user_ids": sorted(mentioned_ids),
        },
    )
    return comment


@router.patch(
    "/{comment_id}",
    response_model=CommentRead,
    dependencies=[Depends(commenter_access)],
)
async def update_comment(
    diagram_id: str,
    comment_id: str,
    payload: CommentUpdate,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> Comment:
    comment = await _load_comment(session, diagram_id, comment_id)
    if "body" in payload.model_fields_set and payload.body is not None:
        diagram = await _load_diagram(session, diagram_id)
        _ensure_can_modify(comment, diagram, principal)
        body = payload.body.strip()
        if not body:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="пустой комментарий"
            )
        comment.body = body
        notified = await _notify_mentions(
            session, diagram=diagram, comment=comment, author_id=principal.id
        )
    else:
        notified = set()
    if payload.resolved is not None:
        comment.resolved_at = datetime.now(UTC) if payload.resolved else None
    await session.commit()
    await session.refresh(comment)
    live_hub.publish_diagram(
        diagram_id,
        {
            "type": "comment",
            "action": "updated",
            "comment_id": comment.id,
            "element_id": comment.element_id,
        },
    )
    for user_id in notified:
        live_hub.publish_user(user_id, {"type": "notification"})
    return comment


@router.delete(
    "/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(commenter_access)],
)
async def delete_comment(
    diagram_id: str,
    comment_id: str,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> Response:
    comment = await _load_comment(session, diagram_id, comment_id)
    diagram = await _load_diagram(session, diagram_id)
    _ensure_can_modify(comment, diagram, principal)
    recipients = set(
        await session.scalars(
            select(Notification.user_id).where(Notification.comment_id == comment.id)
        )
    )
    element_id = comment.element_id
    await session.delete(comment)
    await session.commit()
    live_hub.publish_diagram(
        diagram_id,
        {
            "type": "comment",
            "action": "deleted",
            "comment_id": comment_id,
            "element_id": element_id,
        },
    )
    for user_id in recipients:
        live_hub.publish_user(user_id, {"type": "notification"})
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@subscriptions_router.get(
    "",
    response_model=CommentSubscriptionRead,
    dependencies=[Depends(viewer_access)],
)
async def get_subscription(
    diagram_id: str,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
    element_id: str | None = Query(default=None, max_length=255),
) -> CommentSubscriptionRead:
    thread = _thread_key(element_id)
    subscribed = await session.scalar(
        select(CommentSubscription.id).where(
            CommentSubscription.diagram_id == diagram_id,
            CommentSubscription.element_id == thread,
            CommentSubscription.user_id == principal.id,
        )
    )
    return CommentSubscriptionRead(element_id=element_id, subscribed=subscribed is not None)


@subscriptions_router.put(
    "",
    response_model=CommentSubscriptionRead,
    dependencies=[Depends(commenter_access)],
)
async def set_subscription(
    diagram_id: str,
    payload: CommentSubscriptionUpdate,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> CommentSubscriptionRead:
    thread = _thread_key(payload.element_id)
    existing = await session.scalar(
        select(CommentSubscription).where(
            CommentSubscription.diagram_id == diagram_id,
            CommentSubscription.element_id == thread,
            CommentSubscription.user_id == principal.id,
        )
    )
    if payload.subscribed and existing is None:
        session.add(
            CommentSubscription(
                diagram_id=diagram_id,
                element_id=thread,
                user_id=principal.id,
            )
        )
    elif not payload.subscribed and existing is not None:
        await session.delete(existing)
    await session.commit()
    return CommentSubscriptionRead(element_id=payload.element_id, subscribed=payload.subscribed)


__all__ = ["router", "subscriptions_router"]
