"""Комментарии на холсте (1.3.8): создание, ветка элемента, resolve, удаление."""

from __future__ import annotations

from typing import Any

from httpx import AsyncClient

API = "/api/v1"
PASSWORD = "correct-horse-battery"


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _register(client: AsyncClient, email: str, name: str) -> tuple[str, dict[str, Any]]:
    response = await client.post(
        f"{API}/auth/register",
        json={"email": email, "password": PASSWORD, "display_name": name},
    )
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body["token"], body["user"]


async def _diagram(client: AsyncClient) -> dict[str, Any]:
    response = await client.post(f"{API}/diagrams", json={"title": "С комментариями"})
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


async def test_comment_lifecycle(db_client: AsyncClient) -> None:
    diagram = await _diagram(db_client)
    url = f"{API}/diagrams/{diagram['id']}/comments"

    created = await db_client.post(url, json={"element_id": "Task_1", "body": "  Уточнить SLA  "})
    assert created.status_code == 201, created.text
    comment = created.json()
    assert comment["element_id"] == "Task_1"
    assert comment["body"] == "Уточнить SLA"
    assert comment["author_id"] == "local"
    assert comment["resolved_at"] is None

    reply = await db_client.post(url, json={"element_id": "Task_1", "body": "SLA — 4 часа"})
    assert reply.status_code == 201

    listed = (await db_client.get(url)).json()["items"]
    assert [item["body"] for item in listed] == ["Уточнить SLA", "SLA — 4 часа"]

    resolved = await db_client.patch(f"{url}/{comment['id']}", json={"resolved": True})
    assert resolved.status_code == 200
    assert resolved.json()["resolved_at"] is not None

    reopened = await db_client.patch(f"{url}/{comment['id']}", json={"resolved": False})
    assert reopened.json()["resolved_at"] is None

    edited = await db_client.patch(f"{url}/{comment['id']}", json={"body": "SLA согласован"})
    assert edited.json()["body"] == "SLA согласован"

    deleted = await db_client.delete(f"{url}/{comment['id']}")
    assert deleted.status_code == 204
    assert [item["body"] for item in (await db_client.get(url)).json()["items"]] == ["SLA — 4 часа"]


async def test_comments_filter_by_element_and_resolved(db_client: AsyncClient) -> None:
    diagram = await _diagram(db_client)
    url = f"{API}/diagrams/{diagram['id']}/comments"
    first = (await db_client.post(url, json={"element_id": "Task_1", "body": "раз"})).json()
    await db_client.post(url, json={"element_id": "Task_2", "body": "два"})
    await db_client.patch(f"{url}/{first['id']}", json={"resolved": True})

    by_element = (await db_client.get(url, params={"element_id": "Task_2"})).json()["items"]
    assert [item["body"] for item in by_element] == ["два"]

    active = (await db_client.get(url, params={"status": "open"})).json()["items"]
    assert [item["body"] for item in active] == ["два"]

    everything = (await db_client.get(url)).json()["items"]
    assert len(everything) == 2


async def test_comment_validation_and_404(db_client: AsyncClient) -> None:
    diagram = await _diagram(db_client)
    url = f"{API}/diagrams/{diagram['id']}/comments"

    empty = await db_client.post(url, json={"element_id": "Task_1", "body": "   "})
    assert empty.status_code == 400
    assert (await db_client.post(url, json={"element_id": "Task_1", "body": ""})).status_code == 422

    assert (await db_client.get(f"{API}/diagrams/nope/comments")).status_code == 404
    assert (
        await db_client.post(f"{API}/diagrams/nope/comments", json={"body": "x"})
    ).status_code == 404

    # Комментарий чужой диаграммы не должен читаться/удаляться через её id.
    comment = (await db_client.post(url, json={"body": "x"})).json()
    other = await _diagram(db_client)
    assert (
        await db_client.patch(f"{API}/diagrams/{other['id']}/comments/{comment['id']}", json={})
    ).status_code == 404
    assert (
        await db_client.delete(f"{API}/diagrams/{other['id']}/comments/{comment['id']}")
    ).status_code == 404


async def test_comments_pagination_and_filters(db_client: AsyncClient) -> None:
    diagram = await _diagram(db_client)
    url = f"{API}/diagrams/{diagram['id']}/comments"
    created = []
    for index in range(5):
        response = await db_client.post(url, json={"element_id": "Task_1", "body": f"п{index}"})
        assert response.status_code == 201
        created.append(response.json())
    await db_client.patch(f"{url}/{created[0]['id']}", json={"resolved": True})

    first = (await db_client.get(url, params={"limit": 2, "offset": 0})).json()
    assert first["total"] == 5
    assert [item["body"] for item in first["items"]] == ["п0", "п1"]

    second = (await db_client.get(url, params={"limit": 2, "offset": 2})).json()
    assert [item["body"] for item in second["items"]] == ["п2", "п3"]

    open_page = (await db_client.get(url, params={"status": "open", "limit": 10})).json()
    assert open_page["total"] == 4
    assert all(item["resolved_at"] is None for item in open_page["items"])

    resolved_page = (await db_client.get(url, params={"status": "resolved"})).json()
    assert resolved_page["total"] == 1
    assert resolved_page["items"][0]["body"] == "п0"

    mine = (await db_client.get(url, params={"author_id": "local"})).json()
    assert mine["total"] == 5
    assert (await db_client.get(url, params={"author_id": "nobody"})).json()["total"] == 0

    assert (await db_client.get(url, params={"limit": 0})).status_code == 422
    assert (await db_client.get(url, params={"offset": -1})).status_code == 422


async def test_mentions_subscriptions_and_notifications(db_client: AsyncClient) -> None:
    owner_token, _ = await _register(db_client, "owner@example.com", "Владелец")
    author_token, author = await _register(db_client, "author@example.com", "Автор")
    subscriber_token, subscriber = await _register(db_client, "subscriber@example.com", "Подписчик")
    outsider_token, _ = await _register(db_client, "outsider@example.com", "Посторонний")

    created = await db_client.post(
        f"{API}/diagrams", json={"title": "Ветка с упоминанием"}, headers=_bearer(owner_token)
    )
    diagram = created.json()
    diagram_url = f"{API}/diagrams/{diagram['id']}"
    for email in ("author@example.com", "subscriber@example.com"):
        granted = await db_client.put(
            f"{diagram_url}/acl",
            json={"email": email, "role": "commenter"},
            headers=_bearer(owner_token),
        )
        assert granted.status_code == 200, granted.text

    comments_url = f"{diagram_url}/comments"
    mentioned = await db_client.post(
        comments_url,
        json={"element_id": "Task_1", "body": "@subscriber@example.com посмотри SLA"},
        headers=_bearer(author_token),
    )
    assert mentioned.status_code == 201, mentioned.text
    comment_id = mentioned.json()["id"]
    assert mentioned.json()["author_id"] == author["id"]

    inbox = (await db_client.get(f"{API}/notifications", headers=_bearer(subscriber_token))).json()
    assert inbox["unread"] == 1
    assert inbox["items"][0]["kind"] == "mention"
    assert inbox["items"][0]["comment_id"] == comment_id
    assert inbox["items"][0]["author_name"] == "Автор"
    assert inbox["items"][0]["diagram_title"] == "Ветка с упоминанием"

    # Автор не получает уведомление о собственном комментарии.
    assert (await db_client.get(f"{API}/notifications", headers=_bearer(author_token))).json()[
        "unread"
    ] == 0

    # Упоминание человека без ACL не создаёт уведомление и не раскрывает текст.
    await db_client.post(
        comments_url,
        json={"element_id": "Task_1", "body": "@outsider@example.com приватно"},
        headers=_bearer(author_token),
    )
    assert (await db_client.get(f"{API}/notifications", headers=_bearer(outsider_token))).json()[
        "unread"
    ] == 0

    subscription_url = f"{diagram_url}/comment-subscription"
    state = await db_client.get(
        subscription_url,
        params={"element_id": "Task_1"},
        headers=_bearer(subscriber_token),
    )
    assert state.json() == {"element_id": "Task_1", "subscribed": False}
    subscribed = await db_client.put(
        subscription_url,
        json={"element_id": "Task_1", "subscribed": True},
        headers=_bearer(subscriber_token),
    )
    assert subscribed.status_code == 200
    assert subscribed.json()["subscribed"] is True

    reply = await db_client.post(
        comments_url,
        json={"element_id": "Task_1", "body": "SLA — 4 часа"},
        headers=_bearer(author_token),
    )
    assert reply.status_code == 201
    inbox = (await db_client.get(f"{API}/notifications", headers=_bearer(subscriber_token))).json()
    assert inbox["total"] == 2
    assert inbox["items"][0]["kind"] == "comment"
    assert inbox["items"][0]["comment_id"] == reply.json()["id"]

    unread_before = inbox["unread"]
    assert unread_before == 2
    marked = await db_client.patch(
        f"{API}/notifications/{inbox['items'][0]['id']}",
        json={"read": True},
        headers=_bearer(subscriber_token),
    )
    assert marked.status_code == 204
    assert (await db_client.get(f"{API}/notifications", headers=_bearer(subscriber_token))).json()[
        "unread"
    ] == 1
    read_all = await db_client.post(
        f"{API}/notifications/read-all", headers=_bearer(subscriber_token)
    )
    assert read_all.json() == {"updated": 1}
    assert (await db_client.get(f"{API}/notifications", headers=_bearer(subscriber_token))).json()[
        "unread"
    ] == 0

    # После отписки ответы больше не приходят.
    await db_client.put(
        subscription_url,
        json={"element_id": "Task_1", "subscribed": False},
        headers=_bearer(subscriber_token),
    )
    await db_client.post(
        comments_url,
        json={"element_id": "Task_1", "body": "ещё ответ"},
        headers=_bearer(author_token),
    )
    assert (await db_client.get(f"{API}/notifications", headers=_bearer(subscriber_token))).json()[
        "total"
    ] == 2

    # Чужое уведомление нельзя пометить прочитанным.
    foreign = await db_client.patch(
        f"{API}/notifications/{inbox['items'][0]['id']}",
        json={"read": False},
        headers=_bearer(author_token),
    )
    assert foreign.status_code == 404

    # Отзыв доступа удаляет уведомления по схеме.
    revoked = await db_client.delete(
        f"{diagram_url}/acl/{subscriber['id']}", headers=_bearer(owner_token)
    )
    assert revoked.status_code == 204
    assert (await db_client.get(f"{API}/notifications", headers=_bearer(subscriber_token))).json()[
        "total"
    ] == 0
