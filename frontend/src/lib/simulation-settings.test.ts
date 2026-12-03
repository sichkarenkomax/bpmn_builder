import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SIMULATION_MANUAL,
  SIMULATION_MANUAL_STORAGE_KEY,
  loadSimulationManual,
  saveSimulationManual,
} from './simulation-settings';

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

describe('simulation-settings', () => {
  it('ручной выбор ветки включён по умолчанию', () => {
    expect(DEFAULT_SIMULATION_MANUAL).toBe(true);
    expect(loadSimulationManual(memoryStorage())).toBe(true);
    expect(loadSimulationManual(null)).toBe(true);
  });

  it('настройка сохраняется и читается обратно', () => {
    const storage = memoryStorage();
    expect(saveSimulationManual(false, storage)).toBe(false);
    expect(storage.getItem(SIMULATION_MANUAL_STORAGE_KEY)).toBe('off');
    expect(loadSimulationManual(storage)).toBe(false);
  });

  it('ошибки хранилища не ломают редактор', () => {
    const broken = {
      getItem: () => {
        throw new Error('readonly');
      },
      setItem: () => {
        throw new Error('readonly');
      },
    } as unknown as Storage;
    expect(loadSimulationManual(broken)).toBe(DEFAULT_SIMULATION_MANUAL);
    expect(saveSimulationManual(false, broken)).toBe(false);
  });
});
