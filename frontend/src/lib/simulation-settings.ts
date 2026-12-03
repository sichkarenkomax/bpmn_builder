/**
 * Глобальные настройки симуляции: ручной выбор ветки по умолчанию.
 *
 * Панель симуляции показывает чекбокс; значение по умолчанию берётся отсюда.
 * Включённый режим останавливает прогон на шлюзе до вычисления условий, чтобы
 * пользователь сам выбрал поток. Сам выбор хранится в отчёте прогона (`choices`),
 * а не в localStorage.
 */

export const SIMULATION_MANUAL_STORAGE_KEY = 'bpmn-studio.simulation-manual';
export const DEFAULT_SIMULATION_MANUAL = true;

function safeStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.localStorage;
}

export function loadSimulationManual(storage: Storage | null = safeStorage()): boolean {
  if (!storage) {
    return DEFAULT_SIMULATION_MANUAL;
  }
  try {
    const raw = storage.getItem(SIMULATION_MANUAL_STORAGE_KEY);
    return raw === null ? DEFAULT_SIMULATION_MANUAL : raw === 'on';
  } catch {
    return DEFAULT_SIMULATION_MANUAL;
  }
}

export function saveSimulationManual(
  enabled: boolean,
  storage: Storage | null = safeStorage(),
): boolean {
  if (storage) {
    try {
      storage.setItem(SIMULATION_MANUAL_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // Приватный режим: настройка просто не сохранится.
    }
  }
  return enabled;
}
