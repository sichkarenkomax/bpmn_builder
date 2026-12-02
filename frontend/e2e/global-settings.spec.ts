import { expect, test, type APIRequestContext } from '@playwright/test';

const API = '/api/v1';

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false"><bpmn:task id="Task_1" name="Задача" /></bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="200" y="200" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

async function createDiagram(request: APIRequestContext) {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E settings ${Date.now()}`, bpmn_xml: xml },
  });
  expect(created.ok()).toBeTruthy();
  return (await created.json()) as { id: string };
}

test('тема по умолчанию действует на схему без bs:theme (1.9.3)', async ({ page, request }) => {
  await page.goto('/settings');
  await page.getByLabel('Схемы без собственной темы открываются в теме').click();
  await page.getByRole('option', { name: 'Цветная' }).click();

  const diagram = await createDiagram(request);
  try {
    await page.goto(`/d/${diagram.id}`);
    await page.getByRole('button', { name: 'Тема', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Тема оформления' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('input[name="diagram-theme"][value="colored"]')).toBeChecked();

    // Явный выбор ч/б сохраняется в XML и перекрывает настройку по умолчанию.
    await dialog.locator('input[name="diagram-theme"][value="mono"]').check();
    await dialog.getByRole('button', { name: 'Закрыть' }).click();
    // Версию в CRDT-комнате материализует сервер (4.4), ручной PUT выключен.
    await expect
      .poll(async () => await (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text())
      .toContain('bs:theme="mono"');
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});

test('глобальные настройки в рельсе задают значения по умолчанию', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Настройки' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible();
  await expect(page.locator('.app-topbar__current')).toHaveText('Настройки');

  const autosave = page.getByLabel('Период сохранения на сервер, секунд');
  await expect(autosave).toHaveValue('180');
  await autosave.fill('45');
  await autosave.press('Enter');
  await expect(page.locator('.settings-saved')).toHaveText('Сохранено');

  await expect(page.getByLabel('Когда проверять')).toContainText('Только по требованию');
  await page.getByLabel('Markdown-панель в документации элемента').uncheck();
  await page.getByLabel('Левая кнопка на пустом холсте').click();
  await page.getByRole('option', { name: 'Перемещение холста' }).click();

  // Горячие клавиши настраиваются только здесь.
  await expect(page.getByRole('button', { name: 'Изменить' }).first()).toBeVisible();

  const diagram = await createDiagram(request);
  try {
    await page.goto(`/d/${diagram.id}`);
    await page.getByRole('button', { name: 'Настройки схемы' }).click();
    const settings = page.getByRole('dialog', { name: 'Настройки схемы' });
    await expect(settings).toBeVisible();
    await settings.getByRole('tab', { name: 'Вид' }).click();

    // Схема без переопределений видит глобальные значения.
    await expect(settings.getByLabel('Период сохранения на сервер, секунд')).toHaveValue('45');
    await expect(settings.getByLabel('Markdown-панель в документации элемента')).not.toBeChecked();
    await expect(settings.getByLabel('Левая кнопка на пустом холсте')).toContainText(
      'Перемещение холста',
    );
    await expect(settings.getByRole('button', { name: 'Изменить' })).toHaveCount(0);

    // Переопределение живёт только в этой схеме.
    const schemaAutosave = settings.getByLabel('Период сохранения на сервер, секунд');
    await schemaAutosave.fill('30');
    await schemaAutosave.press('Enter');
    await settings.getByRole('button', { name: 'Готово' }).click();

    await page.reload();
    await page.getByRole('button', { name: 'Настройки схемы' }).click();
    await page
      .getByRole('dialog', { name: 'Настройки схемы' })
      .getByRole('tab', { name: 'Вид' })
      .click();
    await expect(
      page
        .getByRole('dialog', { name: 'Настройки схемы' })
        .getByLabel('Период сохранения на сервер, секунд'),
    ).toHaveValue('30');

    await page
      .getByRole('dialog', { name: 'Настройки схемы' })
      .getByRole('button', { name: 'Сбросить для схемы' })
      .click();
    await expect(
      page
        .getByRole('dialog', { name: 'Настройки схемы' })
        .getByLabel('Период сохранения на сервер, секунд'),
    ).toHaveValue('45');

    await page.goto('/settings');
    await expect(page.getByLabel('Период сохранения на сервер, секунд')).toHaveValue('45');
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});
