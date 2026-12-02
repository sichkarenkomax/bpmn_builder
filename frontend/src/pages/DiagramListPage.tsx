import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { useDiagramList } from '../hooks/useDiagram';
import { ApiError, createDiagram, diagramTypeLabel } from '../lib/api';
import { DiagramTypePicker } from '../components/DiagramTypePicker';
import {
  LIBRARY_SORT_LABELS,
  loadLibraryPrefs,
  saveLibraryPrefs,
  visibleDiagrams,
  type LibrarySort,
  type LibraryView,
} from '../lib/library-view';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

const STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик',
  approved: 'Утверждена',
  archived: 'В архиве',
};

function statusClass(value: string): string {
  return value === 'approved' || value === 'archived' ? value : 'draft';
}

function importTitle(fileName: string): string {
  const base = fileName.replace(/\.(bpmn|xml)$/i, '').trim();
  return (base || 'Импортированный процесс').slice(0, 255);
}

function importErrorMessage(reason: unknown): string {
  if (reason instanceof ApiError) {
    const payload = reason.detail as
      | {
          detail?: {
            code?: string;
            message?: string;
            line?: number | null;
            column?: number | null;
          };
        }
      | undefined;
    const detail = payload?.detail;
    if (detail?.message) {
      const position = detail.line
        ? ` (строка ${detail.line}${detail.column ? `, колонка ${detail.column}` : ''})`
        : '';
      return `${detail.message}${position}`;
    }
    if (detail?.code) {
      return `Импорт отклонён: ${detail.code}`;
    }
  }
  return reason instanceof Error ? reason.message : 'не удалось импортировать BPMN';
}

export function DiagramListPage() {
  const loadable = useDiagramList();
  const navigate = useNavigate();
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [prefs, setPrefs] = useState(loadLibraryPrefs);
  const [query, setQuery] = useState('');
  const allItems = loadable.state === 'ready' ? loadable.data.items : null;
  const items = allItems ?? [];
  const visible = useMemo(
    () => visibleDiagrams(allItems ?? [], query, prefs.sort),
    [allItems, query, prefs.sort],
  );

  const updatePrefs = (patch: Partial<{ view: LibraryView; sort: LibrarySort }>) => {
    setPrefs((current) => saveLibraryPrefs({ ...current, ...patch }));
  };

  const importBpmn = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      setError('Файл больше 5 МиБ');
      return;
    }

    setImporting(true);
    setError(null);
    try {
      const xml = await file.text();
      const diagram = await createDiagram(importTitle(file.name), xml);
      navigate(`/d/${diagram.id}`);
    } catch (reason) {
      setError(importErrorMessage(reason));
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="page page--list">
      <header className="page-head">
        <div className="page-head__text">
          <span className="page-head__eyebrow">Библиотека схем</span>
          <h1 className="page-head__title">Диаграммы</h1>
          <p className="page-head__subtitle">
            Модели, версии и прогоны в одном рабочем пространстве
          </p>
        </div>
        <div className="page-head__actions">
          <DiagramTypePicker compact />
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => importInput.current?.click()}
            disabled={importing}
          >
            {importing ? 'Импортирую…' : 'Импорт BPMN'}
          </button>
          <input
            ref={importInput}
            type="file"
            accept=".bpmn,.xml,application/xml,text/xml"
            aria-label="Импортировать BPMN-файл"
            hidden
            onChange={importBpmn}
          />
        </div>
      </header>

      {error ? <p className="page-error">{error}</p> : null}
      {loadable.state === 'loading' ? (
        <div className="empty-state">
          <p className="empty-state__text">Загружаю диаграммы…</p>
        </div>
      ) : null}
      {loadable.state === 'error' ? (
        <p className="page-error">API недоступен: {loadable.message}</p>
      ) : null}

      {loadable.state === 'ready' && items.length > 0 ? (
        <div className="library-toolbar">
          <input
            type="search"
            className="library-toolbar__search"
            aria-label="Поиск по схемам"
            placeholder="Поиск по названию или описанию"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <label className="library-toolbar__sort">
            <span>Сортировка</span>
            <select
              value={prefs.sort}
              onChange={(event) => updatePrefs({ sort: event.target.value as LibrarySort })}
            >
              {(Object.keys(LIBRARY_SORT_LABELS) as LibrarySort[]).map((sort) => (
                <option key={sort} value={sort}>
                  {LIBRARY_SORT_LABELS[sort]}
                </option>
              ))}
            </select>
          </label>
          <div className="library-toolbar__view" role="group" aria-label="Вид списка">
            <button
              type="button"
              className={prefs.view === 'grid' ? 'segmented segmented--active' : 'segmented'}
              aria-pressed={prefs.view === 'grid'}
              onClick={() => updatePrefs({ view: 'grid' })}
            >
              Плитка
            </button>
            <button
              type="button"
              className={prefs.view === 'table' ? 'segmented segmented--active' : 'segmented'}
              aria-pressed={prefs.view === 'table'}
              onClick={() => updatePrefs({ view: 'table' })}
            >
              Таблица
            </button>
          </div>
        </div>
      ) : null}

      {loadable.state === 'ready' && items.length > 0 && visible.length === 0 ? (
        <div className="empty-state">
          <h2 className="empty-state__title">Ничего не найдено</h2>
          <p className="empty-state__text">Измените запрос или очистите поиск.</p>
        </div>
      ) : null}

      {loadable.state === 'ready' && loadable.data.items.length === 0 ? (
        <div className="empty-state">
          <h2 className="empty-state__title">Пока пусто</h2>
          <p className="empty-state__text">
            Создайте процесс или хореографию либо импортируйте BPMN — диаграмма сохранится в API с
            историей версий.
          </p>
        </div>
      ) : null}

      {loadable.state === 'ready' && visible.length > 0 && prefs.view === 'table' ? (
        <div className="diagram-table-wrap">
          <table className="diagram-table">
            <thead>
              <tr>
                <th scope="col">Название</th>
                <th scope="col">Тип</th>
                <th scope="col">Нотация</th>
                <th scope="col">Изменена</th>
                <th scope="col">Владелец</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((diagram) => (
                <tr key={diagram.id}>
                  <td>
                    <Link className="diagram-table__title" to={`/d/${diagram.id}`}>
                      {diagram.title}
                    </Link>
                  </td>
                  <td>{diagramTypeLabel(diagram.diagram_type)}</td>
                  <td>BPMN 2.0</td>
                  <td>
                    {new Date(diagram.updated_at).toLocaleDateString('ru-RU', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </td>
                  <td>{diagram.owner_id ? diagram.owner_id.slice(0, 8) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {loadable.state === 'ready' && visible.length > 0 && prefs.view === 'grid' ? (
        <ul className="diagram-grid">
          {visible.map((diagram) => {
            const status = statusClass(diagram.status);
            return (
              <li key={diagram.id} className="diagram-card">
                <Link className="diagram-card__link" to={`/d/${diagram.id}`}>
                  <div className="diagram-card__top">
                    <div className="diagram-card__badges">
                      <span className={`diagram-card__status diagram-card__status--${status}`}>
                        {STATUS_LABELS[status]}
                      </span>
                      <span className="diagram-card__type">
                        {diagramTypeLabel(diagram.diagram_type)} · BPMN 2.0
                      </span>
                    </div>
                    <span className="diagram-card__arrow" aria-hidden="true">
                      →
                    </span>
                  </div>
                  <h2 className="diagram-card__title" title={diagram.title}>
                    {diagram.title}
                  </h2>
                  {diagram.description ? (
                    <p className="diagram-card__description">{diagram.description}</p>
                  ) : null}
                  <footer className="diagram-card__footer">
                    <span>
                      обновлено{' '}
                      {new Date(diagram.updated_at).toLocaleDateString('ru-RU', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                    <span className="diagram-card__id">#{diagram.id.slice(0, 8)}</span>
                  </footer>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
