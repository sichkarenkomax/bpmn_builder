/** Вид библиотеки схем: плитка/таблица, сортировка и поиск (1.8.2). */

import type { DiagramSummary } from './api';

export type LibraryView = 'grid' | 'table';
export type LibrarySort = 'updated' | 'title' | 'created';

export interface LibraryPrefs {
  view: LibraryView;
  sort: LibrarySort;
}

export const DEFAULT_LIBRARY_PREFS: LibraryPrefs = { view: 'grid', sort: 'updated' };
export const LIBRARY_PREFS_KEY = 'bpmn-studio.library-view';

export const LIBRARY_SORT_LABELS: Record<LibrarySort, string> = {
  updated: 'По дате изменения',
  title: 'По названию',
  created: 'По дате создания',
};

function isView(value: unknown): value is LibraryView {
  return value === 'grid' || value === 'table';
}

function isSort(value: unknown): value is LibrarySort {
  return value === 'updated' || value === 'title' || value === 'created';
}

/** Разбирает сохранённое значение; битое или старое — значения по умолчанию. */
export function parseLibraryPrefs(raw: unknown): LibraryPrefs {
  if (typeof raw !== 'string' || !raw) {
    return DEFAULT_LIBRARY_PREFS;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      view: isView(parsed['view']) ? parsed['view'] : DEFAULT_LIBRARY_PREFS.view,
      sort: isSort(parsed['sort']) ? parsed['sort'] : DEFAULT_LIBRARY_PREFS.sort,
    };
  } catch {
    return DEFAULT_LIBRARY_PREFS;
  }
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadLibraryPrefs(store: Storage | null = storage()): LibraryPrefs {
  if (!store) {
    return DEFAULT_LIBRARY_PREFS;
  }
  try {
    return parseLibraryPrefs(store.getItem(LIBRARY_PREFS_KEY));
  } catch {
    return DEFAULT_LIBRARY_PREFS;
  }
}

export function saveLibraryPrefs(
  prefs: LibraryPrefs,
  store: Storage | null = storage(),
): LibraryPrefs {
  try {
    store?.setItem(LIBRARY_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Приватный режим без localStorage не должен ломать список.
  }
  return prefs;
}

/** Поиск по названию и описанию без регистра; пустой запрос — все схемы. */
export function filterDiagrams(items: DiagramSummary[], query: string): DiagramSummary[] {
  const needle = query.trim().toLocaleLowerCase('ru-RU');
  if (!needle) {
    return items;
  }
  return items.filter((item) =>
    `${item.title} ${item.description ?? ''}`.toLocaleLowerCase('ru-RU').includes(needle),
  );
}

export function sortDiagrams(items: DiagramSummary[], sort: LibrarySort): DiagramSummary[] {
  const copy = [...items];
  if (sort === 'title') {
    copy.sort((a, b) => a.title.localeCompare(b.title, 'ru-RU'));
    return copy;
  }
  const field = sort === 'created' ? 'created_at' : 'updated_at';
  copy.sort((a, b) => Date.parse(b[field]) - Date.parse(a[field]));
  return copy;
}

export function visibleDiagrams(
  items: DiagramSummary[],
  query: string,
  sort: LibrarySort,
): DiagramSummary[] {
  return sortDiagrams(filterDiagrams(items, query), sort);
}
