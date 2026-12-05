import { expect, test } from '@playwright/test';

const API = '/api/v1';

const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_1" name="Задача" />
    <bpmn:task id="Task_2" name="Вторая" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_1" targetRef="Task_2" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="160" y="120" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="360" y="120" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="260" y="160" /><di:waypoint x="360" y="160" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

// 1×1 PNG: браузер должен отрисовать его в предпросмотре.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);

test('ссылка на элементе и вложения схемы (4.8)', async ({ page, request }) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E links ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  try {
    await page.goto(`/d/${diagram.id}`);
    const task = page.locator('[data-element-id="Task_1"]').first();
    await expect(task).toBeVisible();
    await task.click();
    if (!(await page.locator('.inspector').isVisible())) {
      await page.getByRole('button', { name: 'Свойства', exact: true }).click();
    }

    const linkInput = page.getByRole('textbox', { name: 'Ссылка', exact: true });
    await linkInput.fill('https://example.com/spec');
    await linkInput.press('Enter');

    const pin = page.locator('.editor-link-pin');
    await expect(pin).toBeVisible();
    await expect(pin).toHaveAttribute('href', 'https://example.com/spec');
    await expect(pin).toHaveAttribute('target', '_blank');

    await expect
      .poll(
        async () =>
          (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text().then((xml) => xml),
        { timeout: 10_000 },
      )
      .toContain('bs:link="https://example.com/spec"');

    await page.getByRole('button', { name: 'Вложения' }).click();
    const dialog = page.getByRole('dialog', { name: 'Вложения' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Файл вложения').setInputFiles({
      name: 'pixel.png',
      mimeType: 'image/png',
      buffer: png,
    });

    const item = dialog.locator('.attachment').first();
    await expect(item).toContainText('pixel.png');
    await item.getByRole('button', { name: 'Открыть' }).click();
    await expect(dialog.locator('.attachments__preview img')).toBeVisible();

    page.once('dialog', (confirmation) => confirmation.accept());
    await item.getByRole('button', { name: 'Удалить' }).click();
    await expect(dialog.locator('.attachment')).toHaveCount(0);
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});
