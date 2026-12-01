import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

/**
 * 1.6.3: хореография открывается без потери участников, рисует дорожки,
 * создаёт задачи из палитры и сохраняется настоящим `bpmn:choreography`.
 */

function newDiagramId(page: { url: () => string }): string {
  return page.url().split('/d/')[1] ?? '';
}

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
    await expect(
      page.locator('.djs-palette [data-action="create-sub-choreography"]'),
    ).toBeVisible();
    // В хореографии есть события, шлюзы и артефакты, но нет задачи/пула процесса.
    await expect(page.locator('.djs-palette [data-action="create.start-event"]')).toBeVisible();
    await expect(page.locator('.djs-palette [data-action="create.end-event"]')).toBeVisible();
    await expect(
      page.locator('.djs-palette [data-action="create.exclusive-gateway"]'),
    ).toBeVisible();
    await expect(page.locator('.djs-palette [data-action="create.task"]')).toHaveCount(0);
    await expect(
      page.locator('.djs-palette [data-action="create.participant-expanded"]'),
    ).toHaveCount(0);

    // У задачи хореографии нет свойств задачи процесса.
    await first.click();
    const inspector = page.locator('.inspector');
    await expect(inspector.getByText('Задача хореографии', { exact: true })).toBeVisible();
    await expect(inspector.getByText('Участники', { exact: true })).toBeVisible();
    await expect(inspector.getByText('Покупатель → Поставщик', { exact: true })).toBeVisible();
    await expect(inspector.getByLabel('Инициатор')).toHaveValue('Participant_1');
    await expect(inspector.getByLabel('Инициирующее сообщение')).toHaveValue('Заказ');
    await inspector.getByLabel('Инициатор').selectOption('Participant_2');
    await inspector.getByLabel('Инициирующее сообщение').fill('Запрос');
    await inspector.getByLabel('Сообщение-ответ').fill('Ответ');
    await expect(first.locator('text', { hasText: '↩ Ответ' })).toHaveCount(1);

    // Участники редактируются целиком: имена меняются во всех задачах.
    await page.getByRole('button', { name: 'Участники', exact: true }).click();
    const participantsDialog = page.getByRole('dialog', { name: 'Участники хореографии' });
    await participantsDialog.getByLabel('Название участника 1').fill('Клиент');
    await participantsDialog.getByRole('button', { name: 'Сохранить участников' }).click();
    await expect(first.locator('text', { hasText: 'Клиент' })).toHaveCount(1);
    // Инициатор выделен стрелкой, подписью и белой дорожкой; получатель серый.
    await expect(first.locator('text', { hasText: '▶ Поставщик' })).toHaveCount(1);
    await expect(first.locator('text', { hasText: 'инициатор' })).toHaveCount(1);
    // Внешние углы задачи остаются скруглёнными: полосы рисуются путём, не rect.
    const topBand = first.locator('path[data-bs-band-fill="top"]');
    await expect(topBand).toHaveCount(1);
    await expect(topBand).toHaveAttribute('d', /Q/);

    // Участника можно переименовать прямо с холста двойным кликом по дорожке.
    const bandBox = await first.locator('[data-bs-participant-id]').first().boundingBox();
    await page.mouse.dblclick(
      (bandBox?.x ?? 0) + (bandBox?.width ?? 0) / 2,
      (bandBox?.y ?? 0) + (bandBox?.height ?? 0) / 2,
    );
    const nameDialog = page.getByRole('dialog', { name: 'Название участника' });
    await expect(nameDialog.getByLabel('Имя участника')).toHaveValue('Клиент');
    await nameDialog.getByLabel('Имя участника').fill('Заказчик');
    await nameDialog.getByRole('button', { name: 'Сохранить имя' }).click();
    await expect(first.locator('text', { hasText: 'Заказчик' })).toHaveCount(1);
    await expect(inspector.getByText('Атрибуты', { exact: true })).toHaveCount(0);
    await expect(inspector.getByText('Поведение', { exact: true })).toHaveCount(0);
    // Задаче хореографии нельзя назначить тип задачи процесса: ни в ПКМ-меню,
    // ни кнопкой context pad.
    await expect(page.locator('.djs-context-pad [data-action="replace"]')).toHaveCount(0);
    const box = await first.boundingBox();
    await first.dispatchEvent('contextmenu', {
      bubbles: true,
      clientX: (box?.x ?? 0) + (box?.width ?? 0) / 2,
      clientY: (box?.y ?? 0) + (box?.height ?? 0) / 2,
    });
    await expect(page.getByRole('menuitem', { name: 'Сменить тип' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Свои типы задач процесса в хореографии не нужны.
    await expect(page.getByRole('button', { name: 'Свои элементы' })).toHaveCount(0);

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
    await expect(added.locator('text', { hasText: 'Заказчик' })).toHaveCount(1);

    // События в хореографии допустимы и должны переживать сохранение.
    await page.locator('.djs-palette [data-action="create.start-event"]').click();
    await page.locator('.djs-container').click({ position: { x: 700, y: 420 } });
    const withEvent = await page
      .locator('[data-element-id]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-element-id')));
    const eventId = withEvent.find((id) => id && !afterIds.includes(id));
    expect(eventId).toBeTruthy();
    await expect(page.locator(`[data-element-id="${eventId}"]`).first()).toBeVisible();

    await page.keyboard.press('ControlOrMeta+s');
    await expect
      .poll(async () => (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text(), {
        timeout: 15_000,
      })
      .toContain('name="Запрос"');

    const savedXml = await (await request.get(`${API}/diagrams/${diagram.id}/bpmn`)).text();
    expect(savedXml).toContain('<bpmn:choreography');
    expect(savedXml).toContain('<bpmn:participantRef>Participant_1</bpmn:participantRef>');
    expect(savedXml).toContain('initiatingParticipantRef="Participant_2"');
    expect(savedXml).toContain('name="Заказчик"');
    expect(savedXml).toContain('<bpmn:messageFlowRef>');
    expect(savedXml).toMatch(/<bpmn:message[^>]*name="Запрос"/);
    expect(savedXml).toMatch(/<bpmn:message[^>]*name="Ответ"/);
    expect(savedXml).toContain('messageRef=');
    expect(savedXml).not.toContain('bs:choreo');
    expect(savedXml.match(/<bpmn:choreographyTask/g)).toHaveLength(3);
    expect(savedXml).toContain('<bpmn:startEvent');

    await page.reload();
    await expect(page.locator('[data-element-id="ChoreographyTask_1"]').first()).toBeVisible();
    await expect(page.locator(`[data-element-id="${eventId}"]`).first()).toBeVisible();
    const restored = page.locator(`[data-element-id="${newId}"]`).first();
    await expect(restored).toBeVisible();
    await expect(restored).toContainText('Задача хореографии');
    await expect(restored.locator('text', { hasText: 'Заказчик' })).toHaveCount(1);
    const taskBox = await page
      .locator('[data-element-id="ChoreographyTask_1"]')
      .first()
      .boundingBox();
    expect(taskBox).not.toBeNull();
    await page.mouse.click(
      (taskBox?.x ?? 0) + (taskBox?.width ?? 0) - 20,
      (taskBox?.y ?? 0) + (taskBox?.height ?? 0) / 2,
    );
    await expect(inspector.getByLabel('Инициатор')).toHaveValue('Participant_2');
    await expect(inspector.getByLabel('Инициирующее сообщение')).toHaveValue('Запрос');
    await expect(inspector.getByLabel('Сообщение-ответ')).toHaveValue('Ответ');
    await expect(
      page
        .locator('[data-element-id="ChoreographyTask_1"]')
        .first()
        .locator('text', { hasText: 'Заказчик' }),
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

test('создание схемы: выбор типа вместо шаблонов', async ({ page, request }) => {
  await page.goto('/d/new');
  await expect(page.getByText('Шаблон', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Создать демо-процесс' })).toHaveCount(0);
  await expect(page.getByLabel('Тип схемы')).toBeVisible();

  await page.getByLabel('Тип схемы').selectOption('choreography');
  await page.getByRole('button', { name: 'Создать', exact: true }).click();
  await expect(page).toHaveURL(/\/d\/[\w-]+/);
  await expect(page.locator('.djs-palette [data-action="create-choreography-task"]')).toBeVisible();

  const id = newDiagramId(page);
  if (id) {
    await request.delete(`${API}/diagrams/${id}`);
  }
});
