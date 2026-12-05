export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'bpmn-studio.theme';

/** Событие смены темы: на него подписан холст, чтобы фон менялся вместе с UI. */
export const THEME_EVENT = 'bpmn-studio.theme-change';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

/** Сохранённая тема важнее системной настройки; мусор в хранилище игнорируем. */
export function resolveTheme(stored: unknown, prefersDark: boolean): Theme {
  if (isTheme(stored)) {
    return stored;
  }
  return prefersDark ? 'dark' : 'light';
}

export function applyTheme(theme: Theme, root: HTMLElement): void {
  root.dataset['theme'] = theme;
}

/** Тема, действующая сейчас: по ней же выбирается фон холста. */
export function currentTheme(): Theme {
  if (typeof document === 'undefined') {
    return 'light';
  }
  const value = document.documentElement.dataset['theme'];
  return isTheme(value) ? value : 'light';
}

export function nextTheme(current: Theme): Theme {
  return current === 'light' ? 'dark' : 'light';
}

export function loadTheme(): Theme {
  if (typeof window === 'undefined') {
    return 'light';
  }
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  return resolveTheme(stored, prefersDark);
}

export function saveTheme(theme: Theme): void {
  window.localStorage.setItem(THEME_STORAGE_KEY, theme);
}

/**
 * Единая точка смены темы: применяет её к документу, запоминает и оповещает
 * подписчиков (холст редактора). Так тема интерфейса и фон холста не расходятся.
 */
export function setTheme(theme: Theme): void {
  applyTheme(theme, document.documentElement);
  saveTheme(theme);
  window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: theme }));
}
