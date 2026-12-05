import { expect, test } from '@playwright/test';

/** 6.2: p95 открытия схемы на 1000 задач. Запуск: PERF=1 npm run bench:large */

const API = '/api/v1';
const PASSWORD = 'correct-horse-battery';
const OPEN_P95_LIMIT_MS = 8000;

function largeXml(tasks: number): string {
  const shapes: string[] = [];
  const edges: string[] = [];
  const nodes: string[] = [
    '<bpmn:startEvent id="Start" name="Старт" />',
    '<bpmn:endEvent id="End" name="Конец" />',
  ];
  const flows: string[] = [];
  for (let index = 0; index < tasks; index += 1) {
    const id = `Task_${index}`;
    const previous = index === 0 ? 'Start' : `Task_${index - 1}`;
    const x = 100 + (index % 20) * 160;
    const y = 100 + Math.floor(index / 20) * 140;
    nodes.push(`<bpmn:task id="${id}" name="Задача ${index}" />`);
    flows.push(
      `<bpmn:sequenceFlow id="Flow_${index}" sourceRef="${previous}" targetRef="${id}" />`,
    );
    shapes.push(
      `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="100" height="80" /></bpmndi:BPMNShape>`,
    );
  }
  flows.push(`<bpmn:sequenceFlow id="Flow_End" sourceRef="Task_${tasks - 1}" targetRef="End" />`);
  shapes.push(
    '<bpmndi:BPMNShape id="Start_di" bpmnElement="Start"><dc:Bounds x="30" y="120" width="36" height="36" /></bpmndi:BPMNShape>',
    `<bpmndi:BPMNShape id="End_di" bpmnElement="End"><dc:Bounds x="${100 + (tasks % 20) * 160}" y="${100 + Math.floor(tasks / 20) * 140}" width="36" height="36" /></bpmndi:BPMNShape>`,
  );
  for (let index = 0; index <= tasks; index += 1) {
    const sx = index === 0 ? 66 : 100 + ((index - 1) % 20) * 160 + 100;
    const sy = index === 0 ? 138 : 100 + Math.floor((index - 1) / 20) * 140 + 40;
    const tx = index === tasks ? sx + 100 : 100 + (index % 20) * 160;
    const ty = index === tasks ? sy : 100 + Math.floor(index / 20) * 140 + 40;
    edges.push(
      `<bpmndi:BPMNEdge id="Flow_${index}_di" bpmnElement="Flow_${index}"><di:waypoint x="${sx}" y="${sy}" /><di:waypoint x="${tx}" y="${ty}" /></bpmndi:BPMNEdge>`,
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_Perf" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_Perf" isExecutable="false">${nodes.join('')}${flows.join('')}</bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Perf"><bpmndi:BPMNPlane id="BPMNPlane_Perf" bpmnElement="Process_Perf">${shapes.join('')}${edges.join('')}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

test('открытие схемы на 1000 задач укладывается в p95', async ({ page, request }) => {
  test.skip(!process.env.PERF, 'тяжёлый замер: PERF=1 npm run bench:large');
  test.setTimeout(120_000);

  const email = `e2e-perf-${Date.now()}@example.com`;
  const registered = await request.post(`${API}/auth/register`, {
    data: { email, password: PASSWORD, display_name: 'E2E Perf' },
  });
  expect(registered.ok()).toBeTruthy();
  const session = (await registered.json()) as { token: string; user: object };
  const headers = { Authorization: `Bearer ${session.token}` };
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E perf ${Date.now()}`, bpmn_xml: largeXml(1000) },
    headers,
    timeout: 60_000,
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  await page.addInitScript(
    ([token, user]) => {
      localStorage.setItem('bpmn-studio.token', token);
      localStorage.setItem('bpmn-studio.user', user);
    },
    [session.token, JSON.stringify(session.user)] as const,
  );

  try {
    const samples: number[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const started = Date.now();
      await page.goto(`/d/${diagram.id}`);
      await expect(page.locator('[data-testid="diagram-editor"]')).toHaveAttribute(
        'data-ready',
        'true',
        { timeout: 30_000 },
      );
      samples.push(Date.now() - started);
    }
    samples.sort((left, right) => left - right);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1] ?? samples[0];
    console.warn(`1000 задач: открытие p95=${p95} ms, замеры=${samples.join('/')} ms`);
    expect(p95).toBeLessThan(OPEN_P95_LIMIT_MS);
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`, { headers });
  }
});
