"""Административная политика безопасности (4.10).

Значения по умолчанию берутся из окружения, но владелец может изменить их в UI.
Политика хранится одной JSON-записью и применяется middleware без перезапуска.
"""

from __future__ import annotations

import re
from collections.abc import Iterable

from pydantic import BaseModel, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.db.models import SecuritySetting

DEFAULT_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
_HOST_RE = re.compile(r"^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$")


class SecurityPolicy(BaseModel):
    """Эффективные лимиты и заголовки; поля валидируются и из UI, и из БД."""

    rate_limit_enabled: bool = True
    rate_limit_per_minute: int = Field(default=600, ge=1, le=100_000)
    rate_limit_write_per_minute: int = Field(default=120, ge=1, le=100_000)
    request_timeout_seconds: float = Field(default=20.0, ge=1.0, le=300.0)
    max_request_body_bytes: int = Field(default=12 * 1024 * 1024, ge=1024, le=512 * 1024 * 1024)
    hsts_enabled: bool = False
    content_security_policy: str = Field(default=DEFAULT_CSP, min_length=1, max_length=2000)
    markdown_image_hosts: list[str] = Field(default_factory=list, max_length=50)

    @field_validator("markdown_image_hosts")
    @classmethod
    def _normalize_hosts(cls, value: Iterable[str]) -> list[str]:
        hosts: list[str] = []
        for raw in value:
            host = raw.strip().lower()
            if not host:
                continue
            if "://" in host or "/" in host or not _HOST_RE.match(host):
                msg = f"хост картинки должен быть доменом без схемы и пути: {raw}"
                raise ValueError(msg)
            if host not in hosts:
                hosts.append(host)
        return hosts

    @classmethod
    def from_settings(cls, settings: Settings) -> SecurityPolicy:
        return cls(
            rate_limit_enabled=settings.rate_limit_enabled,
            rate_limit_per_minute=settings.rate_limit_per_minute,
            rate_limit_write_per_minute=settings.rate_limit_write_per_minute,
            request_timeout_seconds=settings.request_timeout_seconds,
            max_request_body_bytes=settings.max_request_body_bytes,
            hsts_enabled=settings.environment == "production",
        )

    def effective_headers(self) -> dict[str, str]:
        """Заголовки, которые middleware реально отдаёт клиенту."""
        headers = {
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "X-Frame-Options": "DENY",
            "Cross-Origin-Opener-Policy": "same-origin",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
            "Content-Security-Policy": self.content_security_policy,
        }
        if self.hsts_enabled:
            headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return headers


async def load_security_policy(session: AsyncSession, settings: Settings) -> SecurityPolicy:
    row = await session.get(SecuritySetting, "default")
    if row is None:
        return SecurityPolicy.from_settings(settings)
    try:
        return SecurityPolicy.model_validate(row.payload)
    except ValueError:
        # Повреждённая запись не должна оставить установку без защиты.
        return SecurityPolicy.from_settings(settings)


async def save_security_policy(
    session: AsyncSession,
    policy: SecurityPolicy,
    user_id: str | None,
) -> SecurityPolicy:
    row = await session.get(SecuritySetting, "default")
    payload = policy.model_dump()
    if row is None:
        session.add(SecuritySetting(id="default", payload=payload, updated_by=user_id))
    else:
        row.payload = payload
        row.updated_by = user_id
    await session.commit()
    return policy


__all__ = [
    "DEFAULT_CSP",
    "SecurityPolicy",
    "load_security_policy",
    "save_security_policy",
]
