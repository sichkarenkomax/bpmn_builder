import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

/**
 * 1.6.3: хореография открывается без потери участников, рисует дорожки,
 * создаёт задачи из палитры и сохраняется настоящим `bpmn:choreography`.
 */

const here = dirname(fileURLToPath(import.meta.url));
const choreographyXml = readFileSync(resolve(here, 'fixtures/choreography.bpmn'), 'utf8');
const API = '/api/v1';

test('хореография: дорожки участников, палитра, сохранение и reload', async ({ page, request }) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E choreography ${Date.now()}`, bpmn_xml: choreographyXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  try {
    await page.goto(`/d/${diagram.id}`);
    const first = page.locator('[data-element-id="ChoreographyTask_1"]').first();
    await expect(first).toBeVisible();
    await expect(first.locator('text', { hasText: 'Покупатель' })).toHaveCount(1);
    await expect(first.locator('text', { hasText: 'Поставщик' })).toHaveCount(1);

    const paletteEntry = page.locator('.djs-palette [data-action="create-choreography-task"]');
    await expect(paletteEntry).toBeVisible();

    const beforeIds = await page
      .locator('[data-element-id]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-element-id')));
    await paletteEntry.click();
    await page.locator('.djs-container').click({ position: { x: 640, y: 380 } });
    const afterIds = await page
      .locator('[data-element-id]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-element-id')));
    const newId = afterIds.find((id) => id && !beforeIds.includes(id));
    expect(newId).toBeTruthy();
    const added = page.locator(`[data-element-id="${newId}"]`).first();
    await expect(added).toBeVisible();
    await expect(added.locator('text', { hasText: 'Покупатель' })).toHaveCount(1);

    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/diagrams/${diagram.id}/bpmn`) &&
          response.request().method() === 'PUT' &&
          response.ok(),
      ),
      page.keyboard.press('ControlOrMeta+s'),
    ]);

    const savedXml = await (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text();
    expect(savedXml).toContain('<bpmn:choreography');
    expect(savedXml).toContain('<bpmn:participantRef>Participant_1</bpmn:participantRef>');
    expect(savedXml).toContain('initiatingParticipantRef="Participant_1"');
    expect(savedXml).toContain('<bpmn:messageFlowRef>');
    expect(savedXml).not.toContain('bs:choreo');
    expect(savedXml.match(/<bpmn:choreographyTask/g)).toHaveLength(3);

    await page.reload();
    await expect(page.locator('[data-element-id="ChoreographyTask_1"]').first()).toBeVisible();
    const restored = page.locator(`[data-element-id="${newId}"]`).first();
    await expect(restored).toBeVisible();
    await expect(restored).toContainText('Задача хореографии');
    await expect(restored.locator('text', { hasText: 'Покупатель' })).toHaveCount(1);
    await expect(
      page
        .locator('[data-element-id="ChoreographyTask_1"]')
        .first()
        .locator('text', { hasText: 'Покупатель' }),
    ).toHaveCount(1);

    const simulation = await request.post(`${API}/diagrams/${diagram.id}/simulate`, {
      data: {},
    });
    expect(simulation.status()).toBe(400);
    expect((await simulation.json()).detail.code).toBe('ChoreographyNotExecutable');
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});
