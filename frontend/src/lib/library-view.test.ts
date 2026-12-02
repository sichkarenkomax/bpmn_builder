import { describe, expect, it } from 'vitest';

import type { DiagramSummary, FolderSummary } from './api';
import {
  DEFAULT_LIBRARY_PREFS,
  filterByFolder,
  filterDiagrams,
  filterFolders,
  folderPath,
  folderSubtreeIds,
  foldersAtLevel,
  parseLibraryPrefs,
  sortDiagrams,
  visibleDiagrams,
} from './library-view';

function diagram(patch: Partial<DiagramSummary> & { id: string; title: string }): DiagramSummary {
  return {
    description: null,
    status: 'draft',
    diagram_type: 'process',
    owner_id: null,
    etag: null,
    current_version_id: null,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...patch,
  };
}

const items = [
  diagram({
    id: '1',
    title: 'Заказ товара',
    description: 'Продажи',
    updated_at: '2026-12-02T10:00:00Z',
  }),
  diagram({
    id: '2',
    title: 'Согласование отпуска',
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-21T10:00:00Z',
  }),
  diagram({
    id: '3',
    title: 'Choreography',
    diagram_type: 'choreography',
    updated_at: '2026-12-02T12:00:00Z',
  }),
];

describe('parseLibraryPrefs', () => {
  it('читает известные значения и отбрасывает мусор', () => {
    expect(parseLibraryPrefs('{"view":"table","sort":"title"}')).toEqual({
      view: 'table',
      sort: 'title',
    });
    expect(parseLibraryPrefs('{"view":"cards","sort":7}')).toEqual(DEFAULT_LIBRARY_PREFS);
    expect(parseLibraryPrefs('не json')).toEqual(DEFAULT_LIBRARY_PREFS);
    expect(parseLibraryPrefs(null)).toEqual(DEFAULT_LIBRARY_PREFS);
  });
});

describe('filterDiagrams', () => {
  it('ищет по названию и описанию без регистра', () => {
    expect(filterDiagrams(items, 'ЗАКАЗ').map((item) => item.id)).toEqual(['1']);
    expect(filterDiagrams(items, 'продажи').map((item) => item.id)).toEqual(['1']);
    expect(filterDiagrams(items, '  ').map((item) => item.id)).toEqual(['1', '2', '3']);
  });

  it('ищет по названию папки', () => {
    const withFolders = [
      { ...items[0]!, folder_id: 'f1' },
      { ...items[1]!, folder_id: 'f2' },
      items[2]!,
    ];
    const names = new Map([
      ['f1', 'Продажи'],
      ['f2', 'HR'],
    ]);
    expect(filterDiagrams(withFolders, 'продаж', names).map((item) => item.id)).toEqual(['1']);
    expect(filterDiagrams(withFolders, 'hr', names).map((item) => item.id)).toEqual(['2']);
  });
});

describe('filterByFolder', () => {
  const withFolders = [
    { ...items[0]!, folder_id: 'f1' },
    { ...items[1]!, folder_id: null },
    { ...items[2]!, folder_id: 'f2' },
  ];

  it('фильтрует по папке, без папки и без фильтра', () => {
    expect(filterByFolder(withFolders, 'all')).toHaveLength(3);
    expect(filterByFolder(withFolders, 'none').map((item) => item.id)).toEqual(['2']);
    expect(filterByFolder(withFolders, 'f1').map((item) => item.id)).toEqual(['1']);
  });

  it('комбинирует фильтр папки с поиском и сортировкой', () => {
    const names = new Map([
      ['f1', 'Продажи'],
      ['f2', 'HR'],
    ]);
    expect(visibleDiagrams(withFolders, 'hr', 'updated', 'f2', names).map((i) => i.id)).toEqual([
      '3',
    ]);
  });
});

function folder(id: string, name: string, parentId: string | null = null): FolderSummary {
  return {
    id,
    name,
    owner_id: 'local',
    parent_id: parentId,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  };
}

describe('папки', () => {
  const tree = [
    folder('root', 'Продажи'),
    folder('child', 'Заказы', 'root'),
    folder('grand', 'Архив', 'child'),
    folder('other', 'HR'),
  ];

  it('показывает папки текущего уровня по имени', () => {
    expect(foldersAtLevel(tree, null).map((item) => item.id)).toEqual(['root', 'other']);
    expect(foldersAtLevel(tree, 'root').map((item) => item.id)).toEqual(['child']);
    expect(foldersAtLevel(tree, 'grand')).toEqual([]);
  });

  it('строит путь и запрещает вложение в собственного потомка', () => {
    expect(folderPath(tree, 'grand').map((item) => item.id)).toEqual(['root', 'child', 'grand']);
    expect([...folderSubtreeIds(tree, 'root')].sort()).toEqual(['child', 'grand', 'root']);
    expect([...folderSubtreeIds(tree, 'other')]).toEqual(['other']);
  });

  it('фильтрует папки по названию', () => {
    expect(filterFolders(tree, 'арх').map((item) => item.id)).toEqual(['grand']);
    expect(filterFolders(tree, '  ')).toHaveLength(4);
  });
});

describe('sortDiagrams', () => {
  it('сортирует по дате изменения, создания и названию', () => {
    expect(sortDiagrams(items, 'updated').map((item) => item.id)).toEqual(['3', '1', '2']);
    expect(sortDiagrams(items, 'created').map((item) => item.id)).toEqual(['1', '3', '2']);
    expect(sortDiagrams(items, 'title').map((item) => item.id)).toEqual(['1', '2', '3']);
  });

  it('не меняет исходный массив', () => {
    const before = items.map((item) => item.id);
    sortDiagrams(items, 'title');
    expect(items.map((item) => item.id)).toEqual(before);
  });
});

describe('visibleDiagrams', () => {
  it('сначала фильтрует, затем сортирует', () => {
    expect(visibleDiagrams(items, 'согл', 'updated').map((item) => item.id)).toEqual(['2']);
  });
});
