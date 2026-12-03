import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type APIRequestContext } from '@playwright/test';

/** 4.5–4.6: фильтры и пагинация комментариев, упоминания и уведомления. */

const here = dirname(fileURLToPath(import.meta.url));
const sampleXml = readFileSync(resolve(here, 'fixtures/simple.bpmn'), 'utf8');
const API = '/api/v1';
const PASSWORD = 'correct-horse-battery';

type User = {
  id: string;
  email: string | null;
  display_name: string;
  is_admin: boolean;
  is_anonymous: boolean;
};

async function register(
  request: APIRequestContext,
  email: string,
  name: string,
): Promise<{ token: string; user: User }> {
  const response = await request.post(`${API}/auth/register`, {
    data: { email, password: PASSWORD, display_name: name },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { token: string; user: User };
}

test('комментарии: пагинация, фильтры, упоминание и подписка (4.5–4.6)', async ({
  page,
  request,
}) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E comments ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };
  const url = `${API}/diagrams/${diagram.id}/comments`;

  try {
    const ids: string[] = [];
    for (let index = 0; index < 23; index += 1) {
      const response = await request.post(url, {
        data: { element_id: 'Task_Review', body: `Комментарий ${index}` },
      });
      expect(response.status()).toBe(201);
      ids.push(((await response.json()) as { id: string }).id);
    }
    await request.patch(`${url}/${ids[0]}`, { data: { resolved: true } });

    await page.goto(`/d/${diagram.id}`);
    const task = page.locator('[data-element-id="Task_Review"]').first();
    await expect(task).toBeVisible();
    await task.click();
    await page.getByRole('button', { name: 'Комментарии' }).click();

    const panel = page.getByRole('region', { name: 'Комментарии' });
    await expect(panel).toBeVisible();
    await expect(panel.locator('.comment')).toHaveCount(20);
    await expect(panel.getByText('20 из 23')).toBeVisible();

    await panel.getByRole('button', { name: 'Показать ещё' }).click();
    await expect(panel.locator('.comment')).toHaveCount(23);

    await panel.getByRole('button', { name: 'Решённые' }).click();
    await expect(panel.locator('.comment')).toHaveCount(1);
    await expect(panel).toContainText('Комментарий 0');

    await panel.getByRole('button', { name: 'Открытые' }).click();
    await expect(panel.locator('.comment')).toHaveCount(20);
    await expect(panel.getByText('20 из 22')).toBeVisible();

    const subscribe = panel.locator('.comments-panel__subscribe');
    const before = (await subscribe.textContent())?.trim();
    await subscribe.click();
    await expect(subscribe).not.toHaveText(before ?? '');

    const textarea = panel.getByLabel('Новый комментарий');
    await panel.getByRole('button', { name: 'Упомянуть коллегу' }).click();
    await expect(textarea).toHaveValue('@');
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});

test('упоминание в комментарии приходит адресату в колокольчик (4.5)', async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const owner = await register(request, `e2e-owner-${suffix}@example.com`, 'Владелец');
  const author = await register(request, `e2e-author-${suffix}@example.com`, 'Автор');
  const subscriber = await register(request, `e2e-subscriber-${suffix}@example.com`, 'Подписчик');
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E mention ${suffix}`, bpmn_xml: sampleXml },
    headers: auth(owner.token),
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };
  const diagramUrl = `${API}/diagrams/${diagram.id}`;

  try {
    for (const account of [author, subscriber]) {
      const granted = await request.put(`${diagramUrl}/acl`, {
        data: { email: account.user.email, role: 'commenter' },
        headers: auth(owner.token),
      });
      expect(granted.ok()).toBeTruthy();
    }
    const comment = await request.post(`${diagramUrl}/comments`, {
      data: {
        element_id: 'Task_Review',
        body: `@${subscriber.user.email} проверь, пожалуйста`,
      },
      headers: auth(author.token),
    });
    expect(comment.status()).toBe(201);

    await page.addInitScript(
      ({ token, user }) => {
        window.localStorage.setItem('bpmn-studio.token', token);
        window.localStorage.setItem('bpmn-studio.user', JSON.stringify(user));
      },
      { token: subscriber.token, user: subscriber.user },
    );
    await page.goto('/');
    const bell = page.locator('.notifications__trigger');
    await expect(bell).toHaveAccessibleName(/непрочитанных: 1/);
    await bell.click();

    const inbox = page.getByRole('region', { name: 'Уведомления' });
    await expect(inbox).toContainText('Вас упомянули');
    await expect(inbox).toContainText(`E2E mention ${suffix}`);
    await expect(inbox).toContainText('Автор');

    const marked = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' && response.url().includes('/notifications/'),
    );
    await inbox.getByRole('link', { name: /Вас упомянули/ }).click();
    await marked;
    await expect(page).toHaveURL(new RegExp(`/d/${diagram.id}$`));

    await page.goto('/');
    await expect(bell).not.toHaveAccessibleName(/непрочитанных/);
  } finally {
    await request.delete(diagramUrl, { headers: auth(owner.token) });
  }
});
