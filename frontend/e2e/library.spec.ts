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
    await expect(table.locator('thead th')).toHaveText([
      'Название',
      'Тип',
      'Нотация',
      'Папка',
      'Изменена',
      'Владелец',
      'Доступ',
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

test('папки, Drag&Drop, массовый перенос и корзина (1.8.4)', async ({ page, request }) => {
  const suffix = Date.now();
  const title = `E2E папка ${suffix}`;
  const draggedTitle = `E2E drag ${suffix}`;
  const folderName = `Папка ${suffix}`;
  const childName = `Дочерняя ${suffix}`;
  const created = await request.post(`${API}/diagrams`, { data: { title } });
  const dragged = await request.post(`${API}/diagrams`, { data: { title: draggedTitle } });
  expect(created.ok()).toBeTruthy();
  expect(dragged.ok()).toBeTruthy();
  const id = ((await created.json()) as { id: string }).id;
  const draggedId = ((await dragged.json()) as { id: string }).id;

  page.on('dialog', (dialog) => void dialog.accept());

  try {
    await page.goto('/');
    await page.getByRole('button', { name: '+ Папка' }).click();
    await page.getByLabel('Название папки').fill(folderName);
    await page
      .getByRole('dialog', { name: 'Новая папка' })
      .getByRole('button', { name: 'Сохранить' })
      .click();
    const folderCard = page.locator('.folder-card', { hasText: folderName });
    await expect(folderCard).toBeVisible();

    // Схема перетаскивается прямо в карточку папки.
    await page.locator('.diagram-card', { hasText: draggedTitle }).dragTo(folderCard);
    await expect(page.locator('.diagram-card', { hasText: draggedTitle })).toContainText(
      folderName,
    );

    // Вложенная папка создаётся внутри текущей и перетаскивается к родителю.
    await page.locator('.folder-card__open', { hasText: folderName }).click();
    await page.getByRole('button', { name: '+ Папка' }).click();
    await page.getByLabel('Название папки').fill(childName);
    await page
      .getByRole('dialog', { name: 'Новая папка' })
      .getByRole('button', { name: 'Сохранить' })
      .click();
    const childCard = page.locator('.folder-card', { hasText: childName });
    await expect(childCard).toBeVisible();
    await page.getByRole('button', { name: /Все схемы/ }).click();
    await expect(page.locator('.folder-card', { hasText: folderName })).toBeVisible();

    const card = page.locator('.diagram-card', { hasText: title });
    await page.getByRole('button', { name: 'Выбрать несколько' }).click();
    await card.getByLabel(`Выбрать ${title}`).check();
    await page.getByLabel('Папка назначения').click();
    await page.getByRole('option', { name: folderName }).click();
    await page.getByRole('button', { name: 'Перенести' }).click();
    await expect(card).toContainText(folderName);

    // Поиск по папке находит схему, даже если в названии папки нет.
    await page.getByLabel('Поиск по схемам').fill(folderName);
    await expect(page.locator('.diagram-card', { hasText: title })).toHaveCount(1);
    await page.getByLabel('Поиск по схемам').fill('');

    await card.getByLabel(`Выбрать ${title}`).check();
    await page.getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect(page.locator('.diagram-card', { hasText: title })).toHaveCount(0);

    await page.locator('.library-crumbs__trash').click();
    const trashedCard = page.locator('.diagram-card', { hasText: title });
    await expect(trashedCard).toBeVisible();
    await trashedCard.getByLabel(`Выбрать ${title}`).check();
    await page.getByRole('button', { name: 'Восстановить' }).click();
    await expect(page.locator('.diagram-card', { hasText: title })).toHaveCount(0);

    await page.getByRole('button', { name: '← К схемам' }).click();
    await expect(page.locator('.diagram-card', { hasText: title })).toBeVisible();
  } finally {
    await request.delete(`${API}/diagrams/${id}`);
    await request.delete(`${API}/diagrams/${draggedId}`);
    const folders = (await (await request.get(`${API}/folders`)).json()) as {
      id: string;
      name: string;
    }[];
    for (const folder of folders.filter(
      (item) => item.name === folderName || item.name === childName,
    )) {
      await request.delete(`${API}/folders/${folder.id}`);
    }
  }
});

test('папку можно перетащить в другую папку (1.8.6)', async ({ page, request }) => {
  const suffix = Date.now();
  const sourceName = `Источник ${suffix}`;
  const targetName = `Приёмник ${suffix}`;
  const source = await request.post(`${API}/folders`, { data: { name: sourceName } });
  const target = await request.post(`${API}/folders`, { data: { name: targetName } });
  expect(source.ok()).toBeTruthy();
  expect(target.ok()).toBeTruthy();
  const sourceId = ((await source.json()) as { id: string }).id;
  const targetId = ((await target.json()) as { id: string }).id;

  try {
    await page.goto('/');
    const sourceCard = page.locator('.folder-card', { hasText: sourceName });
    const targetCard = page.locator('.folder-card', { hasText: targetName });
    await expect(sourceCard).toBeVisible();
    await sourceCard.dragTo(targetCard);

    await page.locator('.folder-card__open', { hasText: targetName }).click();
    await expect(page.locator('.folder-card', { hasText: sourceName })).toBeVisible();
  } finally {
    await request.delete(`${API}/folders/${targetId}`);
    await request.delete(`${API}/folders/${sourceId}`);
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
    await expect(page.locator('.app-topbar__diagram-meta')).toContainText('Процесс · BPMN 2.0');

    await page.goto(`/d/${choreographyId}`);
    await expect(page.locator('.app-topbar__diagram-meta')).toContainText('Хореография · BPMN 2.0');
  } finally {
    await request.delete(`${API}/diagrams/${processId}`);
    await request.delete(`${API}/diagrams/${choreographyId}`);
  }
});
