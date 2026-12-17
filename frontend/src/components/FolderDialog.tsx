import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';

/** Создание и переименование папки библиотеки (1.8.4). */
export function FolderDialog({
  open,
  title,
  initialName = '',
  busy,
  error,
  onSubmit,
  onClose,
}: {
  open: boolean;
  title: string;
  initialName?: string;
  busy: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);

  useEffect(() => {
    if (open) {
      setName(initialName);
    }
  }, [open, initialName]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const submit = () => {
    const value = name.trim();
    if (value) {
      onSubmit(value);
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">{title}</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Закрыть')}{' '}
          </button>
        </header>
        <div className="dialog-form">
          <label>
            <span>{t('Название папки')}</span>
            <input
              autoFocus
              value={name}
              maxLength={120}
              placeholder={t('Например, Продажи')}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submit();
                }
              }}
            />
          </label>
          {error ? <p className="dialog__error">{error}</p> : null}
          <footer className="dialog__footer">
            <button type="button" className="ghost-button" onClick={onClose} disabled={busy}>
              {t('Отмена')}{' '}
            </button>
            <button
              type="button"
              className="ghost-button ghost-button--primary"
              onClick={submit}
              disabled={busy || !name.trim()}
            >
              {busy ? t('Сохраняю…') : t('Сохранить')}
            </button>
          </footer>
        </div>
      </section>
    </div>
  );
}
