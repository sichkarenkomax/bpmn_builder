import { expect, test } from '@playwright/test';

/**
 * 4.3: присутствие на диаграмме — второй участник виден в шапке, его курсор
 * двигается по холсту, а после закрытия вкладки имя и курсор исчезают.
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

test('присутствие: список онлайн и курсор второго участника (4.3)', async ({
  browser,
  request,
}) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E presence ${Date.now()}`, bpmn_xml: sampleXml },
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

    // Второй участник появляется у первого в шапке.
    const roster = first.locator('.presence-avatar');
    await expect(roster).toHaveCount(1);
    await expect(roster.first()).toHaveAttribute('title', 'Локальный пользователь');

    // Движение по холсту второго рисует у первого удалённый курсор.
    const canvas = second.locator('.canvas');
    const box = (await canvas.boundingBox())!;
    await second.mouse.move(box.x + 320, box.y + 220);
    await second.mouse.move(box.x + 360, box.y + 260, { steps: 6 });

    const cursor = first.locator('.presence-cursor');
    await expect(cursor).toHaveCount(1);
    await expect(cursor.locator('.presence-cursor__name')).toHaveText('Локальный пользователь');

    // Вкладка второго закрылась — имя и курсор пропали.
    await secondContext.close();
    await expect(roster).toHaveCount(0);
    await expect(cursor).toHaveCount(0);
  } finally {
    await firstContext.close().catch(() => undefined);
    await secondContext.close().catch(() => undefined);
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});
