import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

/** 1.5.19: порядок блоков свойств и размер панели запоминаются для пользователя. */

const here = dirname(fileURLToPath(import.meta.url));
const sampleXml = readFileSync(resolve(here, 'fixtures/simple.bpmn'), 'utf8');
const API = '/api/v1';
const STORAGE_KEY = 'bpmn-studio.properties-layout.v1';

test('до 1200 px свойства открываются поверх холста, как на мобильном', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1150, height: 900 });
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E properties narrow ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  try {
    await page.goto(`/d/${diagram.id}`);
    const task = page.locator('[data-element-id="Task_Review"]').first();
    await expect(task).toBeVisible();
    await task.click();

    const close = page.getByRole('button', { name: 'Закрыть свойства' });
    if (await close.isVisible()) {
      await close.click();
    }

    const canvas = page.locator('.djs-container');
    const before = await canvas.boundingBox();
    const inspector = page.locator('.inspector');
    // На узком окне панель не исчезает бесследно, а свёрнута в корешок.
    await expect(inspector).toBeHidden();
    const tab = page.getByRole('button', { name: 'Открыть свойства' });
    await expect(tab).toBeVisible();
    await tab.click();

    await expect(inspector).toBeVisible();
    expect(await inspector.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    expect((await canvas.boundingBox())?.width).toBe(before?.width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await close.click();
    await expect(inspector).toBeHidden();
    await expect(tab).toBeVisible();
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});

test('порядок блоков и ширина свойств переживают перезагрузку', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E properties ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  try {
    await page.goto(`/d/${diagram.id}`);
    await page.evaluate((key) => window.localStorage.removeItem(key), STORAGE_KEY);

    const selectTask = async () => {
      const task = page.locator('[data-element-id="Task_Review"]').first();
      await expect(task).toBeVisible();
      await task.click();
    };
    const sectionOrder = () =>
      page
        .locator('[data-inspector-section]')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-inspector-section')));

    await selectTask();
    expect(await sectionOrder()).toEqual([
      'element',
      'style',
      'attributes',
      'assignee',
      'behavior',
    ]);

    // Ручки перестановки есть только в явно включённом режиме.
    await expect(page.getByRole('button', { name: 'Перетащить «Стиль»' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Режим перестановки' }).click();

    // Ручка стоит в отведённом поле справа и не накрывает ввод.
    const nameField = page.locator('[data-inspector-field="name"]');
    const nameInput = await nameField.locator('input').boundingBox();
    const nameGrip = await nameField.locator('.inspector__grip').boundingBox();
    expect(nameInput).not.toBeNull();
    expect(nameGrip).not.toBeNull();
    expect((nameInput?.x ?? 0) + (nameInput?.width ?? 0)).toBeLessThanOrEqual(
      (nameGrip?.x ?? 0) + 1,
    );

    // Перетаскивание: «Стиль» встаёт на место «Элемента».
    const styleGrip = page.getByRole('button', { name: 'Перетащить «Стиль»' });
    await expect(styleGrip).toBeVisible();
    await styleGrip.dragTo(page.locator('[data-inspector-section="element"]'));
    await expect.poll(async () => (await sectionOrder())[0]).toBe('style');

    // Перезагрузка: раскладка пришла из localStorage.
    await page.reload();
    await selectTask();
    expect((await sectionOrder())[0]).toBe('style');

    // Высота по умолчанию — на всю доступную высоту; нижней ручки нет.
    const inspector = page.locator('.inspector');
    await expect(page.getByRole('button', { name: 'Изменить высоту панели свойств' })).toHaveCount(
      0,
    );
    const inspectorBox = await inspector.boundingBox();
    const workspaceBox = await page.locator('.workspace').boundingBox();
    expect(inspectorBox).not.toBeNull();
    expect(workspaceBox).not.toBeNull();
    expect(Math.abs((inspectorBox?.height ?? 0) - (workspaceBox?.height ?? 0))).toBeLessThan(2);

    // Тянем левую границу: панель становится шире, высота не меняется.
    const before = await inspector.boundingBox();
    expect(before).not.toBeNull();
    const handle = page.getByRole('button', { name: 'Изменить ширину панели свойств' });
    const handleBox = await handle.boundingBox();
    expect(handleBox).not.toBeNull();
    if (!before || !handleBox) {
      return;
    }
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(handleBox.x - 90, handleBox.y + 20, { steps: 5 });
    await page.mouse.up();

    const after = await inspector.boundingBox();
    expect(after?.width).toBeGreaterThan(before.width + 40);
    expect(after?.height).toBe(before.height);

    await page.reload();
    await selectTask();
    const restored = await inspector.boundingBox();
    expect(restored?.width).toBeGreaterThan(before.width + 40);
  } finally {
    await page.evaluate((key) => window.localStorage.removeItem(key), STORAGE_KEY);
  }
});
