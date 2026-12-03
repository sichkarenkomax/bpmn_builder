import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * 1.6.1: текстовая заметка с Markdown — создание из context pad, правка в
 * свойствах, сохранение в `bs:markdown`, форматированный текст на холсте и
 * в SVG/PNG/PDF, plain-text fallback для других редакторов.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sampleXml = readFileSync(resolve(here, 'fixtures/simple.bpmn'), 'utf8');
const API = '/api/v1';
const MARKDOWN = '# Итог\n\n**Согласовать** с [юристом](https://example.com/law)';

async function openProperties(page: Page, element: Locator) {
  const box = await element.boundingBox();
  await element.dispatchEvent('contextmenu', {
    bubbles: true,
    clientX: (box?.x ?? 0) + (box?.width ?? 0) / 2,
    clientY: (box?.y ?? 0) + (box?.height ?? 0) / 2,
  });
  await page.getByRole('menuitem', { name: 'Свойства элемента' }).click();
}

test('Markdown-заметка: создание, правка, fallback, reload и экспорт', async ({
  page,
  request,
}) => {
  const created = await request.post(`${API}/diagrams`, {
    data: { title: `E2E annotation ${Date.now()}`, bpmn_xml: sampleXml },
  });
  expect(created.ok()).toBeTruthy();
  const diagram = (await created.json()) as { id: string };

  try {
    await page.goto(`/d/${diagram.id}`);
    const task = page.locator('[data-element-id="Task_Review"]').first();
    await expect(task).toBeVisible();
    await task.click();

    // Заметка создаётся явной кнопкой тулбара, а не только через context pad.
    await page.getByRole('button', { name: 'Заметка' }).click();
    // bpmn-js ставит заметку над задачей, иногда за верхней границей вьюпорта.
    await page.getByRole('button', { name: 'Вписать' }).click();
    const annotation = page.locator('[data-element-id^="TextAnnotation_"]').first();
    await expect(annotation).toBeVisible();
    await annotation.click({ button: 'right', force: true });
    await page.getByRole('menuitem', { name: 'Свойства элемента' }).click();

    const editor = page
      .locator('.inspector label')
      .filter({ hasText: 'Текст заметки (Markdown)' })
      .locator('textarea');
    await expect(editor).toBeVisible();
    await editor.fill(MARKDOWN);

    // На холсте штатный текст скрыт, а Markdown рисуется tspan-ами.
    const rendered = page
      .locator(`[data-element-id="${await annotation.getAttribute('data-element-id')}"]`)
      .locator('text[data-bs-markdown]');
    await expect(rendered).toBeVisible();
    await expect(rendered.locator('tspan[font-weight="bold"]').first()).toBeVisible();
    // Текст рисуется в локальных координатах .djs-visual, а не поверх
    // абсолютных bounds.x/y: иначе он уезжает вправо от самой заметки.
    const markdownBounds = await page.evaluate(() => {
      const note = document.querySelector('[data-element-id^="TextAnnotation_"]');
      const text = note?.querySelector('text[data-bs-markdown]');
      const frame = note?.querySelector('.djs-visual > rect');
      return text && frame
        ? { text: text.getBoundingClientRect(), frame: frame.getBoundingClientRect() }
        : null;
    });
    expect(markdownBounds).not.toBeNull();
    expect(markdownBounds!.text.left).toBeGreaterThanOrEqual(markdownBounds!.frame.left - 2);
    expect(markdownBounds!.text.left).toBeLessThan(markdownBounds!.frame.right);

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
    expect(savedXml).toContain('bs:markdown=');
    expect(savedXml).toContain('Согласовать');
    expect(savedXml).toContain('https://example.com/law');
    // Plain-text fallback: в bpmn:text нет Markdown-маркеров.
    expect(savedXml).not.toMatch(/<bpmn:text>\*\*Согласовать/);

    // Сервер материализует CRDT-комнату с дебаунсом 0.8 с; без паузы reload
    // успевает подхватить состояние до последней правки.
    await page.waitForTimeout(1500);

    // После перезагрузки форматирование и исходный Markdown на месте.
    await page.reload();
    const reloaded = page.locator('[data-element-id^="TextAnnotation_"]').first();
    await expect(reloaded).toBeVisible();
    await openProperties(page, reloaded);
    const reloadedEditor = page
      .locator('.inspector label')
      .filter({ hasText: 'Текст заметки (Markdown)' })
      .locator('textarea');
    await expect(reloadedEditor).toHaveValue(MARKDOWN);
    await expect(page.locator('text[data-bs-markdown]')).toBeVisible();

    // Экспорт: SVG содержит форматированный текст, PNG и PDF получаются из него.
    await page.getByRole('button', { name: 'Экспорт' }).click();
    const dialog = page.getByRole('dialog', { name: 'Экспорт диаграммы' });
    const svgDownload = page.waitForEvent('download');
    await dialog.getByRole('button', { name: /SVG/ }).click();
    const svgPath = await (await svgDownload).path();
    expect(svgPath).toBeTruthy();
    const svg = readFileSync(svgPath!, 'utf8');
    expect(svg).toContain('data-bs-markdown');
    expect(svg).toContain('font-weight="bold"');
    expect(svg).toContain('Согласовать');

    const pngDownload = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'PNG 1×' }).click();
    const pngPath = await (await pngDownload).path();
    expect(pngPath).toBeTruthy();
    expect(readFileSync(pngPath!).subarray(1, 4).toString()).toBe('PNG');

    const pdfDownload = page.waitForEvent('download');
    await dialog.getByRole('button', { name: /^PDF печать/ }).click();
    const pdfPath = await (await pdfDownload).path();
    expect(pdfPath).toBeTruthy();
    const pdfText = execFileSync('pdftotext', [pdfPath!, '-']).toString();
    expect(pdfText).toContain('Согласовать');

    // Пустая заметка удаляет расширение и возвращает обычный TextAnnotation.
    await page.keyboard.press('Escape');
    await openProperties(page, reloaded);
    await page
      .locator('.inspector label')
      .filter({ hasText: 'Текст заметки (Markdown)' })
      .locator('textarea')
      .fill('');
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/diagrams/${diagram.id}/bpmn`) &&
          response.request().method() === 'PUT' &&
          response.ok(),
      ),
      page.keyboard.press('ControlOrMeta+s'),
    ]);
    const cleared = await (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text();
    expect(cleared).not.toContain('bs:markdown=');
  } finally {
    await request.delete(`${API}/diagrams/${diagram.id}`);
  }
});
