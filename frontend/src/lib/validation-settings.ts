/** Когда редактор проверяет схему: автоматически после сохранения или по кнопке. */

export type ValidationMode = 'after-save' | 'manual';

export const VALIDATION_MODE_STORAGE_KEY = 'bpmn-studio.validation-mode';
export const VALIDATION_STYLE_STORAGE_KEY = 'bpmn-studio.validation-style';
export const VALIDATION_STRICT_STORAGE_KEY = 'bpmn-studio.validation-strict';
export const VALIDATION_BRANCH_CONDITION_STORAGE_KEY = 'bpmn-studio.validation-branch-condition';
export const VALIDATION_STYLE_RULES_STORAGE_KEY = 'bpmn-studio.validation-style-rules';
export const DEFAULT_VALIDATION_MODE: ValidationMode = 'manual';
export const DEFAULT_VALIDATION_STYLE = true;
export const DEFAULT_VALIDATION_STRICT = false;

/** Чем считается заполненная ветка шлюза для BPMN-GATEWAY-001. */
export type GatewayBranchCondition = 'expression' | 'name';
export const DEFAULT_GATEWAY_BRANCH_CONDITION: GatewayBranchCondition = 'expression';

export function parseValidationMode(raw: string | null): ValidationMode {
  if (raw === 'manual' || raw === 'after-save') {
    return raw;
  }
  return DEFAULT_VALIDATION_MODE;
}

export function loadValidationMode(storage: Storage | null = safeStorage()): ValidationMode {
  if (!storage) {
    return DEFAULT_VALIDATION_MODE;
  }
  try {
    return parseValidationMode(storage.getItem(VALIDATION_MODE_STORAGE_KEY));
  } catch {
    return DEFAULT_VALIDATION_MODE;
  }
}

export function saveValidationMode(
  mode: ValidationMode,
  storage: Storage | null = safeStorage(),
): ValidationMode {
  if (storage) {
    try {
      storage.setItem(VALIDATION_MODE_STORAGE_KEY, mode);
    } catch {
      // Настройка не критична: приватный режим не должен ломать редактор.
    }
  }
  return mode;
}

/** Включён ли набор рекомендаций BPMN-STYLE-* (по умолчанию включён). */
export function loadValidationStyle(storage: Storage | null = safeStorage()): boolean {
  if (!storage) {
    return DEFAULT_VALIDATION_STYLE;
  }
  try {
    const raw = storage.getItem(VALIDATION_STYLE_STORAGE_KEY);
    return raw === null ? DEFAULT_VALIDATION_STYLE : raw === 'on';
  } catch {
    return DEFAULT_VALIDATION_STYLE;
  }
}

/** Пользователь явно включал/выключал набор; `undefined` — как в конфиге сервера. */
export function loadValidationStyleOverride(
  storage: Storage | null = safeStorage(),
): boolean | undefined {
  if (!storage) {
    return undefined;
  }
  try {
    const raw = storage.getItem(VALIDATION_STYLE_STORAGE_KEY);
    return raw === null ? undefined : raw === 'on';
  } catch {
    return undefined;
  }
}

export function saveValidationStyle(
  enabled: boolean,
  storage: Storage | null = safeStorage(),
): boolean {
  if (storage) {
    try {
      storage.setItem(VALIDATION_STYLE_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // Настройка не критична.
    }
  }
  return enabled;
}

/** Строгий режим: рекомендации показываются как предупреждения. */
export function loadValidationStrict(storage: Storage | null = safeStorage()): boolean {
  if (!storage) {
    return DEFAULT_VALIDATION_STRICT;
  }
  try {
    return storage.getItem(VALIDATION_STRICT_STORAGE_KEY) === 'on';
  } catch {
    return DEFAULT_VALIDATION_STRICT;
  }
}

/** Пользователь явно включал строгий режим; `undefined` — как в конфиге. */
export function loadValidationStrictOverride(
  storage: Storage | null = safeStorage(),
): boolean | undefined {
  if (!storage) {
    return undefined;
  }
  try {
    const raw = storage.getItem(VALIDATION_STRICT_STORAGE_KEY);
    return raw === null ? undefined : raw === 'on';
  } catch {
    return undefined;
  }
}

/** Пользователь явно выбирал режим ветки; `undefined` — как в конфиге. */
/** Отдельные выключенные рекомендации BPMN-STYLE-* (id правил). */
export function loadDisabledStyleRules(storage: Storage | null = safeStorage()): string[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(VALIDATION_STYLE_RULES_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return [
      ...new Set(
        parsed.filter(
          (item): item is string => typeof item === 'string' && /^BPMN-STYLE-\d{3}$/.test(item),
        ),
      ),
    ].sort();
  } catch {
    return [];
  }
}

export function saveDisabledStyleRules(
  ruleIds: Iterable<string>,
  storage: Storage | null = safeStorage(),
): string[] {
  const next = [...new Set([...ruleIds].filter((item) => /^BPMN-STYLE-\d{3}$/.test(item)))].sort();
  if (storage) {
    try {
      storage.setItem(VALIDATION_STYLE_RULES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Настройка не критична.
    }
  }
  return next;
}

export function loadGatewayBranchConditionOverride(
  storage: Storage | null = safeStorage(),
): GatewayBranchCondition | undefined {
  if (!storage) {
    return undefined;
  }
  try {
    const raw = storage.getItem(VALIDATION_BRANCH_CONDITION_STORAGE_KEY);
    if (raw === 'expression' || raw === 'name') {
      return raw;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function loadGatewayBranchCondition(
  storage: Storage | null = safeStorage(),
): GatewayBranchCondition {
  if (!storage) {
    return DEFAULT_GATEWAY_BRANCH_CONDITION;
  }
  try {
    const raw = storage.getItem(VALIDATION_BRANCH_CONDITION_STORAGE_KEY);
    return raw === 'name' ? 'name' : DEFAULT_GATEWAY_BRANCH_CONDITION;
  } catch {
    return DEFAULT_GATEWAY_BRANCH_CONDITION;
  }
}

export function saveGatewayBranchCondition(
  mode: GatewayBranchCondition,
  storage: Storage | null = safeStorage(),
): GatewayBranchCondition {
  if (storage) {
    try {
      storage.setItem(VALIDATION_BRANCH_CONDITION_STORAGE_KEY, mode);
    } catch {
      // Настройка не критична.
    }
  }
  return mode;
}

export function saveValidationStrict(
  strict: boolean,
  storage: Storage | null = safeStorage(),
): boolean {
  if (storage) {
    try {
      storage.setItem(VALIDATION_STRICT_STORAGE_KEY, strict ? 'on' : 'off');
    } catch {
      // Настройка не критична.
    }
  }
  return strict;
}

function safeStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.localStorage;
}
