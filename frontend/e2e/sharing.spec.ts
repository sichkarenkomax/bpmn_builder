import { expect, test } from '@playwright/test';

/** 4.9: пароль публичной ссылки, название во вкладке и тема схемы. */

const API = '/api/v1';
const PASSWORD = 'correct-horse-battery';

test('диалог доступа показывает адрес ссылки и календарь срока', async ({ page, request }) => {
  const email = `e2e-share-dialog-${Date.now()}@example.com`;
  const registered = await request.post(`${API}/auth/register`, {
    data: { email, password: PASSWORD, display_name: 'E2E Владелец' },
  });
  expect(registered.ok()).toBeTruthy();
  const session = (await registered.json()) as {
    token: string;
    user: { id: string; email: string; display_name: string };
  };
  const headers = { Authorization: `Bearer ${session.token}` };
  const title = `E2E доступ ${Date.now()}`;
  const created = await request.post(`${API}/diagrams`, { data: { title }, headers });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };
  const share = await request.post(`${API}/diagrams/${diagram.id}/shares`, {
    data: { label: 'Клиент' },
    headers,
  });
  expect(share.ok()).toBeTruthy();
  const token = ((await share.json()) as { token: string }).token;

  await page.addInitScript(
    ([value, user]) => {
      localStorage.setItem('bpmn-studio.token', value);
      localStorage.setItem('bpmn-studio.user', user);
    },
    [session.token, JSON.stringify(session.user)] as const,
  );

  try {
    await page.goto(`/d/${diagram.id}`);
    await page.getByRole('button', { name: 'Публичные ссылки' }).click();
    const dialog = page.getByRole('dialog', { name: 'Доступ к схеме' });
    await expect(dialog.getByText(`/p/${token}`, { exact: false })).toBeVisible();
    await expect(dialog.getByText('Действует до (необязательно)')).toBeVisible();
    await expect(dialog.locator('input[type="datetime-local"]')).toBeVisible();
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`, { headers });
  }
});

test('публичная ссылка с паролем: вкладка, тема и просмотр', async ({ page, request }) => {
  const email = `e2e-share-${Date.now()}@example.com`;
  const registered = await request.post(`${API}/auth/register`, {
    data: { email, password: PASSWORD, display_name: 'E2E Автор' },
  });
  expect(registered.ok()).toBeTruthy();
  const session = (await registered.json()) as { token: string };
  const headers = { Authorization: `Bearer ${session.token}` };

  const title = `E2E публичная ${Date.now()}`;
  const created = await request.post(`${API}/diagrams`, {
    data: { title, notation: 'process' },
    headers,
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  const share = await request.post(`${API}/diagrams/${diagram.id}/shares`, {
    data: {
      label: 'E2E',
      password: 'secret',
      expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    },
    headers,
  });
  expect(share.ok()).toBeTruthy();
  const token = ((await share.json()) as { token: string }).token;

  try {
    await page.goto(`/p/${token}`);
    await expect(page.getByRole('heading', { name: 'Ссылка защищена паролем' })).toBeVisible();
    await page.getByLabel('Пароль').fill('secret');
    await page.getByRole('button', { name: 'Открыть схему' }).click();

    await expect(page.locator('.public-view__canvas')).toBeVisible();
    await expect(page).toHaveTitle(`${title} — FLOC`);
    await page.getByRole('button', { name: 'Ч/Б схема' }).click();
    await expect(page.getByRole('button', { name: 'Цветная схема' })).toBeVisible();
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`, { headers });
  }
});
