import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * 1.6.2: свой тип в палитре, стандартный узел с bs:custom-type, шаблон
 * camunda:properties, reload, экспорт/импорт набора и удаление типа без
 * потери уже нарисованного элемента.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sampleXml = readFileSync(resolve(here, 'fixtures/simple.bpmn'), 'utf8');
const API = '/api/v1';

async function openProperties(page: Page, element: Locator) {
  const box = await element.boundingBox();
  await element.dispatchEvent('contextmenu', {
    bubbles: true,
    clientX: (box?.x ?? 0) + (box?.width ?? 0) / 2,
    clientY: (box?.y ?? 0) + (box?.height ?? 0) / 2,
  });
  await page.getByRole('menuitem', { name: 'Свойства элемента' }).click();
}

test('свой элемент: палитра, XML, reload, экспорт/импорт и удаление типа', async ({
  page,
  request,
}) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E custom type ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  try {
    await page.goto(`/d/${diagram.id}`);
    await expect(page.locator('[data-element-id="Task_Review"]').first()).toBeVisible();

    // Создаём тип через явную кнопку «Свои элементы» в блоке «Вставка».
    await page.getByRole('button', { name: 'Свои элементы' }).click();
    const dialog = page.getByRole('dialog', { name: 'Свои элементы' });
    await dialog.getByRole('button', { name: '+ Добавить тип' }).click();
    await dialog.getByLabel('Название', { exact: true }).fill('Согласование');
    await dialog.getByLabel('Базовый узел').click();
    await dialog.getByRole('option', { name: 'Пользовательская задача' }).click();
    await dialog.getByLabel('Название нового элемента').fill('Согласовать');
    await dialog.getByRole('button', { name: 'Добавить свойство' }).click();
    await dialog.getByLabel('Имя свойства шаблона').fill('sla');
    await dialog.getByLabel('Значение свойства шаблона').fill('4h');
    await dialog.getByRole('button', { name: 'Сохранить набор' }).click();
    await expect(dialog).toBeHidden();

    const paletteEntry = page.locator('.djs-palette [data-action="create-custom-custom-type"]');
    await expect(paletteEntry).toBeVisible();
    await expect(paletteEntry).toHaveAttribute('aria-label', 'Согласование');

    // Клик по плитке включает создание, клик по холсту ставит узел.
    const beforeIds = await page
      .locator('[data-element-id]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-element-id')));
    await paletteEntry.click();
    await page.locator('.djs-container').click({ position: { x: 620, y: 320 } });
    const afterIds = await page
      .locator('[data-element-id]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-element-id')));
    const newId = afterIds.find((id) => id && !beforeIds.includes(id));
    expect(newId).toBeTruthy();
    const shape = page.locator(`[data-element-id="${newId}"]`).first();
    await expect(shape).toBeVisible();
    await expect(shape).toContainText('Согласовать');

    await openProperties(page, shape);
    const customTypeField = page
      .locator('.inspector label')
      .filter({ hasText: 'Свой тип' })
      .locator('output');
    await expect(customTypeField).toHaveText('Согласование');

    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/diagrams/${diagram.id}/bpmn`) &&
          response.request().method() === 'PUT' &&
          response.ok(),
      ),
      page.keyboard.press('ControlOrMeta+s'),
    ]);

    let savedXml = await (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text();
    expect(savedXml).toContain('<bpmn:userTask');
    expect(savedXml).toContain('bs:custom-type="custom-type"');
    expect(savedXml).toContain('name="Согласовать"');
    expect(savedXml).toContain('<camunda:property name="sla" value="4h"');

    // Перезагрузка: палитра и элемент на месте, тип читается из bs:custom-type.
    await page.reload();
    await expect(page.locator('[data-action="create-custom-custom-type"]')).toBeVisible();
    const reloadedShape = page.locator(`[data-element-id="${newId}"]`).first();
    await expect(reloadedShape).toBeVisible();
    await openProperties(page, reloadedShape);
    await expect(
      page.locator('.inspector label').filter({ hasText: 'Свой тип' }).locator('output'),
    ).toHaveText('Согласование');

    // Выгружаем набор и удаляем тип: XML и нарисованный узел должны остаться.
    await page.getByRole('button', { name: 'Свои элементы' }).click();
    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Экспорт' }).click();
    const downloadPath = await (await downloadPromise).path();
    expect(downloadPath).toBeTruthy();
    const exported = JSON.parse(readFileSync(downloadPath!, 'utf8')) as {
      version: number;
      types: { id: string; name: string }[];
    };
    expect(exported).toMatchObject({
      version: 1,
      types: [{ id: 'custom-type', name: 'Согласование' }],
    });

    await dialog.getByRole('button', { name: 'Удалить тип' }).click();
    await dialog.getByRole('button', { name: 'Сохранить набор' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-action="create-custom-custom-type"]')).toHaveCount(0);
    await expect(reloadedShape).toBeVisible();
    await expect(
      page.locator('.inspector label').filter({ hasText: 'Свой тип' }).locator('output'),
    ).toContainText('не найден');

    savedXml = await (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text();
    expect(savedXml).toContain('bs:custom-type="custom-type"');
    expect(savedXml).toContain('name="Согласовать"');

    // При открытии XML без типа в реестре показываем предупреждение, но узел
    // остаётся стандартным BPMN-элементом, а не теряется.
    await page.reload();
    await expect(page.getByText(/Неизвестные свои типы: custom-type/)).toBeVisible();
    const unknownShape = page.locator(`[data-element-id="${newId}"]`).first();
    await expect(unknownShape).toBeVisible();
    await openProperties(page, unknownShape);
    await expect(
      page.locator('.inspector label').filter({ hasText: 'Свой тип' }).locator('output'),
    ).toContainText('не найден');

    // Импорт возвращает тип в палитру; элементы не дублируются и не меняются.
    await page.getByRole('button', { name: 'Свои элементы' }).click();
    await dialog.locator('input[type="file"]').setInputFiles(downloadPath!);
    await expect(dialog.getByText(/Импортировано типов: 1/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Сохранить набор' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-action="create-custom-custom-type"]')).toBeVisible();
    await expect(
      page.locator('.inspector label').filter({ hasText: 'Свой тип' }).locator('output'),
    ).toHaveText('Согласование');

    savedXml = await (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text();
    expect(savedXml).toContain('bs:custom-type="custom-type"');
    expect(savedXml.match(/<bpmn:userTask/g)).toHaveLength(2);
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});
