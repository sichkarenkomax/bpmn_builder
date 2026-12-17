import { useEffect, useRef, useState } from 'react';

import type { ChoreographyParticipant } from '../lib/choreography';
import { t } from '../lib/i18n';

/**
 * Переименование участника прямо с холста: двойной клик по дорожке открывает
 * это окно. Имя общее для документа, поэтому меняется во всех задачах.
 */
export function ChoreographyParticipantNameDialog({
  participant,
  onSave,
  onClose,
}: {
  participant: ChoreographyParticipant | null;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!participant) {
      return;
    }
    setName(participant.name);
    window.setTimeout(() => inputRef.current?.select(), 0);
  }, [participant]);

  useEffect(() => {
    if (!participant) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [participant, onClose]);

  if (!participant) {
    return null;
  }

  const save = () => {
    const value = name.trim();
    if (!value) {
      return;
    }
    onSave(value);
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('Название участника')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">{t('Название участника')}</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Закрыть')}{' '}
          </button>
        </header>

        <p className="dialog__hint">
          {t('Имя общее для документа: оно изменится на всех дорожках и в списке участников.')}{' '}
        </p>

        <label className="settings-field">
          <span>{t('Имя')}</span>
          <input
            ref={inputRef}
            aria-label={t('Имя участника')}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                save();
              }
            }}
          />
        </label>

        <footer className="dialog__footer">
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Отмена')}{' '}
          </button>
          <button
            type="button"
            className="ghost-button ghost-button--primary"
            disabled={!name.trim()}
            onClick={save}
          >
            {t('Сохранить имя')}{' '}
          </button>
        </footer>
      </section>
    </div>
  );
}
