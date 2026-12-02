/** Настройки схемы, которые живут в самом документе (`bs:*` на `bpmn:definitions`). */

import {
  normalizeThemeId,
  parseCustomTheme,
  serializeCustomTheme,
  type ThemeColorsMap,
  type ThemeId,
} from './diagram-theme';
import { parseStages, serializeStages, type DiagramStage } from './stages';

export type LegendPosition = { x: number; y: number };
export type CanvasTheme = 'light' | 'dark';

export type DiagramSettings = {
  theme: ThemeId | null;
  legend: LegendPosition | null;
  customColors: ThemeColorsMap | null;
  canvas: CanvasTheme;
  stages: DiagramStage[] | null;
  resizeTasks: boolean;
  resizeOthers: boolean;
  compactBoundaryEvents: boolean;
};

/** Задачи и подпроцессы по умолчанию ресайзятся, остальные элементы — нет. */
export const DEFAULT_RESIZE_TASKS = true;
export const DEFAULT_RESIZE_OTHERS = false;

/** По умолчанию граничные события остаются стандартного размера 36×36. */
export const DEFAULT_COMPACT_BOUNDARY_EVENTS = false;

/** Минимальная форма `bpmn:Definitions` от moddle: прямые свойства и `$attrs`. */
export type DefinitionsLike = {
  $attrs?: Record<string, string>;
  [key: string]: unknown;
};

/** Правее палитры bpmn-js (~96 px), чтобы блок не лёг поверх неё. */
export const DEFAULT_LEGEND_POSITION: LegendPosition = { x: 120, y: 16 };

function attribute(
  definitions: DefinitionsLike | undefined,
  property: string,
  alias: string,
): string | undefined {
  const fromAttrs = definitions?.$attrs?.[`bs:${alias}`];
  if (typeof fromAttrs === 'string' && fromAttrs !== '') {
    return fromAttrs;
  }
  // В ручном XML значение может оказаться и прямым свойством — читаем оба.
  const direct = definitions?.[property];
  return typeof direct === 'string' && direct !== '' ? direct : undefined;
}

export type ResizeDefaultsLike = {
  tasks: boolean;
  others: boolean;
  compactBoundaryEvents: boolean;
};

/**
 * Читает настройки из `bs:*`. Отсутствующий атрибут ресайза означает
 * «как в глобальных настройках» — переданные `resizeDefaults`.
 */
export function readDiagramSettings(
  definitions: DefinitionsLike | undefined,
  resizeDefaults: ResizeDefaultsLike = {
    tasks: DEFAULT_RESIZE_TASKS,
    others: DEFAULT_RESIZE_OTHERS,
    compactBoundaryEvents: DEFAULT_COMPACT_BOUNDARY_EVENTS,
  },
): DiagramSettings {
  const theme = attribute(definitions, 'theme', 'theme');
  const x = Number(attribute(definitions, 'legend-x', 'legend-x'));
  const y = Number(attribute(definitions, 'legend-y', 'legend-y'));
  const canvas = attribute(definitions, 'canvas', 'canvas');
  const resizeTasks = attribute(definitions, 'resize-tasks', 'resize-tasks');
  const resizeOthers = attribute(definitions, 'resize-others', 'resize-others');
  const compactBoundaryEvents = attribute(
    definitions,
    'compact-boundary-events',
    'compact-boundary-events',
  );

  return {
    theme: normalizeThemeId(theme),
    legend: Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null,
    // `bs:custom-theme` — JSON в атрибуте; битый атрибут не ломает открытие.
    customColors: parseCustomTheme(attribute(definitions, 'custom-theme', 'custom-theme')),
    canvas: canvas === 'dark' ? 'dark' : 'light',
    stages: parseStages(attribute(definitions, 'stages', 'stages')),
    // Отсутствие атрибута — значение по умолчанию: так старые схемы
    // получают привычное поведение без миграции.
    resizeTasks: resizeTasks === undefined ? resizeDefaults.tasks : resizeTasks !== 'false',
    resizeOthers: resizeOthers === undefined ? resizeDefaults.others : resizeOthers === 'true',
    compactBoundaryEvents:
      compactBoundaryEvents === undefined
        ? resizeDefaults.compactBoundaryEvents
        : compactBoundaryEvents === 'true',
  };
}

/** Свойства документа; `undefined` удаляет соответствующий `bs:*`-атрибут. */
export function diagramSettingsProperties(
  settings: {
    theme?: ThemeId;
    legend?: LegendPosition;
    customColors?: ThemeColorsMap;
    canvas?: CanvasTheme;
    stages?: DiagramStage[];
    resizeTasks?: boolean;
    resizeOthers?: boolean;
    compactBoundaryEvents?: boolean;
  },
  resizeDefaults: ResizeDefaultsLike = {
    tasks: DEFAULT_RESIZE_TASKS,
    others: DEFAULT_RESIZE_OTHERS,
    compactBoundaryEvents: DEFAULT_COMPACT_BOUNDARY_EVENTS,
  },
): Record<string, string | undefined> {
  const properties: Record<string, string | undefined> = {};
  if (settings.theme !== undefined) {
    // Пишем и `mono`: отсутствие атрибута теперь значит «как в настройках
    // по умолчанию» (1.9.3), а явный выбор должен её перекрывать.
    // Устаревшие темы при записи нормализуются до «Цветной».
    properties['theme'] = normalizeThemeId(settings.theme) ?? undefined;
  }
  if (settings.customColors) {
    properties['custom-theme'] = serializeCustomTheme(settings.customColors);
  }
  if (settings.canvas !== undefined) {
    properties['canvas'] = settings.canvas === 'dark' ? 'dark' : undefined;
  }
  if (settings.legend) {
    properties['legend-x'] = String(Math.round(settings.legend.x));
    properties['legend-y'] = String(Math.round(settings.legend.y));
  }
  if (settings.stages !== undefined) {
    properties['stages'] = serializeStages(settings.stages);
  }
  // Атрибут пишем только когда значение отличается от глобального: схема
  // без атрибута продолжает следовать за настройками платформы.
  if (settings.resizeTasks !== undefined) {
    properties['resize-tasks'] =
      settings.resizeTasks === resizeDefaults.tasks ? undefined : String(settings.resizeTasks);
  }
  if (settings.resizeOthers !== undefined) {
    properties['resize-others'] =
      settings.resizeOthers === resizeDefaults.others ? undefined : String(settings.resizeOthers);
  }
  if (settings.compactBoundaryEvents !== undefined) {
    properties['compact-boundary-events'] =
      settings.compactBoundaryEvents === resizeDefaults.compactBoundaryEvents
        ? undefined
        : String(settings.compactBoundaryEvents);
  }
  return properties;
}
