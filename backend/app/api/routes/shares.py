"""4.9: публичные read-only ссылки и публичная конфигурация."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.api.deps import get_session, owner_access
from app.core.acl import Principal
from app.core.security import hash_password, new_session_token, token_hash, verify_password
from app.core.security_settings import SecurityPolicy
from app.db.models import Diagram, DiagramShare, DiagramVersion, SecuritySetting
from app.schemas.admin import (
    PublicConfigRead,
    PublicDiagramRead,
    PublicShareCreate,
    PublicShareCreated,
    PublicShareRead,
    PublicShareUnlock,
)
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(
    prefix="/diagrams/{diagram_id}/shares",
    tags=["shares"],
    dependencies=[Depends(owner_access)],
)
public_router = APIRouter(prefix="/public", tags=["public"])


def _share_read(row: DiagramShare) -> PublicShareRead:
    return PublicShareRead(
        id=row.id,
        label=row.label,
        token=row.token,
        path=f"/p/{row.token}" if row.token else None,
        has_password=row.password_hash is not None,
        expires_at=row.expires_at,
        created_by=row.created_by,
        created_at=row.created_at,
    )


async def _purge_expired_shares(session: AsyncSession) -> None:
    """Просроченные ссылки удаляются, а не просто перестают работать."""
    now = datetime.now(UTC)
    await session.execute(
        delete(DiagramShare).where(
            DiagramShare.expires_at.is_not(None),
            DiagramShare.expires_at <= now,
        )
    )
    await session.commit()


@router.get("", response_model=list[PublicShareRead])
async def list_shares(
    diagram_id: str, session: AsyncSession = Depends(get_session)
) -> list[PublicShareRead]:
    await _purge_expired_shares(session)
    rows = await session.scalars(
        select(DiagramShare)
        .where(DiagramShare.diagram_id == diagram_id)
        .order_by(DiagramShare.created_at.desc())
    )
    return [_share_read(row) for row in rows]


@router.post("", response_model=PublicShareCreated, status_code=status.HTTP_201_CREATED)
async def create_share(
    diagram_id: str,
    payload: PublicShareCreate,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(owner_access),
) -> PublicShareCreated:
    token = new_session_token()
    expires_at = payload.expires_at
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if expires_at is None and payload.expires_in_minutes:
        expires_at = datetime.now(UTC) + timedelta(minutes=payload.expires_in_minutes)
    if expires_at is not None and expires_at <= datetime.now(UTC):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": "ExpiryInPast", "message": "срок действия уже истёк"},
        )
    row = DiagramShare(
        diagram_id=diagram_id,
        token=token,
        token_hash=token_hash(token),
        label=payload.label.strip(),
        password_hash=hash_password(payload.password) if payload.password else None,
        expires_at=expires_at,
        created_by=principal.id,
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return PublicShareCreated(**_share_read(row).model_dump())


@router.post("/{share_id}/token", response_model=PublicShareCreated)
async def rotate_share_token(
    diagram_id: str,
    share_id: str,
    session: AsyncSession = Depends(get_session),
) -> PublicShareCreated:
    """Выдаёт новый адрес старой ссылке, у которой токен не сохранился."""
    row = await session.scalar(
        select(DiagramShare).where(
            DiagramShare.id == share_id,
            DiagramShare.diagram_id == diagram_id,
        )
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ссылка не найдена")
    token = new_session_token()
    row.token = token
    row.token_hash = token_hash(token)
    await session.commit()
    await session.refresh(row)
    return PublicShareCreated(**_share_read(row).model_dump())


@router.delete("/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_share(
    diagram_id: str,
    share_id: str,
    session: AsyncSession = Depends(get_session),
) -> Response:
    row = await session.scalar(
        select(DiagramShare).where(
            DiagramShare.id == share_id,
            DiagramShare.diagram_id == diagram_id,
        )
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ссылка не найдена")
    await session.delete(row)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def _public_share(session: AsyncSession, token: str) -> DiagramShare:
    if not token.strip():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ссылка не найдена")
    share = await session.scalar(
        select(DiagramShare).where(DiagramShare.token_hash == token_hash(token.strip()))
    )
    if share is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ссылка не найдена")
    expires_at = share.expires_at
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if expires_at is not None and expires_at <= datetime.now(UTC):
        # Ссылка с истёкшим сроком больше не существует.
        await session.delete(share)
        await session.commit()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ссылка не найдена")
    return share


def _password_required() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={"code": "PasswordRequired", "message": "ссылка защищена паролем"},
    )


async def _share_diagram(session: AsyncSession, share: DiagramShare) -> Diagram:
    diagram = await session.get(Diagram, share.diagram_id)
    if diagram is None or diagram.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="диаграмма не найдена")
    return diagram


async def _public_xml(session: AsyncSession, diagram: Diagram) -> str:
    if diagram.working_xml:
        return diagram.working_xml
    if diagram.current_version_id:
        version = await session.get(DiagramVersion, diagram.current_version_id)
        if version is not None:
            return version.xml
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="диаграмма пуста")


async def _public_read(session: AsyncSession, diagram: Diagram) -> PublicDiagramRead:
    return PublicDiagramRead(
        id=diagram.id,
        title=diagram.title,
        description=diagram.description,
        diagram_type=diagram.diagram_type,
        etag=diagram.etag,
        updated_at=diagram.updated_at,
        xml=await _public_xml(session, diagram),
    )


@public_router.get("/config", response_model=PublicConfigRead)
async def public_config(session: AsyncSession = Depends(get_session)) -> PublicConfigRead:
    row = await session.get(SecuritySetting, "default")
    if row is None:
        return PublicConfigRead()
    try:
        policy = SecurityPolicy.model_validate(row.payload)
    except ValueError:
        return PublicConfigRead()
    return PublicConfigRead(
        markdown_image_hosts=policy.markdown_image_hosts,
        configured=True,
    )


@public_router.get("/diagrams/{token}", response_model=PublicDiagramRead)
async def public_diagram(
    token: str, session: AsyncSession = Depends(get_session)
) -> PublicDiagramRead:
    share = await _public_share(session, token)
    if share.password_hash is not None:
        raise _password_required()
    return await _public_read(session, await _share_diagram(session, share))


@public_router.post("/diagrams/{token}/unlock", response_model=PublicDiagramRead)
async def unlock_public_diagram(
    token: str,
    payload: PublicShareUnlock,
    session: AsyncSession = Depends(get_session),
) -> PublicDiagramRead:
    """Проверяет пароль и только тогда отдаёт XML схемы."""
    share = await _public_share(session, token)
    if share.password_hash is None:
        return await _public_read(session, await _share_diagram(session, share))
    if not verify_password(payload.password, share.password_hash):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "WrongPassword", "message": "неверный пароль"},
        )
    return await _public_read(session, await _share_diagram(session, share))


__all__ = ["public_router", "router"]
