/**
 * 4.18: личные настройки на учётной записи.
 *
 * Источник правды для компонентов остаётся `localStorage` (быстро и работает
 * без сети). При входе снимок из учётной записи один раз переносится в
 * `localStorage`, а изменения отправляются на сервер с задержкой. Настройки
 * конкретной схемы и командная раскладка сюда не входят: они приоритетнее
 * личных и живут отдельно.
 */

import { fetchUserPreferences, saveUserPreferences } from './api';
import { getStoredUser, getToken } from './auth';
import { AUTOSAVE_STORAGE_KEY } from './autosave';
import { isLocale, LOCALE_STORAGE_KEY, setLocale } from './i18n';
import { CUSTOM_TYPES_STORAGE_KEY } from './custom-types';
import { LIBRARY_PREFS_KEY } from './library-view';
import { MARKDOWN_TOOLBAR_STORAGE_KEY } from './markdown-settings';
import { PORTAL_DEFAULTS_STORAGE_KEY } from './portal-defaults';
import { RESIZE_DEFAULTS_STORAGE_KEY } from './resize-defaults';
import { SHORTCUTS_STORAGE_KEY } from './shortcuts';
import { SIMULATION_MANUAL_STORAGE_KEY } from './simulation-settings';
import { STYLE_DEFAULTS_STORAGE_KEY } from './style-palette';
import { applyTheme, isTheme, THEME_EVENT, THEME_STORAGE_KEY } from './theme';
import { TYPE_PALETTE_STORAGE_KEY } from './type-palette';
import {
  VALIDATION_BRANCH_CONDITION_STORAGE_KEY,
  VALIDATION_MODE_STORAGE_KEY,
  VALIDATION_STRICT_STORAGE_KEY,
  VALIDATION_STYLE_RULES_STORAGE_KEY,
  VALIDATION_STYLE_STORAGE_KEY,
} from './validation-settings';

export const MOUSE_MODE_STORAGE_KEY = 'bpmn-studio.mouse-mode';

/** Чьи настройки сейчас лежат в браузере: при смене аккаунта чистим личные. */
const PREFERENCES_OWNER_KEY = 'bpmn-studio.preferences-owner';

/** Ключи, которые принадлежат человеку, а не схеме или команде. */
export const PREFERENCE_KEYS: readonly string[] = [
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  LIBRARY_PREFS_KEY,
  SHORTCUTS_STORAGE_KEY,
  AUTOSAVE_STORAGE_KEY,
  MOUSE_MODE_STORAGE_KEY,
  PORTAL_DEFAULTS_STORAGE_KEY,
  RESIZE_DEFAULTS_STORAGE_KEY,
  SIMULATION_MANUAL_STORAGE_KEY,
  MARKDOWN_TOOLBAR_STORAGE_KEY,
  TYPE_PALETTE_STORAGE_KEY,
  STYLE_DEFAULTS_STORAGE_KEY,
  CUSTOM_TYPES_STORAGE_KEY,
  VALIDATION_MODE_STORAGE_KEY,
  VALIDATION_STYLE_STORAGE_KEY,
  VALIDATION_STRICT_STORAGE_KEY,
  VALIDATION_BRANCH_CONDITION_STORAGE_KEY,
  VALIDATION_STYLE_RULES_STORAGE_KEY,
];

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Полный снимок личных настроек: ключ хранилища → сырое значение. */
export function collectPreferences(store: Storage | null = storage()): Record<string, string> {
  const values: Record<string, string> = {};
  if (!store) {
    return values;
  }
  for (const key of PREFERENCE_KEYS) {
    try {
      const value = store.getItem(key);
      if (value !== null) {
        values[key] = value;
      }
    } catch {
      // Приватный режим: пропускаем недоступное хранилище.
    }
  }
  return values;
}

/**
 * Переносит серверный снимок в локальное хранилище. Локальные ключи, которых
 * на сервере нет, не удаляются: пустой аккаунт не должен обнулять настройки.
 */
export function applyPreferences(
  values: Record<string, unknown>,
  store: Storage | null = storage(),
): string[] {
  if (!store) {
    return [];
  }
  const applied: string[] = [];
  for (const key of PREFERENCE_KEYS) {
    const value = values[key];
    if (typeof value !== 'string') {
      continue;
    }
    try {
      store.setItem(key, value);
      applied.push(key);
    } catch {
      // Квота или запрет записи: остальные ключи всё равно пробуем.
    }
  }
  if (applied.includes(LOCALE_STORAGE_KEY)) {
    const locale = store.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(locale)) {
      setLocale(locale);
    }
  }
  if (applied.includes(THEME_STORAGE_KEY)) {
    const theme = store.getItem(THEME_STORAGE_KEY);
    if (isTheme(theme) && typeof document !== 'undefined') {
      applyTheme(theme, document.documentElement);
      window.dispatchEvent(new CustomEvent<string>(THEME_EVENT, { detail: theme }));
    }
  }
  return applied;
}

/**
 * Вызывается до рендера приложения и сразу после входа: настройки переживают
 * смену браузера. При смене учётной записи личные ключи прежнего человека
 * удаляются, чтобы его тема и клавиши не достались следующему.
 */
export async function hydratePreferencesFromAccount(): Promise<boolean> {
  const token = getToken();
  if (!token) {
    return false;
  }
  const user = getStoredUser();
  try {
    const snapshot = await fetchUserPreferences();
    const store = storage();
    const ownerId = user?.id ?? '';
    const previous = store?.getItem(PREFERENCES_OWNER_KEY) ?? null;
    if (store && previous && ownerId && previous !== ownerId) {
      for (const key of PREFERENCE_KEYS) {
        store.removeItem(key);
      }
    }
    applyPreferences(snapshot.values);
    if (store && ownerId) {
      store.setItem(PREFERENCES_OWNER_KEY, ownerId);
    }
    return true;
  } catch {
    // Нет сети или сессия истекла — работаем на локальных значениях.
    return false;
  }
}

let pushTimer: number | null = null;

/** Отправляет снимок с задержкой: ползунок не должен забивать API. */
export function syncPreferencesToAccount(): void {
  if (!getToken()) {
    return;
  }
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
  }
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void saveUserPreferences(collectPreferences()).catch(() => {
      // Настройки уже в localStorage: следующий удачный вызов догонит сервер.
    });
  }, 700);
}

export function cancelPreferenceSync(): void {
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
}

/** Немедленная отправка снимка: нужна перед перезагрузкой после смены языка. */
export async function flushPreferencesToAccount(): Promise<void> {
  if (!getToken()) {
    return;
  }
  cancelPreferenceSync();
  await saveUserPreferences(collectPreferences()).catch(() => {
    // Локальный язык уже сохранён; сервер догонит при следующем изменении.
  });
}
