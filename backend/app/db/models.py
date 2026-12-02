"""Таблицы по ADR-003: диаграмма, версии, права, комментарии, вложения."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(UTC)


class User(Base):
    """Учётная запись (4.1). Пароль хранится только как scrypt-хеш."""

    __tablename__ = "user_account"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(255))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_admin: Mapped[bool] = mapped_column(default=False)
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class UserSession(Base):
    """Серверная сессия: клиент получает токен, в БД лежит только его хеш."""

    __tablename__ = "user_session"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        ForeignKey("user_account.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Folder(Base):
    """Личная папка библиотеки схем (1.8.4); с 1.8.6 — с вложенностью."""

    __tablename__ = "folder"
    __table_args__ = (UniqueConstraint("owner_id", "name", name="uq_folder_owner_name"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120))
    owner_id: Mapped[str] = mapped_column(String(64), index=True)
    #: Родительская папка; NULL — верхний уровень. Удаление родителя
    #: поднимает вложенные папки на верхний уровень, а не удаляет их.
    parent_id: Mapped[str | None] = mapped_column(
        ForeignKey("folder.id", ondelete="SET NULL"), default=None, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )


class Diagram(Base):
    __tablename__ = "diagram"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text, default=None)
    status: Mapped[str] = mapped_column(String(32), default="draft")
    #: Папка библиотеки; удаление папки не удаляет схемы, а оставляет их без
    #: папки. Чужая папка не видна через ACL — папки личные у владельца.
    folder_id: Mapped[str | None] = mapped_column(
        ForeignKey("folder.id", ondelete="SET NULL"), default=None, index=True
    )
    #: Мягкое удаление: схема 30 дней лежит в корзине, затем чистится.
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None, index=True
    )
    #: `process` или `choreography`. Выводится из XML при сохранении и нужен
    #: библиотеке, чтобы показывать тип без открытия схемы (1.8.1).
    diagram_type: Mapped[str] = mapped_column(String(32), default="process")
    owner_id: Mapped[str | None] = mapped_column(String(64), default=None)
    #: id версии хранится без FK: версия и диаграмма ссылаются друг на друга,
    #: а циклические FK усложняют миграции без пользы.
    current_version_id: Mapped[str | None] = mapped_column(String(36), default=None)
    etag: Mapped[str | None] = mapped_column(String(64), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )

    versions: Mapped[list[DiagramVersion]] = relationship(
        back_populates="diagram", cascade="all, delete-orphan", order_by="DiagramVersion.created_at"
    )


class DiagramVersion(Base):
    __tablename__ = "diagram_version"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    diagram_id: Mapped[str] = mapped_column(
        ForeignKey("diagram.id", ondelete="CASCADE"), index=True
    )
    xml: Mapped[str] = mapped_column(Text)
    message: Mapped[str | None] = mapped_column(String(255), default=None)
    author_id: Mapped[str | None] = mapped_column(String(64), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    diagram: Mapped[Diagram] = relationship(back_populates="versions")


class DiagramCollab(Base):
    """Двоичное состояние CRDT-документа диаграммы (4.4).

    Хранится отдельно от версий: Yjs-обновление неделимо, а версия — это уже
    материализованный XML. После перезапуска сервера комната поднимается из
    этого состояния, поэтому офлайн-правки не теряются.
    """

    __tablename__ = "diagram_collab"

    diagram_id: Mapped[str] = mapped_column(
        ForeignKey("diagram.id", ondelete="CASCADE"), primary_key=True
    )
    state: Mapped[bytes] = mapped_column(LargeBinary)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )


class DiagramAcl(Base):
    __tablename__ = "diagram_acl"
    __table_args__ = (UniqueConstraint("diagram_id", "user_id", name="uq_acl_diagram_user"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    diagram_id: Mapped[str] = mapped_column(
        ForeignKey("diagram.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[str] = mapped_column(String(64), index=True)
    role: Mapped[str] = mapped_column(String(32), default="viewer")


class Comment(Base):
    __tablename__ = "comment"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    diagram_id: Mapped[str] = mapped_column(
        ForeignKey("diagram.id", ondelete="CASCADE"), index=True
    )
    element_id: Mapped[str | None] = mapped_column(String(255), default=None)
    body: Mapped[str] = mapped_column(Text)
    author_id: Mapped[str | None] = mapped_column(String(64), default=None)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class SimulationRun(Base):
    """Сохранённый прогон токена: входные данные и полученный отчёт."""

    __tablename__ = "simulation_run"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    diagram_id: Mapped[str] = mapped_column(
        ForeignKey("diagram.id", ondelete="CASCADE"), index=True
    )
    #: Версия XML, по которой шёл прогон (без FK: версия может исчезнуть).
    version_id: Mapped[str | None] = mapped_column(String(36), default=None)
    variables: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    choices: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    report: Mapped[dict[str, object]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class TestCase(Base):
    """Тест-кейс симуляции: входные переменные и ожидаемый результат."""

    __tablename__ = "test_case"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    diagram_id: Mapped[str] = mapped_column(
        ForeignKey("diagram.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(255))
    #: Версия XML, к которой привязан кейс; `None` — legacy, текущая версия.
    version_id: Mapped[str | None] = mapped_column(String(36), default=None)
    variables: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    choices: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    expected_steps: Mapped[list[str]] = mapped_column(JSON, default=list)
    expected_variables: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )


class Attachment(Base):
    __tablename__ = "attachment"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    diagram_id: Mapped[str] = mapped_column(
        ForeignKey("diagram.id", ondelete="CASCADE"), index=True
    )
    element_id: Mapped[str | None] = mapped_column(String(255), default=None)
    s3_key: Mapped[str] = mapped_column(String(512))
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str | None] = mapped_column(String(128), default=None)
    size: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
