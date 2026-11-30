import { expect, test } from '@playwright/test';

/**
 * 4.1/4.2: вход и регистрация через UI, сохранение сессии и выход.
 * Уникальный email на прогон, чтобы тест можно было повторять на живой БД.
 */
test('регистрация, сессия после перезагрузки, выход и повторный вход', async ({ page }) => {
  const email = `e2e-auth-${Date.now()}@example.com`;
  const password = 'correct-horse-battery';
  const name = 'E2E Пользователь';

  await page.goto('/auth');
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();

  await page.getByRole('button', { name: 'Нет учётной записи? Зарегистрироваться' }).click();
  await expect(page.getByRole('heading', { name: 'Регистрация' })).toBeVisible();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Имя').fill(name);
  await page.getByLabel('Пароль').fill(password);
  await page.getByRole('button', { name: 'Зарегистрироваться' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.locator('.app-rail__account-name')).toHaveText(name);

  // Сессия в localStorage переживает перезагрузку.
  await page.reload();
  await expect(page.locator('.app-rail__account-name')).toHaveText(name);
  const token = await page.evaluate(() => localStorage.getItem('bpmn-studio.token'));
  expect(token).toBeTruthy();

  // Выход очищает сессию и возвращает на страницу входа.
  await page.getByRole('button', { name: 'Выйти' }).click();
  await expect(page).toHaveURL('/auth');
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('bpmn-studio.token'))).toBeNull();

  // Повторный вход тем же пользователем.
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(password);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.app-rail__account-name')).toHaveText(name);

  // Неверный пароль показывает ошибку и не пускает дальше.
  await page.getByRole('button', { name: 'Выйти' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill('wrong-password');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('alert')).toContainText('неверный');
  await expect(page).toHaveURL('/auth');
});
