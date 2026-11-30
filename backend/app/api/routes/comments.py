"""Комментарии-аннотации на холсте (1.3.8).

Поток обсуждения плоский, как в таблице `comment` из ADR-003: каждый
комментарий — сообщение в ветке элемента. Resolve ставит `resolved_at`,
повторный resolve идемпотентен.
"""

from __future__ import annotations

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
from app.db.models import Comment, Diagram
from app.schemas.comment import CommentCreate, CommentRead, CommentUpdate
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/diagrams/{diagram_id}/comments", tags=["comments"])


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


@router.get("", response_model=list[CommentRead], dependencies=[Depends(viewer_access)])
async def list_comments(
    diagram_id: str,
    session: AsyncSession = Depends(get_session),
    element_id: str | None = Query(default=None, max_length=255),
    include_resolved: bool = Query(default=True),
) -> list[Comment]:
    await _load_diagram(session, diagram_id)
    query = select(Comment).where(Comment.diagram_id == diagram_id)
    if element_id is not None:
        query = query.where(Comment.element_id == element_id)
    if not include_resolved:
        query = query.where(Comment.resolved_at.is_(None))
    rows = await session.scalars(query.order_by(Comment.created_at))
    return list(rows)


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
    await _load_diagram(session, diagram_id)
    comment = Comment(
        diagram_id=diagram_id,
        element_id=payload.element_id,
        body=payload.body.strip(),
        author_id=principal.id,
    )
    if not comment.body:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="пустой комментарий")
    session.add(comment)
    await session.commit()
    await session.refresh(comment)
    await publish_event(
        COMMENT_CREATED,
        {
            "diagram_id": diagram_id,
            "comment_id": comment.id,
            "element_id": comment.element_id,
            "author_id": comment.author_id,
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
    if payload.resolved is not None:
        comment.resolved_at = datetime.now(UTC) if payload.resolved else None
    await session.commit()
    await session.refresh(comment)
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
    await session.delete(comment)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


__all__ = ["router"]
