"""Схемы учётных записей и сессий (4.1)."""

from __future__ import annotations

import re
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$")


def normalize_username(value: str) -> str:
    """Проверяет и приводит логин к нижнему регистру."""
    normalized = value.strip().lower()
    if not _USERNAME_RE.match(normalized):
        msg = "логин: 3–64 символа, латиница, цифры, точка, дефис или подчёркивание"
        raise ValueError(msg)
    return normalized


class RegisterRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=256)
    display_name: str | None = Field(default=None, max_length=255)
    username: str | None = Field(default=None, max_length=64)

    @field_validator("email")
    @classmethod
    def _valid_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not _EMAIL_RE.match(normalized):
            msg = "некорректный адрес электронной почты"
            raise ValueError(msg)
        return normalized

    @field_validator("username")
    @classmethod
    def _valid_username(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return normalize_username(value)


class LoginRequest(BaseModel):
    #: Email или логин: строка с «@» ищется по email, иначе по логину.
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=256)

    @field_validator("email")
    @classmethod
    def _normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class UserRead(BaseModel):
    id: str
    email: str | None
    username: str | None = None
    display_name: str
    is_admin: bool
    is_anonymous: bool = False


class TokenRead(BaseModel):
    token: str
    expires_at: datetime
    user: UserRead
