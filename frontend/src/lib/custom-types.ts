import { t } from './i18n'; /**
 * Пользовательские элементы (1.6.2). Тип — это сохранённый в браузере набор
 * правил: стандартный BPMN-узел, название, категория палитры, SVG-иконка и
 * шаблон расширений. На холсте остаётся обычный BPMN-узел с атрибутом
 * `bs:custom-type`, поэтому удаление типа не ломает уже нарисованные элементы.
 */

export const CUSTOM_TYPES_STORAGE_KEY = 'bpmn-studio.custom-types';
export const CUSTOM_TYPE_ATTR = 'bs:custom-type';
export const CUSTOM_TYPES_VERSION = 1;

export interface CustomTypeProperty {
  name: string;
  value: string;
}

export interface CustomTypeTemplate {
  /** Название, с которым создаётся элемент; пусто — без подписи. */
  name: string;
  /** Шаблон camunda:properties, который получит новый элемент. */
  properties: CustomTypeProperty[];
}

export interface CustomType {
  id: string;
  name: string;
  category: string;
  baseType: string;
  /** SVG-разметка; пусто — стандартная иконка. */
  icon: string;
  template: CustomTypeTemplate;
}

export interface CustomTypeSet {
  version: number;
  types: CustomType[];
}

export interface CustomTypesParseResult {
  types: CustomType[];
  warnings: string[];
}

export const CUSTOM_BASE_TYPES: readonly { value: string; label: string }[] = [
  { value: 'bpmn:Task', label: t('Задача') },
  { value: 'bpmn:UserTask', label: t('Пользовательская задача') },
  { value: 'bpmn:ServiceTask', label: t('Сервисная задача') },
  { value: 'bpmn:ScriptTask', label: t('Скрипт-задача') },
  { value: 'bpmn:ManualTask', label: t('Ручная задача') },
  { value: 'bpmn:BusinessRuleTask', label: t('Задача бизнес-правила') },
  { value: 'bpmn:SendTask', label: t('Отправка сообщения') },
  { value: 'bpmn:ReceiveTask', label: t('Получение сообщения') },
  { value: 'bpmn:CallActivity', label: t('Вызов процесса') },
  { value: 'bpmn:SubProcess', label: t('Подпроцесс') },
  { value: 'bpmn:StartEvent', label: t('Стартовое событие') },
  { value: 'bpmn:EndEvent', label: t('Завершающее событие') },
  { value: 'bpmn:IntermediateCatchEvent', label: t('Промежуточное событие (ожидание)') },
  { value: 'bpmn:IntermediateThrowEvent', label: t('Промежуточное событие (отправка)') },
  { value: 'bpmn:ExclusiveGateway', label: t('Эксклюзивный шлюз') },
  { value: 'bpmn:InclusiveGateway', label: t('Инклюзивный шлюз') },
  { value: 'bpmn:ParallelGateway', label: t('Параллельный шлюз') },
  { value: 'bpmn:EventBasedGateway', label: t('Шлюз по событию') },
  { value: 'bpmn:DataObjectReference', label: t('Объект данных') },
  { value: 'bpmn:DataStoreReference', label: t('Хранилище данных') },
  { value: 'bpmn:TextAnnotation', label: t('Текстовая заметка') },
  { value: 'bpmn:Group', label: t('Группа') },
];

const BASE_TYPE_VALUES = new Set(CUSTOM_BASE_TYPES.map((item) => item.value));
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_NAME = 80;
const MAX_CATEGORY = 40;
const MAX_ICON = 20_000;
const MAX_PROPERTIES = 50;

const DEFAULT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#22242a" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 8v8M8 12h8"/></svg>`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Уникальный id для нового типа; существующие ID не меняются. */
export function nextCustomTypeId(existing: readonly CustomType[]): string {
  const used = new Set(existing.map((type) => type.id));
  if (!used.has('custom-type')) {
    return 'custom-type';
  }
  let index = 2;
  while (used.has(`custom-type-${index}`)) {
    index += 1;
  }
  return `custom-type-${index}`;
}

export function createCustomType(existing: readonly CustomType[]): CustomType {
  return {
    id: nextCustomTypeId(existing),
    name: '',
    category: t('Свои элементы'),
    baseType: 'bpmn:Task',
    icon: '',
    template: { name: '', properties: [] },
  };
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeProperties(raw: unknown): CustomTypeProperty[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: CustomTypeProperty[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      continue;
    }
    const name = cleanText(item['name'], MAX_NAME);
    if (!name) {
      continue;
    }
    result.push({ name, value: cleanText(item['value'], 5000) });
    if (result.length >= MAX_PROPERTIES) {
      break;
    }
  }
  return result;
}

function normalizeIcon(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const icon = raw.trim();
  if (!icon.toLowerCase().startsWith('<svg') || icon.length > MAX_ICON) {
    return '';
  }
  return icon;
}

/**
 * Приводит произвольный набор к безопасному виду. Кривые записи пропускаются
 * с предупреждением, чтобы один испорченный тип не блокировал весь импорт.
 */
export function normalizeCustomTypes(raw: unknown): CustomTypesParseResult {
  const warnings: string[] = [];
  if (!Array.isArray(raw)) {
    return { types: [], warnings: [t('Набор типов должен быть массивом.')] };
  }
  const types: CustomType[] = [];
  const used = new Set<string>();
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      warnings.push(t('Тип №{0} пропущен: ожидался объект.', { 0: index + 1 }));
      return;
    }
    const name = cleanText(item['name'], MAX_NAME);
    if (!name) {
      warnings.push(t('Тип №{0} пропущен: не указано название.', { 0: index + 1 }));
      return;
    }
    const baseType = cleanText(item['baseType'], 100);
    if (!BASE_TYPE_VALUES.has(baseType)) {
      warnings.push(
        t('Тип «{0}» пропущен: неизвестный базовый узел {1}.', {
          0: name,
          1: baseType || '(пусто)',
        }),
      );
      return;
    }
    const id = cleanText(item['id'], 80);
    if (!ID_PATTERN.test(id)) {
      warnings.push(
        t('Тип «{0}» пропущен: id должен состоять из латиницы, цифр и «-».', { 0: name }),
      );
      return;
    }
    if (used.has(id)) {
      warnings.push(t('Тип «{0}» пропущен: id «{1}» уже занят.', { 0: name, 1: id }));
      return;
    }
    const templateRaw = isRecord(item['template']) ? item['template'] : {};
    const templateName = cleanText(templateRaw['name'], MAX_NAME);
    types.push({
      id,
      name,
      category: cleanText(item['category'], MAX_CATEGORY) || t('Свои элементы'),
      baseType,
      icon: normalizeIcon(item['icon']),
      template: {
        name: templateName || name,
        properties: normalizeProperties(templateRaw['properties']),
      },
    });
    used.add(id);
  });
  return { types, warnings };
}

export function parseCustomTypeSet(raw: string | null): CustomTypesParseResult {
  if (!raw) {
    return { types: [], warnings: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { types: [], warnings: [t('Файл набора типов не является корректным JSON.')] };
  }
  if (Array.isArray(parsed)) {
    return normalizeCustomTypes(parsed);
  }
  if (!isRecord(parsed) || !Array.isArray(parsed['types'])) {
    return { types: [], warnings: [t('В файле нет массива types.')] };
  }
  return normalizeCustomTypes(parsed['types']);
}

export function serializeCustomTypeSet(types: readonly CustomType[]): string {
  const payload: CustomTypeSet = {
    version: CUSTOM_TYPES_VERSION,
    types: types.map((type) => ({
      ...type,
      template: {
        name: type.template.name,
        properties: type.template.properties.map((property) => ({ ...property })),
      },
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

function safeStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.localStorage;
}

export function loadCustomTypes(storage: Storage | null = safeStorage()): CustomType[] {
  if (!storage) {
    return [];
  }
  try {
    return parseCustomTypeSet(storage.getItem(CUSTOM_TYPES_STORAGE_KEY)).types;
  } catch {
    return [];
  }
}

export function saveCustomTypes(
  types: readonly CustomType[],
  storage: Storage | null = safeStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(CUSTOM_TYPES_STORAGE_KEY, serializeCustomTypeSet(types));
  } catch {
    // Приватный режим: реестр не сохранится, но редактор продолжит работать.
  }
}

export function readCustomTypeId(
  carrier:
    | {
        $attrs?: Record<string, string>;
      }
    | null
    | undefined,
): string {
  return carrier?.$attrs?.[CUSTOM_TYPE_ATTR] ?? '';
}

export function customTypeById(
  types: readonly CustomType[],
  id: string | null | undefined,
): CustomType | undefined {
  return id ? types.find((type) => type.id === id) : undefined;
}

/** data-URL для палитры: SVG не исполняет скрипты внутри <img>. */
export function customTypeIconUrl(icon: string): string {
  const markup = normalizeIcon(icon) || DEFAULT_ICON;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/** Категория превращается в отдельную группу палитры, не смешиваясь со штатными. */
export function customPaletteGroup(category: string): string {
  const slug = category
    .toLowerCase()
    .replace(/[^a-zа-я0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return `custom-${slug || 'other'}`;
}
