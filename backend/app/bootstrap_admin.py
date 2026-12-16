"""Создаёт администратора при установке с закрытой регистрацией.

Запуск внутри backend-контейнера:
    FLOC_ADMIN_EMAIL=... FLOC_ADMIN_PASSWORD=... python -m app.bootstrap_admin
"""

from __future__ import annotations

import asyncio
import os
import sys

from sqlalchemy import select

from app.core.db import dispose_engine, get_session_factory
from app.core.security import hash_password
from app.db.models import User

_EMAIL_MIN = 3
_PASSWORD_MIN = 8


async def create_admin(email: str, password: str) -> str:
    """Создаёт администратора или обновляет существующего пользователя."""
    normalized = email.strip().lower()
    if "@" not in normalized or len(normalized) < _EMAIL_MIN:
        msg = "нужен корректный email"
        raise ValueError(msg)
    if len(password) < _PASSWORD_MIN:
        msg = "пароль короче 8 символов"
        raise ValueError(msg)

    async with get_session_factory()() as session:
        user = await session.scalar(select(User).where(User.email == normalized))
        if user is None:
            user = User(
                email=normalized,
                display_name=normalized.split("@")[0],
                password_hash=hash_password(password),
                is_admin=True,
            )
            session.add(user)
            action = "создан"
        else:
            user.is_admin = True
            user.is_active = True
            user.password_hash = hash_password(password)
            action = "обновлён"
        await session.commit()
    return action


async def _main() -> int:
    email = os.environ.get("FLOC_ADMIN_EMAIL", "")
    password = os.environ.get("FLOC_ADMIN_PASSWORD", "")
    try:
        action = await create_admin(email, password)
    except ValueError as exc:
        print(f"Ошибка: {exc}", file=sys.stderr)
        return 1
    print(f"Администратор {email.strip().lower()} {action}.")
    return 0


def main() -> None:
    try:
        code = asyncio.run(_main())
    finally:
        asyncio.run(dispose_engine())
    raise SystemExit(code)


if __name__ == "__main__":
    main()
