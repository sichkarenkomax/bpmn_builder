"""S3-хранилище вложений (4.8).

MinIO в docker compose отвечает по S3 API, поэтому отдельный клиент MinIO не
нужен. Клиент boto3 синхронный: все операции уходят в threadpool, чтобы не
блокировать event loop. Бакет создаётся при первой записи.
"""

from __future__ import annotations

import asyncio
from typing import Any

import boto3  # type: ignore[import-untyped]
from botocore.config import Config  # type: ignore[import-untyped]
from botocore.exceptions import BotoCoreError, ClientError  # type: ignore[import-untyped]
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings, get_settings


class StorageUnavailable(RuntimeError):
    """S3/MinIO недоступен: API отвечает 503, а не 500."""


class AttachmentStorage:
    """Тонкая обёртка над S3: put/get/delete по ключу."""

    def __init__(self, settings: Settings | None = None) -> None:
        self._settings = settings or get_settings()
        self._client: Any = None
        self._bucket_ready = False
        self._lock = asyncio.Lock()

    def _get_client(self) -> Any:
        if self._client is None:
            self._client = boto3.client(
                "s3",
                endpoint_url=self._settings.s3_endpoint_url,
                aws_access_key_id=self._settings.s3_access_key,
                aws_secret_access_key=self._settings.s3_secret_key,
                region_name=self._settings.s3_region,
                config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
            )
        return self._client

    def _ensure_bucket_sync(self) -> None:
        if self._bucket_ready:
            return
        client = self._get_client()
        bucket = self._settings.s3_bucket
        try:
            client.head_bucket(Bucket=bucket)
        except ClientError as exc:
            code = str(exc.response.get("Error", {}).get("Code", ""))
            if code not in {"404", "NoSuchBucket", "NotFound"}:
                raise
            kwargs: dict[str, object] = {"Bucket": bucket}
            if self._settings.s3_region != "us-east-1":
                kwargs["CreateBucketConfiguration"] = {
                    "LocationConstraint": self._settings.s3_region
                }
            client.create_bucket(**kwargs)
        self._bucket_ready = True

    async def _ensure_bucket(self) -> None:
        if self._bucket_ready:
            return
        async with self._lock:
            if not self._bucket_ready:
                await self._run(self._ensure_bucket_sync)

    async def _run(self, fn: Any, *args: object, **kwargs: object) -> Any:
        try:
            return await run_in_threadpool(fn, *args, **kwargs)
        except (BotoCoreError, ClientError, OSError, ValueError) as exc:
            raise StorageUnavailable("хранилище вложений недоступно") from exc

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        await self._ensure_bucket()
        await self._run(
            self._get_client().put_object,
            Bucket=self._settings.s3_bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )

    async def get(self, key: str) -> bytes:
        await self._ensure_bucket()
        response = await self._run(
            self._get_client().get_object,
            Bucket=self._settings.s3_bucket,
            Key=key,
        )
        body = response["Body"]
        try:
            data: bytes = await self._run(body.read)
            return data
        finally:
            body.close()

    async def delete(self, key: str) -> None:
        await self._ensure_bucket()
        await self._run(
            self._get_client().delete_object,
            Bucket=self._settings.s3_bucket,
            Key=key,
        )

    async def delete_many(self, keys: list[str]) -> None:
        """Удаляет объекты пачкой; ошибки одного ключа не мешают остальным."""
        for key in keys:
            try:
                await self.delete(key)
            except StorageUnavailable:
                continue


attachment_storage = AttachmentStorage()

__all__ = [
    "AttachmentStorage",
    "StorageUnavailable",
    "attachment_storage",
]
