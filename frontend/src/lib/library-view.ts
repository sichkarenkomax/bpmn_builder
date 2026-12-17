/** Вид библиотеки схем: плитка/таблица, сортировка и поиск (1.8.2). */

import type { DiagramSummary, FolderSummary } from './api';
import { t } from './i18n';

export type LibraryView = 'grid' | 'table';
export type LibrarySort = 'updated' | 'title' | 'created';

export interface LibraryPrefs {
  view: LibraryView;
  sort: LibrarySort;
}

export const DEFAULT_LIBRARY_PREFS: LibraryPrefs = { view: 'grid', sort: 'updated' };
export const LIBRARY_PREFS_KEY = 'bpmn-studio.library-view';

export const LIBRARY_SORT_LABELS: Record<LibrarySort, string> = {
  updated: t('По дате изменения'),
  title: t('По названию'),
  created: t('По дате создания'),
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

/** Папки одного уровня, по имени; `null` — верхний уровень. */
export function foldersAtLevel(folders: FolderSummary[], parentId: string | null): FolderSummary[] {
  return folders
    .filter((folder) => folder.parent_id === parentId)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru-RU'));
}

/** Путь от верхнего уровня до папки включительно. */
export function folderPath(folders: FolderSummary[], folderId: string): FolderSummary[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const path: FolderSummary[] = [];
  let current = byId.get(folderId);
  while (current) {
    path.unshift(current);
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return path;
}

/** Все потомки папки: запрет на вложение в себя и в собственного ребёнка. */
export function folderSubtreeIds(folders: FolderSummary[], folderId: string): Set<string> {
  const descendants = new Set<string>([folderId]);
  let added = true;
  while (added) {
    added = false;
    for (const folder of folders) {
      if (folder.parent_id && descendants.has(folder.parent_id) && !descendants.has(folder.id)) {
        descendants.add(folder.id);
        added = true;
      }
    }
  }
  return descendants;
}

export function filterFolders(folders: FolderSummary[], query: string): FolderSummary[] {
  const needle = query.trim().toLocaleLowerCase('ru-RU');
  if (!needle) {
    return folders;
  }
  return folders.filter((folder) => folder.name.toLocaleLowerCase('ru-RU').includes(needle));
}

/** Поиск по названию, описанию и папке; пустой запрос — все схемы. */
export function filterDiagrams(
  items: DiagramSummary[],
  query: string,
  folderNames: ReadonlyMap<string, string> = new Map(),
): DiagramSummary[] {
  const needle = query.trim().toLocaleLowerCase('ru-RU');
  if (!needle) {
    return items;
  }
  return items.filter((item) => {
    const folder = item.folder_id ? (folderNames.get(item.folder_id) ?? '') : '';
    return `${item.title} ${item.description ?? ''} ${folder}`
      .toLocaleLowerCase('ru-RU')
      .includes(needle);
  });
}

/** Фильтр по папке: `all`, `none` (без папки) или id папки. */
export function filterByFolder(items: DiagramSummary[], folder: string): DiagramSummary[] {
  if (folder === 'all') {
    return items;
  }
  if (folder === 'none') {
    return items.filter((item) => !item.folder_id);
  }
  return items.filter((item) => item.folder_id === folder);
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
  folder = 'all',
  folderNames: ReadonlyMap<string, string> = new Map(),
): DiagramSummary[] {
  return sortDiagrams(filterByFolder(filterDiagrams(items, query, folderNames), folder), sort);
}
