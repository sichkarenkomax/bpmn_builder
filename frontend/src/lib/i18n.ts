import { EN } from './i18n-en';

/**
 * Локализация интерфейса (ru/en). Ключ перевода — русский текст, поэтому
 * русская локаль всегда возвращает исходную строку, а английская берёт
 * перевод из `i18n-en.ts` и при отсутствии ключа оставляет русский текст.
 */
export type Locale = 'ru' | 'en';

export const LOCALE_STORAGE_KEY = 'bpmn-studio.locale';
export const LOCALE_EVENT = 'bpmn-studio.locale-change';

export function isLocale(value: unknown): value is Locale {
  return value === 'ru' || value === 'en';
}

function readStoredLocale(): Locale {
  if (typeof window === 'undefined') {
    return 'ru';
  }
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : 'ru';
  } catch {
    return 'ru';
  }
}

let currentLocale: Locale = readStoredLocale();

export function getLocale(): Locale {
  return currentLocale;
}

export function applyLocale(locale: Locale, root: HTMLElement = document.documentElement): void {
  root.lang = locale === 'en' ? 'en' : 'ru';
  root.dataset['locale'] = locale;
}

export function setLocale(locale: Locale): void {
  currentLocale = locale;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Приватный режим: язык остаётся на текущую вкладку.
  }
  if (typeof document !== 'undefined') {
    applyLocale(locale);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<Locale>(LOCALE_EVENT, { detail: locale }));
  }
}

/** Перевод строки: `t('Сохранить')`, шаблоны — `t('Схем: {0}', { 0: count })`. */
export function t(text: string, vars?: Record<string | number, unknown>): string {
  const template = currentLocale === 'en' ? (EN[text] ?? text) : text;
  if (!vars) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}
