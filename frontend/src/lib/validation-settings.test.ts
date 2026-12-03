import { describe, expect, it } from 'vitest';

import {
  DEFAULT_GATEWAY_BRANCH_CONDITION,
  DEFAULT_VALIDATION_MODE,
  DEFAULT_VALIDATION_STRICT,
  DEFAULT_VALIDATION_STYLE,
  loadDisabledStyleRules,
  loadGatewayBranchCondition,
  loadGatewayBranchConditionOverride,
  loadValidationMode,
  loadValidationStrict,
  loadValidationStrictOverride,
  loadValidationStyle,
  loadValidationStyleOverride,
  parseValidationMode,
  saveDisabledStyleRules,
  saveGatewayBranchCondition,
  saveValidationMode,
  saveValidationStrict,
  saveValidationStyle,
} from './validation-settings';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: () => null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

describe('validation-settings', () => {
  it('по умолчанию проверяет после сохранения', () => {
    expect(loadValidationMode(memoryStorage())).toBe(DEFAULT_VALIDATION_MODE);
    expect(loadValidationMode(null)).toBe(DEFAULT_VALIDATION_MODE);
    expect(parseValidationMode(null)).toBe(DEFAULT_VALIDATION_MODE);
    expect(parseValidationMode('garbage')).toBe(DEFAULT_VALIDATION_MODE);
    // Явно сохранённый авторежим не должен подменяться дефолтом.
    expect(parseValidationMode('after-save')).toBe('after-save');
  });

  it('режим «только по требованию» сохраняется и читается обратно', () => {
    const storage = memoryStorage();
    expect(saveValidationMode('manual', storage)).toBe('manual');
    expect(storage.getItem('bpmn-studio.validation-mode')).toBe('manual');
    expect(loadValidationMode(storage)).toBe('manual');
  });

  it('набор рекомендаций включён, а строгий режим выключен по умолчанию', () => {
    const storage = memoryStorage();
    expect(loadValidationStyle(storage)).toBe(DEFAULT_VALIDATION_STYLE);
    expect(loadValidationStrict(storage)).toBe(DEFAULT_VALIDATION_STRICT);
    expect(loadValidationStyle(null)).toBe(DEFAULT_VALIDATION_STYLE);
    expect(loadValidationStrict(null)).toBe(DEFAULT_VALIDATION_STRICT);
  });

  it('настройки рекомендаций сохраняются и читаются обратно', () => {
    const storage = memoryStorage();
    expect(saveValidationStyle(false, storage)).toBe(false);
    expect(saveValidationStrict(true, storage)).toBe(true);
    expect(storage.getItem('bpmn-studio.validation-style')).toBe('off');
    expect(storage.getItem('bpmn-studio.validation-strict')).toBe('on');
    expect(loadValidationStyle(storage)).toBe(false);
    expect(loadValidationStrict(storage)).toBe(true);
  });

  it('без явной настройки переопределения не отправляются', () => {
    const storage = memoryStorage();
    expect(loadValidationStyleOverride(storage)).toBeUndefined();
    expect(loadValidationStrictOverride(storage)).toBeUndefined();
  });

  it('явное переопределение отличается от значения по умолчанию', () => {
    const storage = memoryStorage();
    saveValidationStyle(true, storage);
    saveValidationStrict(false, storage);
    expect(loadValidationStyleOverride(storage)).toBe(true);
    expect(loadValidationStrictOverride(storage)).toBe(false);
  });

  it('режим проверки ветки по умолчанию — по условию', () => {
    const storage = memoryStorage();
    expect(loadGatewayBranchCondition(storage)).toBe(DEFAULT_GATEWAY_BRANCH_CONDITION);
    expect(loadGatewayBranchConditionOverride(storage)).toBeUndefined();
  });

  it('режим проверки ветки сохраняется и читается обратно', () => {
    const storage = memoryStorage();
    expect(saveGatewayBranchCondition('name', storage)).toBe('name');
    expect(loadGatewayBranchCondition(storage)).toBe('name');
    expect(loadGatewayBranchConditionOverride(storage)).toBe('name');
  });

  it('отдельные рекомендации сохраняются как список выключенных', () => {
    const storage = memoryStorage();
    expect(loadDisabledStyleRules(storage)).toEqual([]);
    expect(saveDisabledStyleRules(['BPMN-STYLE-003', 'мусор', 'BPMN-STYLE-001'], storage)).toEqual([
      'BPMN-STYLE-001',
      'BPMN-STYLE-003',
    ]);
    expect(loadDisabledStyleRules(storage)).toEqual(['BPMN-STYLE-001', 'BPMN-STYLE-003']);

    storage.setItem('bpmn-studio.validation-style-rules', '{bad json');
    expect(loadDisabledStyleRules(storage)).toEqual([]);
  });

  it('броски хранилища не ломают редактор', () => {
    const broken = {
      getItem: () => {
        throw new Error('readonly');
      },
      setItem: () => {
        throw new Error('readonly');
      },
    } as unknown as Storage;
    expect(loadValidationMode(broken)).toBe(DEFAULT_VALIDATION_MODE);
    expect(saveValidationMode('manual', broken)).toBe('manual');
    expect(loadValidationStyle(broken)).toBe(DEFAULT_VALIDATION_STYLE);
    expect(loadValidationStrict(broken)).toBe(DEFAULT_VALIDATION_STRICT);
    expect(saveValidationStyle(false, broken)).toBe(false);
    expect(saveValidationStrict(true, broken)).toBe(true);
  });
});
