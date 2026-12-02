import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

/** 1.8.1: тип схемы виден на карточке библиотеки и в шапке редактора. */

const API = '/api/v1';
const simpleXml = readFileSync(new URL('./fixtures/simple.bpmn', import.meta.url), 'utf8');
const choreographyXml = readFileSync(
  new URL('./fixtures/choreography.bpmn', import.meta.url),
  'utf8',
);

test('вид списка, поиск и сохранение выбора (1.8.2)', async ({ page, request }) => {
  const title = `E2E таблица ${Date.now()}`;
  const created = await request.post(`${API}/diagrams`, {
    data: { title, bpmn_xml: simpleXml },
  });
  expect(created.ok()).toBeTruthy();
  const id = ((await created.json()) as { id: string }).id;

  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Таблица' }).click();
    const table = page.locator('.diagram-table');
    await expect(table).toBeVisible();
    await expect(table.getByRole('columnheader')).toHaveText([
      'Название',
      'Тип',
      'Нотация',
      'Изменена',
      'Владелец',
    ]);
    const row = table.locator('tbody tr', { hasText: title });
    await expect(row).toContainText('Процесс');
    // 1.8.5: плитка и таблица без скруглённых углов.
    await expect(table).toHaveCSS('border-radius', '0px');
    await expect(row).toContainText('BPMN 2.0');

    // Поиск фильтрует и в таблице.
    await page.getByLabel('Поиск по схемам').fill('таблица');
    await expect(table.locator('tbody tr')).toHaveCount(1);

    // Выбор вида переживает reload.
    await page.reload();
    await expect(page.locator('.diagram-table')).toBeVisible();

    await page.getByRole('button', { name: 'Плитка' }).click();
    await expect(page.locator('.diagram-grid')).toBeVisible();
    await expect(page.locator('.diagram-card').first()).toHaveCSS('border-radius', '0px');
  } finally {
    await request.delete(`${API}/diagrams/${id}`);
  }
});

test('тип схемы на карточке и в шапке (1.8.1)', async ({ page, request }) => {
  const suffix = Date.now();
  const processTitle = `E2E процесс ${suffix}`;
  const choreographyTitle = `E2E хореография ${suffix}`;
  const process = await request.post(`${API}/diagrams`, {
    data: { title: processTitle, bpmn_xml: simpleXml },
  });
  const choreography = await request.post(`${API}/diagrams`, {
    data: { title: choreographyTitle, bpmn_xml: choreographyXml },
  });
  expect(process.ok()).toBeTruthy();
  expect(choreography.ok()).toBeTruthy();
  const processId = ((await process.json()) as { id: string }).id;
  const choreographyId = ((await choreography.json()) as { id: string }).id;

  try {
    await page.goto('/');
    const processCard = page.locator('.diagram-card', { hasText: processTitle });
    const choreographyCard = page.locator('.diagram-card', { hasText: choreographyTitle });
    await expect(processCard.locator('.diagram-card__type')).toHaveText('Процесс · BPMN 2.0');
    await expect(choreographyCard.locator('.diagram-card__type')).toHaveText(
      'Хореография · BPMN 2.0',
    );

    await page.goto(`/d/${processId}`);
    await expect(page.locator('.page-head__meta')).toContainText('Процесс · BPMN 2.0');

    await page.goto(`/d/${choreographyId}`);
    await expect(page.locator('.page-head__meta')).toContainText('Хореография · BPMN 2.0');
  } finally {
    await request.delete(`${API}/diagrams/${processId}`);
    await request.delete(`${API}/diagrams/${choreographyId}`);
  }
});
