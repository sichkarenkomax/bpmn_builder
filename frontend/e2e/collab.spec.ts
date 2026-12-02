import { expect, test } from '@playwright/test';

/**
 * 4.4: совместное редактирование. Правка названия задачи в одной вкладке
 * доходит до второй через CRDT-комнату, а сервер сохраняет сходящийся XML
 * новой версией — без клиентского PUT.
 */

const API = '/api/v1';

const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  id="Definitions_1"
                  targetNamespace="http://bpmn-studio.dev/schema">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_1" name="Задача" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="200" y="200" width="120" height="90" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

test('совместное редактирование: правка доходит до второго и сохраняется (4.4)', async ({
  browser,
  request,
}) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E collab ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext();
  const first = await firstContext.newPage();
  const second = await secondContext.newPage();

  try {
    await first.goto(`/d/${diagram.id}`);
    await second.goto(`/d/${diagram.id}`);
    await expect(first.locator('[data-element-id="Task_1"]').first()).toBeVisible();
    await expect(second.locator('[data-element-id="Task_1"]').first()).toBeVisible();

    // Первый редактор меняет название через инспектор.
    await first.locator('[data-element-id="Task_1"]').first().click();
    await first.getByRole('textbox', { name: 'Название' }).fill('Согласовано');

    // Второй видит изменение без перезагрузки страницы.
    await expect(second.locator('[data-element-id="Task_1"]').first()).toContainText(
      'Согласовано',
      {
        timeout: 20_000,
      },
    );

    // Сервер сохранил сходящийся XML сам, из CRDT-документа.
    await expect
      .poll(
        async () => {
          const response = await request.get(`${API}/diagrams/${diagram.id}/bpmn`);
          return await response.text();
        },
        { timeout: 20_000 },
      )
      .toContain('Согласовано');
  } finally {
    await firstContext.close().catch(() => undefined);
    await secondContext.close().catch(() => undefined);
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});
