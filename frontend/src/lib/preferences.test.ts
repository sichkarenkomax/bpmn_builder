import { beforeEach, describe, expect, it } from 'vitest';

import { applyPreferences, collectPreferences, PREFERENCE_KEYS } from './preferences';
import { THEME_STORAGE_KEY } from './theme';

describe('личные настройки (4.18)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('собирает только известные ключи и пропускает пустые', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    window.localStorage.setItem('чужой-ключ', 'значение');

    const snapshot = collectPreferences();
    expect(snapshot[THEME_STORAGE_KEY]).toBe('dark');
    expect(snapshot['чужой-ключ']).toBeUndefined();
    expect(Object.keys(snapshot).every((key) => PREFERENCE_KEYS.includes(key))).toBe(true);
  });

  it('переносит снимок в браузер и не стирает локальные ключи без сервера', () => {
    window.localStorage.setItem('bpmn-studio.autosave', '120');

    const applied = applyPreferences({
      [THEME_STORAGE_KEY]: 'dark',
      'bpmn-studio.shortcuts': '{"save":"Ctrl+S"}',
      неизвестный: 'игнор',
    });

    expect(applied).toContain(THEME_STORAGE_KEY);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(window.localStorage.getItem('bpmn-studio.shortcuts')).toBe('{"save":"Ctrl+S"}');
    expect(window.localStorage.getItem('bpmn-studio.autosave')).toBe('120');
    expect(window.localStorage.getItem('неизвестный')).toBeNull();
    expect(document.documentElement.dataset['theme']).toBe('dark');
  });
});
