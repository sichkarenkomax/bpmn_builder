import { expect, test } from '@playwright/test';

const API = '/api/v1';

const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_1" name="Задача" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="160" y="120" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

test('версии: причина, закрепление, удаление и срок хранения (4.7.2)', async ({
  page,
  request,
}) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E retention ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  try {
    await page.goto(`/d/${diagram.id}`);
    await expect(page.locator('[data-element-id="Task_1"]').first()).toBeVisible();
    await page.getByRole('button', { name: 'История версий' }).click();
    const dialog = page.getByRole('dialog', { name: 'История версий' });
    await expect(dialog).toBeVisible();

    const name = dialog.getByLabel('Название версии');
    await name.fill('Первая');
    await dialog.getByRole('button', { name: 'Создать версию' }).click();
    await name.fill('Вторая');
    await dialog.getByRole('button', { name: 'Создать версию' }).click();
    await expect(dialog.locator('.version')).toHaveCount(3);
    await expect(dialog.locator('.version').first()).toContainText('вручную');

    const first = dialog.locator('.version').nth(1);
    await first.getByRole('button', { name: 'Закрепить' }).click();
    await expect(first).toContainText('закреплена');
    await expect(first.getByRole('button', { name: 'Удалить' })).toBeDisabled();

    await first.getByRole('button', { name: 'Открепить' }).click();
    page.once('dialog', (confirmation) => confirmation.accept());
    await first.getByRole('button', { name: 'Удалить' }).click();
    await expect(dialog.locator('.version')).toHaveCount(2);

    await dialog.getByRole('button', { name: 'Закрыть' }).click();
    await page.getByRole('button', { name: 'Настройки схемы' }).first().click();
    const settings = page.getByRole('dialog', { name: 'Настройки схемы' });
    await settings.getByLabel('Хранить версии, дней').fill('30');
    await settings.getByLabel('Максимум версий').fill('40');
    await settings.getByRole('button', { name: 'Сохранить' }).click();
    await expect(settings).not.toBeVisible();

    await page.getByRole('button', { name: 'Настройки схемы' }).first().click();
    const reopened = page.getByRole('dialog', { name: 'Настройки схемы' });
    await expect(reopened.getByLabel('Хранить версии, дней')).toHaveValue('30');
    await expect(reopened.getByLabel('Максимум версий')).toHaveValue('40');
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});
