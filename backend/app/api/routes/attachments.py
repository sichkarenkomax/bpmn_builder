"""Вложения схем и элементов (4.8)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated
from urllib.parse import quote
from uuid import uuid4

from app.api.deps import editor_access, get_session, viewer_access
from app.core.attachments import (
    AttachmentTypeError,
    attachment_key,
    detect_content_type,
    is_previewable,
    safe_filename,
)
from app.core.storage import StorageUnavailable, attachment_storage
from app.db.models import Attachment, Diagram, DiagramVersion
from app.schemas.attachment import AttachmentRead
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from lxml import etree
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(
    prefix="/diagrams/{diagram_id}/attachments",
    tags=["attachments"],
)


def _read(attachment: Attachment) -> AttachmentRead:
    return AttachmentRead(
        id=attachment.id,
        diagram_id=attachment.diagram_id,
        element_id=attachment.element_id,
        filename=attachment.filename,
        content_type=attachment.content_type,
        size=attachment.size,
        created_at=attachment.created_at,
        previewable=is_previewable(attachment.content_type),
    )


async def _element_exists(session: AsyncSession, diagram: Diagram, element_id: str) -> bool:
    xml = diagram.working_xml
    if xml is None and diagram.current_version_id is not None:
        version = await session.get(DiagramVersion, diagram.current_version_id)
        xml = version.xml if version is not None else None
    if xml is None:
        return False
    try:
        root = etree.fromstring(xml.encode("utf-8"))
    except etree.XMLSyntaxError:
        return False
    return bool(root.xpath(".//*[@id=$element_id]", element_id=element_id))


async def _load_attachment(
    session: AsyncSession, diagram_id: str, attachment_id: str
) -> Attachment:
    attachment = await session.get(Attachment, attachment_id)
    if attachment is None or attachment.diagram_id != diagram_id:
        raise HTTPException(status_code=404, detail="вложение не найдено")
    return attachment


@router.get("", response_model=list[AttachmentRead])
async def list_attachments(
    diagram_id: str,
    element_id: str | None = Query(default=None),
    session: AsyncSession = Depends(get_session),
    _: Diagram = Depends(viewer_access),
) -> list[AttachmentRead]:
    statement = (
        select(Attachment)
        .where(Attachment.diagram_id == diagram_id)
        .order_by(Attachment.created_at.desc())
    )
    if element_id:
        statement = statement.where(Attachment.element_id == element_id)
    rows = (await session.scalars(statement)).all()
    return [_read(row) for row in rows]


@router.post("", response_model=AttachmentRead, status_code=201)
async def upload_attachment(
    request: Request,
    file: Annotated[UploadFile, File()],
    diagram: Diagram = Depends(editor_access),
    session: AsyncSession = Depends(get_session),
    element_id: Annotated[str | None, Form()] = None,
) -> AttachmentRead:
    settings = request.app.state.settings
    limit = settings.attachment_max_bytes
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(
            status_code=413,
            detail={
                "code": "AttachmentTooLarge",
                "message": f"файл больше {limit // (1024 * 1024)} МиБ",
            },
        )
    if not data:
        raise HTTPException(status_code=400, detail="пустой файл")

    clean_element_id = (element_id or "").strip() or None
    if clean_element_id and not await _element_exists(session, diagram, clean_element_id):
        raise HTTPException(
            status_code=404,
            detail={"code": "ElementNotFound", "message": "элемент не найден в текущей версии"},
        )

    count = await session.scalar(
        select(func.count()).select_from(Attachment).where(Attachment.diagram_id == diagram.id)
    )
    if (count or 0) >= settings.attachment_max_per_diagram:
        raise HTTPException(
            status_code=409,
            detail={"code": "AttachmentLimit", "message": "достигнут лимит вложений схемы"},
        )

    filename = safe_filename(file.filename)
    try:
        content_type = detect_content_type(data, filename, file.content_type)
    except AttachmentTypeError as exc:
        raise HTTPException(
            status_code=415,
            detail={"code": "UnsupportedMediaType", "message": str(exc)},
        ) from exc

    attachment_id = str(uuid4())
    key = attachment_key(diagram.id, attachment_id, filename)
    try:
        await attachment_storage.put(key, data, content_type)
    except StorageUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "StorageUnavailable", "message": "хранилище временно недоступно"},
        ) from exc

    attachment = Attachment(
        id=attachment_id,
        diagram_id=diagram.id,
        element_id=clean_element_id,
        s3_key=key,
        filename=filename,
        content_type=content_type,
        size=len(data),
        created_at=datetime.now(UTC),
    )
    session.add(attachment)
    try:
        await session.commit()
    except Exception:
        await session.rollback()
        await attachment_storage.delete(key)
        raise
    await session.refresh(attachment)
    return _read(attachment)


@router.get("/{attachment_id}/content")
async def download_attachment(
    diagram_id: str,
    attachment_id: str,
    download: bool = Query(default=False),
    session: AsyncSession = Depends(get_session),
    _: Diagram = Depends(viewer_access),
) -> Response:
    attachment = await _load_attachment(session, diagram_id, attachment_id)
    try:
        data = await attachment_storage.get(attachment.s3_key)
    except StorageUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "StorageUnavailable", "message": "хранилище временно недоступно"},
        ) from exc
    disposition = "attachment" if download else "inline"
    filename = quote(attachment.filename)
    return Response(
        content=data,
        media_type=attachment.content_type or "application/octet-stream",
        headers={
            "Content-Disposition": f"{disposition}; filename*=UTF-8''{filename}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=60",
        },
    )


@router.delete("/{attachment_id}", status_code=204)
async def delete_attachment(
    diagram_id: str,
    attachment_id: str,
    session: AsyncSession = Depends(get_session),
    _: Diagram = Depends(editor_access),
) -> Response:
    attachment = await _load_attachment(session, diagram_id, attachment_id)
    try:
        await attachment_storage.delete(attachment.s3_key)
    except StorageUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "StorageUnavailable", "message": "хранилище временно недоступно"},
        ) from exc
    await session.delete(attachment)
    await session.commit()
    return Response(status_code=204)


__all__ = ["router"]
