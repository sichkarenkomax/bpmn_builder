"""Учётные записи и сессии (4.1)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.api.deps import get_current_user, get_session
from app.core.acl import Principal
from app.core.config import Settings
from app.core.events import USER_CREATED
from app.core.events import publish as publish_event
from app.core.security import (
    hash_password,
    new_session_token,
    token_hash,
    verify_password,
)
from app.db.models import User, UserSession
from app.schemas.auth import LoginRequest, RegisterRequest, TokenRead, UserRead
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/auth", tags=["auth"])

SESSION_COOKIE = "bs_session"


def _user_read(user: User) -> UserRead:
    return UserRead(
        id=user.id,
        email=user.email,
        username=user.username,
        display_name=user.display_name,
        is_admin=user.is_admin,
    )


def _principal_read(principal: Principal) -> UserRead:
    return UserRead(
        id=principal.id,
        email=principal.email,
        username=principal.username,
        display_name=principal.display_name,
        is_admin=principal.is_admin,
        is_anonymous=principal.is_anonymous,
    )


async def _create_session(
    session: AsyncSession, user: User, *, ttl_days: int
) -> tuple[str, datetime]:
    token = new_session_token()
    expires_at = datetime.now(UTC) + timedelta(days=ttl_days)
    session.add(UserSession(user_id=user.id, token_hash=token_hash(token), expires_at=expires_at))
    await session.flush()
    return token, expires_at


@router.post(
    "/register",
    response_model=TokenRead,
    status_code=status.HTTP_201_CREATED,
)
async def register(
    request: Request,
    payload: RegisterRequest,
    session: AsyncSession = Depends(get_session),
) -> TokenRead:
    settings: Settings = request.app.state.settings
    if not settings.registration_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "RegistrationDisabled", "message": "регистрация закрыта"},
        )
    exists = await session.scalar(select(User.id).where(User.email == payload.email))
    if exists is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "EmailTaken", "message": "пользователь с таким email уже есть"},
        )
    if payload.username is not None:
        taken = await session.scalar(select(User.id).where(User.username == payload.username))
        if taken is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "UsernameTaken",
                    "message": "пользователь с таким логином уже есть",
                },
            )
    # Первый зарегистрировавшийся становится администратором: иначе в чистой
    # установке некому выдать первую роль.
    is_first = (await session.scalar(select(func.count()).select_from(User))) == 0
    user = User(
        email=payload.email,
        username=payload.username,
        display_name=payload.display_name or payload.username or payload.email.split("@")[0],
        password_hash=hash_password(payload.password),
        is_admin=is_first,
    )
    session.add(user)
    await session.flush()
    token, expires_at = await _create_session(session, user, ttl_days=settings.session_ttl_days)
    await session.commit()
    await session.refresh(user)
    await publish_event(USER_CREATED, {"user_id": user.id, "email": user.email})
    return TokenRead(token=token, expires_at=expires_at, user=_user_read(user))


@router.post("/login", response_model=TokenRead)
async def login(
    request: Request,
    payload: LoginRequest,
    session: AsyncSession = Depends(get_session),
) -> TokenRead:
    identifier = payload.email
    if "@" in identifier:
        user = await session.scalar(select(User).where(User.email == identifier))
    else:
        user = await session.scalar(select(User).where(User.username == identifier))
    if (
        user is None
        or not user.is_active
        or not verify_password(payload.password, user.password_hash)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "InvalidCredentials",
                "message": "неверный email, логин или пароль",
            },
            headers={"WWW-Authenticate": "Bearer"},
        )
    settings: Settings = request.app.state.settings
    token, expires_at = await _create_session(session, user, ttl_days=settings.session_ttl_days)
    await session.commit()
    return TokenRead(token=token, expires_at=expires_at, user=_user_read(user))


@router.get("/me", response_model=UserRead)
async def me(principal: Principal = Depends(get_current_user)) -> UserRead:
    return _principal_read(principal)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(get_current_user),
) -> Response:
    """Удаляет текущую сессию; локальный анонимный режим выходить некуда."""
    token = request.headers.get("authorization", "").partition(" ")[2].strip()
    if token:
        row = await session.scalar(
            select(UserSession).where(UserSession.token_hash == token_hash(token))
        )
        if row is not None:
            await session.delete(row)
            await session.commit()
    _ = principal
    return Response(status_code=status.HTTP_204_NO_CONTENT)


__all__ = ["router"]
