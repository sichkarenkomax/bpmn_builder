import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

/** 1.8.1: тип схемы виден на карточке библиотеки и в шапке редактора. */

const API = '/api/v1';
const simpleXml = readFileSync(new URL('./fixtures/simple.bpmn', import.meta.url), 'utf8');
const choreographyXml = readFileSync(
  new URL('./fixtures/choreography.bpmn', import.meta.url),
  'utf8',
);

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
    await expect(page.locator('.page-head__meta')).toContainText('Процесс · BPMN 2.0');

    await page.goto(`/d/${choreographyId}`);
    await expect(page.locator('.page-head__meta')).toContainText('Хореография · BPMN 2.0');
  } finally {
    await request.delete(`${API}/diagrams/${processId}`);
    await request.delete(`${API}/diagrams/${choreographyId}`);
  }
});
