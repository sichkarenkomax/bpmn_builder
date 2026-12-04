import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type APIRequestContext } from '@playwright/test';

/** 4.7: diff/restore версий и живые комментарии без опроса. */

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

test('история: diff и восстановление версии при открытой комнате (4.7)', async ({
  page,
  request,
}) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E history ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string; etag: string };
  const changed = sampleXml
    .replace('name="Проверить заявку"', 'name="Проверить заявку срочно"')
    .replace(
      '<bpmn:endEvent id="EndEvent_1"',
      '<bpmn:task id="Task_New" name="Новая"/>\n    <bpmn:endEvent id="EndEvent_1"',
    );
  const saved = await request.put(`${API}/diagrams/${diagram.id}/bpmn`, {
    data: changed,
    headers: {
      'If-Match': `"${diagram.etag}"`,
      'content-type': 'application/xml',
    },
  });
  expect(saved.ok()).toBeTruthy();

  try {
    await page.goto(`/d/${diagram.id}`);
    await expect(page.locator('[data-element-id="Task_Review"]').first()).toBeVisible();

    await page.getByRole('button', { name: 'История версий' }).click();
    const dialog = page.getByRole('dialog', { name: 'История версий' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Название версии').fill('После правки');
    await dialog.getByRole('button', { name: 'Создать версию' }).click();
    await expect(dialog.locator('.version')).toHaveCount(2);

    await dialog.locator('.version').first().getByRole('button', { name: 'Сравнить' }).click();
    await expect(dialog.locator('.version-diff')).toContainText('Task_New');
    await expect(dialog.locator('.version-diff')).toContainText('Проверить заявку срочно');

    // Предпросмотр показывает выбранный снимок, но не меняет рабочую копию.
    await dialog.locator('.version').last().getByRole('button', { name: 'Предпросмотр' }).click();
    const preview = page.getByRole('dialog', { name: 'Предпросмотр версии' });
    await expect(preview).toBeVisible();
    await expect(preview.locator('.version-preview__canvas .djs-container')).toBeVisible();
    await expect(preview.locator('.version-preview__canvas')).toContainText('Проверить заявку');
    expect(await (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text()).toBe(changed);
    await preview.getByRole('button', { name: 'Остаться в истории' }).click();
    await expect(preview).not.toBeVisible();
    await expect(dialog).toBeVisible();

    // Восстановление из предпросмотра — отдельное действие.
    await dialog.locator('.version').last().getByRole('button', { name: 'Предпросмотр' }).click();
    await expect(preview).toBeVisible();
    // Комната открыта: сервер подменяет CRDT-документ, а страница перезагружается.
    await Promise.all([
      page.waitForEvent('load'),
      preview.getByRole('button', { name: 'Восстановить эту версию' }).click(),
    ]);
    await expect(page.locator('[data-element-id="Task_Review"]').first()).toBeVisible();
    await expect
      .poll(async () => (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text())
      .toBe(sampleXml);

    await page.getByRole('button', { name: 'История версий' }).click();
    const reopened = page.getByRole('dialog', { name: 'История версий' });
    await expect(reopened.locator('.version--current')).toContainText('Восстановлена версия');
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});

test('комментарий и уведомление приходят в открытую вкладку без перезагрузки (4.7)', async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const owner = await register(request, `live-owner-${suffix}@example.com`, 'Владелец');
  const viewer = await register(request, `live-viewer-${suffix}@example.com`, 'Наблюдатель');
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E live ${suffix}`, bpmn_xml: sampleXml },
    headers: auth(owner.token),
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };
  const diagramUrl = `${API}/diagrams/${diagram.id}`;

  try {
    const granted = await request.put(`${diagramUrl}/acl`, {
      data: { email: viewer.user.email, role: 'commenter' },
      headers: auth(owner.token),
    });
    expect(granted.ok()).toBeTruthy();

    await page.addInitScript(
      ({ token, user }) => {
        window.localStorage.setItem('bpmn-studio.token', token);
        window.localStorage.setItem('bpmn-studio.user', JSON.stringify(user));
      },
      { token: viewer.token, user: viewer.user },
    );
    await page.goto(`/d/${diagram.id}`);
    await expect(page.locator('[data-element-id="Task_Review"]').first()).toBeVisible();
    // Даём live-сокетам открыться: иначе событие придёт до подписки.
    await page.waitForTimeout(600);

    const comment = await request.post(`${diagramUrl}/comments`, {
      data: {
        element_id: 'Task_Review',
        body: `@${viewer.user.email} посмотри вживую`,
      },
      headers: auth(owner.token),
    });
    expect(comment.status()).toBe(201);

    await expect(page.locator('.comment-pin')).toHaveText('1');
    await expect(page.locator('.notifications__trigger')).toHaveAccessibleName(/непрочитанных: 1/);
  } finally {
    await request.delete(diagramUrl, { headers: auth(owner.token) });
  }
});
