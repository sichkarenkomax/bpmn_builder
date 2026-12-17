import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const API = process.env.E2E_API_URL ?? 'http://127.0.0.1/api/v1';
const APP = process.env.E2E_BASE_URL ?? 'http://127.0.0.1';
const frames = mkdtempSync(join(tmpdir(), 'bpmn-demo-'));

// Скрипт запускается только на локальном стенде и отправляет в API demo-схему
// из репозитория. Никакие пользовательские файлы и секреты не читаются:
// адрес API обязан быть loopback, иначе скрипт отказывается работать.
function assertLocalApi(value) {
  const url = new URL(value);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error(`demo-gif: API должен быть локальным, получен ${url.origin}`);
  }
  return value;
}

const API_LOCAL = assertLocalApi(API);
const xml = readFileSync(resolve(root, 'frontend/e2e/fixtures/pool.bpmn'), 'utf8');

async function session() {
  const email = process.env.FLOC_EMAIL;
  const password = process.env.FLOC_PASSWORD;
  if (email && password) {
    const response = await fetch(`${API_LOCAL}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!response.ok) {
      throw new Error(`Не удалось войти: ${response.status}`);
    }
    return response.json();
  }
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const response = await fetch(`${API_LOCAL}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: `demo-gif-${suffix}@example.com`,
      password: 'demo-gif-password',
      display_name: 'Демо FLOC',
    }),
  });
  if (!response.ok) {
    throw new Error(
      'Не удалось создать демо-пользователя (регистрация закрыта?). Задайте FLOC_EMAIL и FLOC_PASSWORD.',
    );
  }
  return response.json();
}

const { token, user } = await session();
const auth = { authorization: `Bearer ${token}` };
const created = await fetch(`${API_LOCAL}/diagrams`, {
  method: 'POST',
  headers: { ...auth, 'content-type': 'application/json' },
  body: JSON.stringify({ title: 'Демо: обработка заявки', bpmn_xml: xml }),
});
if (!created.ok) {
  throw new Error(`Не удалось создать демо-диаграмму: ${created.status}`);
}
const diagram = await created.json();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(
  ({ value, profile }) => {
    globalThis.localStorage.setItem('bpmn-studio.token', value);
    globalThis.localStorage.setItem('bpmn-studio.user', JSON.stringify(profile));
    globalThis.localStorage.setItem('bpmn-studio.locale', 'ru');
    globalThis.localStorage.setItem('bpmn-studio.theme', 'light');
  },
  { value: token, profile: user },
);

let shot = 0;
const capture = async () => {
  await page.screenshot({ path: join(frames, `${String(shot).padStart(2, '0')}.png`) });
  shot += 1;
};

try {
  await page.goto(`${APP}/`);
  await page.locator('.diagram-card__title').first().waitFor({ state: 'visible' });
  await capture();

  await page.goto(`${APP}/d/${diagram.id}`);
  const task = page.locator('[data-element-id="Task_Review"]').first();
  await task.waitFor({ state: 'visible' });
  await page.waitForTimeout(600);
  await capture();

  await task.click();
  await page.waitForTimeout(500);
  await capture();

  await page.getByRole('button', { name: 'Экспорт', exact: true }).click();
  await page.getByRole('dialog', { name: 'Экспорт диаграммы' }).waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  await capture();
} finally {
  await browser.close();
  await fetch(`${API_LOCAL}/diagrams/${diagram.id}`, {
    method: 'DELETE',
    headers: auth,
  });
}

execFileSync(
  'uv',
  [
    'run',
    '--project',
    resolve(root, 'backend'),
    'python',
    resolve(here, 'make_gif.py'),
    frames,
    resolve(root, 'docs/assets/demo.gif'),
  ],
  { stdio: 'inherit' },
);
