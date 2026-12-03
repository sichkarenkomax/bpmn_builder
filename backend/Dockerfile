FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

# Версия uv закреплена: uv.lock (revision 3) читают только достаточно свежие версии.
COPY --from=ghcr.io/astral-sh/uv:0.12.7 /uv /uvx /bin/

RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /app \
    && chown appuser:appuser /app

COPY --chown=appuser:appuser pyproject.toml uv.lock ./

USER appuser
ENV UV_CACHE_DIR=/home/appuser/.cache/uv

RUN uv sync --frozen --no-dev

COPY --chown=appuser:appuser app ./app
# Миграции нужны в образе: контейнер сам приводит схему БД к актуальной версии.
COPY --chown=appuser:appuser alembic.ini ./
COPY --chown=appuser:appuser migrations ./migrations

EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]
