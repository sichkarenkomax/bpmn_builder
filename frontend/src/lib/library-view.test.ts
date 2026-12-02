import { describe, expect, it } from 'vitest';

import type { DiagramSummary } from './api';
import {
  DEFAULT_LIBRARY_PREFS,
  filterDiagrams,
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
