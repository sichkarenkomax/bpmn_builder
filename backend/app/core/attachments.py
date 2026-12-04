"""Проверка и имена файлов вложений (4.8)."""

from __future__ import annotations

import re
from pathlib import PurePath

#: Разрешаем только форматы, которые безопасно отдать браузеру и показать в
#: предпросмотре. SVG и HTML намеренно исключены: они исполняют скрипты.
ALLOWED_CONTENT_TYPES = {
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

_EXTENSIONS = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "text/csv": ".csv",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
}

_ZIP_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
_ZIP_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class AttachmentTypeError(ValueError):
    """Файл не прошёл проверку формата."""


def safe_filename(name: str | None) -> str:
    """Оставляет только имя файла без пути и управляющих символов."""
    raw = PurePath((name or "").replace("\\", "/")).name
    cleaned = re.sub(r"[\x00-\x1f\x7f\"<>|:*?]", "", raw).strip().strip(".")
    if not cleaned:
        cleaned = "file"
    if len(cleaned) > 180:
        stem, dot, suffix = cleaned.rpartition(".")
        if dot and len(suffix) <= 12:
            cleaned = f"{stem[: 179 - len(suffix)]}.{suffix}"
        else:
            cleaned = cleaned[:180]
    return cleaned


def detect_content_type(data: bytes, filename: str, declared: str | None) -> str:
    """Определяет тип по сигнатуре и сверяет с расширением/заявленным типом.

    Клиентский `Content-Type` не является доверенным: для картинок, PDF и
    офисных файлов решает сигнатура. Для текста проверяем, что байты
    декодируются как UTF-8 и не содержат NUL.
    """
    declared_type = (declared or "").split(";", 1)[0].strip().lower()
    suffix = PurePath(safe_filename(filename)).suffix.lower()

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"PK\x03\x04"):
        if declared_type == _ZIP_XLSX or suffix == ".xlsx":
            return _ZIP_XLSX
        if declared_type == _ZIP_DOCX or suffix in {".docx", ""}:
            return _ZIP_DOCX
        raise AttachmentTypeError("поддерживаются только DOCX и XLSX")
    if declared_type in {"text/plain", "text/csv"} or suffix in {".txt", ".csv", ".md"}:
        if b"\x00" not in data and _is_utf8(data):
            return "text/csv" if declared_type == "text/csv" or suffix == ".csv" else "text/plain"
        raise AttachmentTypeError("текстовый файл должен быть в UTF-8")
    raise AttachmentTypeError("формат не поддерживается: изображения, PDF, TXT, CSV, DOCX, XLSX")


def _is_utf8(data: bytes) -> bool:
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def expected_suffix(content_type: str) -> str:
    return _EXTENSIONS.get(content_type, "")


def attachment_key(diagram_id: str, attachment_id: str, filename: str) -> str:
    """Ключ в S3 стабилен и не зависит от исходного пути браузера."""
    return f"diagrams/{diagram_id}/{attachment_id}/{safe_filename(filename)}"


def is_previewable(content_type: str | None) -> bool:
    return bool(
        content_type and (content_type.startswith("image/") or content_type == "application/pdf")
    )


__all__ = [
    "ALLOWED_CONTENT_TYPES",
    "AttachmentTypeError",
    "attachment_key",
    "detect_content_type",
    "expected_suffix",
    "is_previewable",
    "safe_filename",
]
