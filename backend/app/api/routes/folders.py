"""Папки библиотеки схем (1.8.4): личные папки владельца, с вложенностью."""

from __future__ import annotations

from app.api.deps import get_current_user, get_session
from app.core.acl import Principal
from app.db.models import Diagram, Folder
from app.schemas.diagram import FolderCreate, FolderRead, FolderUpdate
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/folders", tags=["folders"])


def _clean_name(name: str) -> str:
    value = name.strip()
    if not value:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="название папки не может быть пустым",
        )
    return value


def _ensure_owner(folder: Folder, principal: Principal) -> None:
    if folder.owner_id != principal.id and not principal.is_admin:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="папка не найдена")


async def _load(session: AsyncSession, folder_id: str, principal: Principal) -> Folder:
    folder = await session.get(Folder, folder_id)
    if folder is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="папка не найдена")
    _ensure_owner(folder, principal)
    return folder


async def _resolve_parent(
    session: AsyncSession, parent_id: str | None, principal: Principal
) -> Folder | None:
    if parent_id is None:
        return None
    parent = await _load(session, parent_id, principal)
    return parent


async def _ensure_no_cycle(session: AsyncSession, folder: Folder, parent: Folder | None) -> None:
    """Запрещает положить папку внутрь себя или своего потомка."""
    current = parent
    seen: set[str] = set()
    while current is not None:
        if current.id == folder.id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="нельзя вложить папку в саму себя",
            )
        if current.id in seen:
            break
        seen.add(current.id)
        current = await session.get(Folder, current.parent_id) if current.parent_id else None


@router.get("", response_model=list[FolderRead])
async def list_folders(
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> list[Folder]:
    rows = await session.scalars(
        select(Folder).where(Folder.owner_id == principal.id).order_by(Folder.name)
    )
    return list(rows)


@router.post("", response_model=FolderRead, status_code=status.HTTP_201_CREATED)
async def create_folder(
    payload: FolderCreate,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> Folder:
    parent = await _resolve_parent(session, payload.parent_id, principal)
    folder = Folder(
        name=_clean_name(payload.name),
        owner_id=principal.id,
        parent_id=parent.id if parent is not None else None,
    )
    session.add(folder)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="папка с таким названием уже есть",
        ) from exc
    await session.refresh(folder)
    return folder


@router.patch("/{folder_id}", response_model=FolderRead)
async def update_folder(
    folder_id: str,
    payload: FolderUpdate,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> Folder:
    folder = await _load(session, folder_id, principal)
    fields = payload.model_fields_set

    if payload.name is not None:
        folder.name = _clean_name(payload.name)

    if "parent_id" in fields:
        parent = await _resolve_parent(session, payload.parent_id, principal)
        await _ensure_no_cycle(session, folder, parent)
        folder.parent_id = parent.id if parent is not None else None

    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="папка с таким названием уже есть",
        ) from exc
    await session.refresh(folder)
    return folder


@router.delete("/{folder_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_folder(
    folder_id: str,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> Response:
    folder = await _load(session, folder_id, principal)
    # Схемы и вложенные папки не удаляем: они просто перестают быть в папке.
    # Явный UPDATE нужен и для SQLite в тестах, где FK с ON DELETE SET NULL
    # не включён.
    await session.execute(
        update(Diagram).where(Diagram.folder_id == folder.id).values(folder_id=None)
    )
    await session.execute(
        update(Folder).where(Folder.parent_id == folder.id).values(parent_id=None)
    )
    await session.delete(folder)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


__all__ = ["router"]
