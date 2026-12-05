import { useEffect, useState } from 'react';

import { fetchUpdates, type UpdateInfo } from '../lib/api';

const DISMISS_KEY = 'floc.update-dismissed';

/** 6.6: индикатор доступного обновления со сводкой изменений релиза. */
export function UpdateNotice() {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(() =>
    localStorage.getItem(DISMISS_KEY),
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchUpdates(controller.signal)
      .then((value) => {
        if (value.update_available) {
          setUpdate(value);
        }
      })
      .catch(() => {
        // Проверка обновлений не должна мешать работе приложения.
      });
    return () => controller.abort();
  }, []);

  if (!update || dismissed === update.latest_version) {
    return null;
  }

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, update.latest_version);
    setDismissed(update.latest_version);
  };

  return (
    <>
      <div className="update-notice" role="status">
        <span>
          Доступна версия <strong>{update.latest_version}</strong> (сейчас {update.current_version})
        </span>
        <div className="update-notice__actions">
          <button
            type="button"
            className="ghost-button ghost-button--small"
            onClick={() => setOpen(true)}
          >
            Что нового
          </button>
          <button
            type="button"
            className="ghost-button ghost-button--small"
            aria-label="Скрыть уведомление об обновлении"
            title="Скрыть"
            onClick={dismiss}
          >
            ×
          </button>
        </div>
      </div>

      {open ? (
        <div className="dialog-backdrop" role="presentation" onMouseDown={() => setOpen(false)}>
          <section
            className="dialog dialog--wide"
            role="dialog"
            aria-modal="true"
            aria-label={`Обновление ${update.latest_version}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="dialog__header">
              <h2 className="dialog__title">Обновление {update.latest_version}</h2>
              <button type="button" className="ghost-button" onClick={() => setOpen(false)}>
                Закрыть
              </button>
            </header>
            <div className="dialog__body">
              <p className="dialog__hint">
                Текущая версия {update.current_version}
                {update.published_at
                  ? ` · релиз ${new Date(update.published_at).toLocaleDateString('ru-RU')}`
                  : ''}
              </p>
              <pre className="update-notes">
                {update.notes || 'Список изменений не опубликован.'}
              </pre>
              <p className="dialog__hint">
                Обновление: <code>./scripts/update.sh {update.tag ?? update.latest_version}</code>.
                Порядок отката описан в README.
              </p>
            </div>
            <footer className="dialog__footer">
              {update.url ? (
                <a className="btn btn--primary" href={update.url} target="_blank" rel="noreferrer">
                  Открыть релиз
                </a>
              ) : null}
              <button type="button" className="ghost-button" onClick={() => setOpen(false)}>
                Готово
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}
