import { useEffect, useState } from 'react';

import { VersionPreviewDialog } from './VersionPreviewDialog';

import {
  createVersion,
  deleteVersion,
  fetchVersionDiff,
  fetchVersionXml,
  fetchVersions,
  restoreVersion,
  updateVersionPin,
  type VersionDiff,
  type VersionSummary,
} from '../lib/api';

function formatDate(value: string): string {
  return new Date(value).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

function reasonLabel(reason: string): string {
  return (
    {
      initial: 'создание',
      manual: 'вручную',
      participant_left: 'выход участника',
      restore: 'восстановление',
      autosave: 'старое автосохранение',
    }[reason] ?? reason
  );
}

function authorLabel(version: VersionSummary): string {
  if (version.author_name) {
    return version.author_name;
  }
  return version.message === 'Совместное редактирование' ? 'Совместное редактирование' : 'Система';
}

function fieldLabel(field: string): string {
  return field.replace(/@/g, '').replace(/#text/g, 'текст') || 'значение';
}

function short(value: string | null): string {
  if (value === null || value === '') {
    return '—';
  }
  return value.length > 42 ? `${value.slice(0, 41)}…` : value;
}

export function VersionHistoryDialog({
  open,
  diagramId,
  onClose,
  onRestored,
}: {
  open: boolean;
  diagramId: string;
  onClose: () => void;
  onRestored: () => void;
}) {
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diff, setDiff] = useState<{ key: string; value: VersionDiff } | null>(null);
  const [diffBusy, setDiffBusy] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [creating, setCreating] = useState(false);
  const [pinning, setPinning] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ version: VersionSummary; xml: string | null } | null>(
    null,
  );
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDiff(null);
    setPreview(null);
    setPreviewError(null);
    fetchVersions(diagramId, controller.signal)
      .then(setVersions)
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('не удалось загрузить историю');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [diagramId, open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (preview) {
          setPreview(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, open, preview]);

  if (!open) {
    return null;
  }

  const compare = async (version: VersionSummary, previous: VersionSummary) => {
    const key = `${previous.id}:${version.id}`;
    if (diff?.key === key) {
      setDiff(null);
      return;
    }
    setDiffBusy(key);
    try {
      const value = await fetchVersionDiff(diagramId, previous.id, version.id);
      setDiff({ key, value });
      setError(null);
    } catch {
      setError('не удалось сравнить версии');
    } finally {
      setDiffBusy(null);
    }
  };

  const create = async () => {
    setCreating(true);
    try {
      await createVersion(diagramId, message.trim() || undefined);
      setMessage('');
      setVersions(await fetchVersions(diagramId));
      setError(null);
    } catch {
      setError('не удалось создать версию');
    } finally {
      setCreating(false);
    }
  };

  const togglePin = async (version: VersionSummary) => {
    setPinning(version.id);
    try {
      const updated = await updateVersionPin(diagramId, version.id, !version.pinned);
      setVersions((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setError(null);
    } catch {
      setError('не удалось изменить закрепление');
    } finally {
      setPinning(null);
    }
  };

  const remove = async (version: VersionSummary) => {
    if (!window.confirm('Удалить эту версию? Действие необратимо.')) {
      return;
    }
    setDeleting(version.id);
    try {
      await deleteVersion(diagramId, version.id);
      setVersions((current) => current.filter((item) => item.id !== version.id));
      setError(null);
    } catch {
      setError('не удалось удалить версию: она текущая, закреплена или используется');
    } finally {
      setDeleting(null);
    }
  };

  const restore = async (version: VersionSummary) => {
    setRestoring(version.id);
    try {
      await restoreVersion(diagramId, version.id);
      onRestored();
    } catch {
      const message =
        'не удалось восстановить версию: возможно, схема открыта для совместной правки';
      setError(message);
      if (preview?.version.id === version.id) {
        setPreviewError(message);
      }
    } finally {
      setRestoring(null);
    }
  };

  const previewVersion = async (version: VersionSummary) => {
    setPreview({ version, xml: null });
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const xml = await fetchVersionXml(diagramId, version.id);
      setPreview((current) => (current?.version.id === version.id ? { version, xml } : current));
    } catch {
      setPreviewError('не удалось загрузить версию');
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="dialog dialog--history"
        role="dialog"
        aria-modal="true"
        aria-label="История версий"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">История версий</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            Закрыть
          </button>
        </header>

        <p className="dialog__hint">
          Версия — это контрольная точка. Автосохранение обновляет рабочую копию и не создаёт
          версию; снимок можно сделать вручную или при выходе участника. Чистка идёт дважды в сутки
          по глобальной политике или переопределению схемы. Закреплённые версии не удаляются.
        </p>

        <div className="version-create">
          <label className="version-create__field">
            <span>Название версии</span>
            <input
              value={message}
              placeholder="Например, «Перед согласованием»"
              aria-label="Название версии"
              maxLength={255}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  void create();
                }
              }}
            />
          </label>
          <button
            type="button"
            className="ghost-button ghost-button--small"
            disabled={creating}
            onClick={() => void create()}
          >
            {creating ? 'Создаю…' : 'Создать версию'}
          </button>
        </div>

        {error ? <p className="dialog__error">{error}</p> : null}
        {loading ? <p className="dialog__hint">Загружаю историю…</p> : null}
        {!loading && versions.length === 0 ? (
          <p className="dialog__hint">Снимков пока нет.</p>
        ) : null}

        <div className="version-list">
          {versions.map((version, index) => {
            const previous = versions[index + 1];
            const key = previous ? `${previous.id}:${version.id}` : '';
            const active = diff?.key === key;
            return (
              <article
                key={version.id}
                className={version.is_current ? 'version version--current' : 'version'}
              >
                <div className="version__row">
                  <div className="version__main">
                    <strong className="version__time">{formatDate(version.created_at)}</strong>
                    {version.is_current ? <span className="version__badge">текущая</span> : null}
                    <span className="version__author">{authorLabel(version)}</span>
                    <span className="version__reason">{reasonLabel(version.reason)}</span>
                    {version.pinned ? <span className="version__badge">закреплена</span> : null}
                  </div>
                  <span className="version__size">{formatSize(version.size)}</span>
                </div>
                <div className="version__row">
                  <span className="version__message">{version.message ?? 'Ручное сохранение'}</span>
                  <div className="version__actions">
                    {previous ? (
                      <button
                        type="button"
                        className="ghost-button ghost-button--small"
                        disabled={diffBusy === key}
                        aria-expanded={active}
                        onClick={() => void compare(version, previous)}
                      >
                        {diffBusy === key ? 'Сравниваю…' : active ? 'Скрыть diff' : 'Сравнить'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="ghost-button ghost-button--small"
                      disabled={pinning !== null}
                      onClick={() => void togglePin(version)}
                    >
                      {pinning === version.id
                        ? 'Сохраняю…'
                        : version.pinned
                          ? 'Открепить'
                          : 'Закрепить'}
                    </button>
                    <button
                      type="button"
                      className="ghost-button ghost-button--small"
                      disabled={restoring !== null || version.is_current || version.pinned}
                      title={
                        version.is_current
                          ? 'Текущую версию удалить нельзя'
                          : version.pinned
                            ? 'Сначала открепите версию'
                            : 'Удалить версию'
                      }
                      onClick={() => void remove(version)}
                    >
                      {deleting === version.id ? 'Удаляю…' : 'Удалить'}
                    </button>
                    <button
                      type="button"
                      className="ghost-button ghost-button--small"
                      onClick={() => void previewVersion(version)}
                    >
                      Предпросмотр
                    </button>
                    <button
                      type="button"
                      className="ghost-button ghost-button--small"
                      disabled={restoring !== null}
                      onClick={() => void restore(version)}
                    >
                      {restoring === version.id ? 'Восстанавливаю…' : 'Восстановить'}
                    </button>
                  </div>
                </div>

                {active && diff ? (
                  <div className="version-diff" aria-live="polite">
                    <div className="version-diff__summary">
                      <span className="version-diff__added">+{diff.value.added.length}</span>
                      <span className="version-diff__removed">−{diff.value.removed.length}</span>
                      <span className="version-diff__changed">~{diff.value.changed.length}</span>
                      {diff.value.truncated ? <span>показаны не все изменения</span> : null}
                    </div>
                    {diff.value.added.length +
                      diff.value.removed.length +
                      diff.value.changed.length ===
                    0 ? (
                      <p className="version-diff__empty">Схема не изменилась.</p>
                    ) : (
                      <ul className="version-diff__list">
                        {diff.value.removed.map((item) => (
                          <li key={`removed-${item.id}`} className="version-diff__item">
                            <span className="version-diff__mark version-diff__mark--removed">
                              −
                            </span>
                            <span>
                              Удалён <code>{item.id}</code>
                              {item.name ? ` · ${item.name}` : ''}
                            </span>
                          </li>
                        ))}
                        {diff.value.added.map((item) => (
                          <li key={`added-${item.id}`} className="version-diff__item">
                            <span className="version-diff__mark version-diff__mark--added">+</span>
                            <span>
                              Добавлен <code>{item.id}</code>
                              {item.name ? ` · ${item.name}` : ''}
                            </span>
                          </li>
                        ))}
                        {diff.value.changed.map((item) => (
                          <li key={`changed-${item.id}`} className="version-diff__item">
                            <span className="version-diff__mark version-diff__mark--changed">
                              ~
                            </span>
                            <span>
                              Изменён <code>{item.id}</code>
                              {item.name ? ` · ${item.name}` : ''}
                              <span className="version-diff__fields">
                                {item.fields.slice(0, 6).map((field) => (
                                  <span key={field.field} className="version-diff__field">
                                    {fieldLabel(field.field)}: {short(field.before)} →{' '}
                                    {short(field.after)}
                                  </span>
                                ))}
                                {item.fields.length > 6 ? (
                                  <span>ещё {item.fields.length - 6}</span>
                                ) : null}
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>

        <VersionPreviewDialog
          open={preview !== null}
          label={
            preview
              ? `${formatDate(preview.version.created_at)} · ${authorLabel(preview.version)} · ${reasonLabel(preview.version.reason)}`
              : ''
          }
          xml={preview?.xml ?? null}
          loading={previewLoading}
          error={previewError}
          restoring={restoring === preview?.version.id}
          onRestore={() => {
            if (preview) {
              void restore(preview.version);
            }
          }}
          onClose={() => setPreview(null)}
        />
      </section>
    </div>
  );
}
