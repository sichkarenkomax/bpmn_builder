#!/usr/bin/env python3
"""6.2: p50/p95 открытия и сохранения схемы на 1000+ элементов.

Требует живой API и учётную запись. Параметры — через окружение:
    FLOC_EMAIL=admin@floc.local FLOC_PASSWORD=... python3 scripts/benchmark_large.py

Скрипт создаёт временную схему, измеряет GET XML и PUT сохранения, затем
удаляет её. Порог по умолчанию: p95 открытия < 3 с, сохранения < 5 с.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from measure_saves import API_URL, build_xml, header, request  # noqa: E402


def login() -> str:
    email = os.environ.get("FLOC_EMAIL", "")
    password = os.environ.get("FLOC_PASSWORD", "")
    if not email or not password:
        raise SystemExit("нужны FLOC_EMAIL и FLOC_PASSWORD")
    body = json.dumps({"email": email, "password": password}).encode()
    status, _, raw = request(
        "POST", "/auth/login", body=body, headers={"content-type": "application/json"}
    )
    if status != 200:
        raise SystemExit(f"вход не удался: HTTP {status}")
    return str(json.loads(raw)["token"])


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tasks", type=int, default=1000)
    parser.add_argument("--iterations", type=int, default=5)
    parser.add_argument("--open-p95-ms", type=float, default=3000.0)
    parser.add_argument("--save-p95-ms", type=float, default=5000.0)
    args = parser.parse_args()

    token = login()
    headers = {"Authorization": f"Bearer {token}", "content-type": "application/json"}
    xml = build_xml(args.tasks)
    created = json.dumps({"title": "Benchmark 1000", "bpmn_xml": xml}).encode()
    status, _, raw = request("POST", "/diagrams", body=created, headers=headers)
    if status != 201:
        raise SystemExit(f"создание не удалось: HTTP {status}")
    diagram = json.loads(raw)
    diagram_id = str(diagram["id"])
    path = f"/diagrams/{diagram_id}"

    opens: list[float] = []
    saves: list[float] = []
    try:
        for _ in range(args.iterations):
            started = time.perf_counter()
            status, response_headers, body = request("GET", f"{path}/bpmn", headers=headers)
            opens.append((time.perf_counter() - started) * 1000)
            if status != 200 or not body:
                raise SystemExit(f"GET не удался: HTTP {status}")

            started = time.perf_counter()
            status, _, _ = request(
                "PUT",
                f"{path}/bpmn",
                body=body,
                headers={
                    **headers,
                    "content-type": "application/xml",
                    "If-Match": header(response_headers, "ETag"),
                },
            )
            saves.append((time.perf_counter() - started) * 1000)
            if status != 200:
                raise SystemExit(f"PUT не удался: HTTP {status}")
    finally:
        request("DELETE", path, headers=headers)

    def p95(values: list[float]) -> float:
        ordered = sorted(values)
        return ordered[max(0, int(len(ordered) * 0.95) - 1)]

    open_p50 = statistics.median(opens)
    save_p50 = statistics.median(saves)
    open_p95 = p95(opens)
    save_p95 = p95(saves)
    print(
        f"elements≈{args.tasks * 2 - 1}; open p50={open_p50:.0f} ms p95={open_p95:.0f} ms; "
        f"save p50={save_p50:.0f} ms p95={save_p95:.0f} ms"
    )
    failed = open_p95 > args.open_p95_ms or save_p95 > args.save_p95_ms
    if failed:
        print(
            f"ПРЕВЫШЕН ПОРОГ: open<{args.open_p95_ms:.0f} ms, save<{args.save_p95_ms:.0f} ms",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
