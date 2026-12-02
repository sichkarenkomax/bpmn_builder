import { useEffect, useState } from 'react';

import type { ChoreographyParticipant } from '../lib/choreography';

/**
 * Список участников хореографии. В BPMN это не пулы процесса, а участники,
 * которые показываются дорожками внутри хореографических активностей, поэтому
 * редактируем их имена и состав, а не геометрию контейнеров.
 */
export function ChoreographyParticipantsDialog({
  open,
  participants,
  onSave,
  onClose,
}: {
  open: boolean;
  participants: readonly ChoreographyParticipant[];
  onSave: (participants: ChoreographyParticipant[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<ChoreographyParticipant[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setDraft(participants.map((participant) => ({ ...participant })));
    setNotice(null);
  }, [open, participants]);

  useEffect(() => {
    if (!open) {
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
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const addParticipant = () => {
    let index = draft.length + 1;
    let id = `Participant_${index}`;
    while (draft.some((participant) => participant.id === id)) {
      index += 1;
      id = `Participant_${index}`;
    }
    setDraft((current) => [...current, { id, name: `Участник ${index}` }]);
    setNotice(null);
  };

  const removeParticipant = (id: string) => {
    if (draft.length <= 2) {
      setNotice('В хореографии должно остаться хотя бы два участника.');
      return;
    }
    setDraft((current) => current.filter((participant) => participant.id !== id));
    setNotice(null);
  };

  const save = () => {
    if (draft.length < 2) {
      setNotice('В хореографии должно быть хотя бы два участника.');
      return;
    }
    if (draft.some((participant) => !participant.name.trim())) {
      setNotice('У каждого участника должно быть название.');
      return;
    }
    onSave(
      draft.map((participant) => ({
        id: participant.id,
        name: participant.name.trim(),
      })),
    );
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Участники хореографии"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">Участники хореографии</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            Закрыть
          </button>
        </header>

        <p className="dialog__hint">
          Участников может быть больше двух: в каждой задаче хореографии выбирается своя пара, а
          инициатор закрашен серым. Переименование меняет подписи во всех задачах; удаление убирает
          участника из задач, но не ломает их. Минимум — два участника.
        </p>

        <div className="choreography-participants">
          {draft.map((participant, index) => (
            <div className="choreography-participants__row" key={participant.id}>
              <span className="choreography-participants__index">{index + 1}</span>
              <input
                aria-label={`Название участника ${index + 1}`}
                value={participant.name}
                maxLength={80}
                onChange={(event) =>
                  setDraft((current) =>
                    current.map((item) =>
                      item.id === participant.id ? { ...item, name: event.target.value } : item,
                    ),
                  )
                }
              />
              <code>{participant.id}</code>
              <button
                type="button"
                className="ghost-button ghost-button--small"
                title="Удалить участника"
                aria-label={`Удалить участника ${participant.name || participant.id}`}
                onClick={() => removeParticipant(participant.id)}
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="ghost-button ghost-button--small"
            onClick={addParticipant}
          >
            + Добавить участника
          </button>
        </div>

        {notice ? (
          <p className="dialog__error" role="status">
            {notice}
          </p>
        ) : null}

        <footer className="dialog__footer">
          <button type="button" className="ghost-button" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="ghost-button ghost-button--primary" onClick={save}>
            Сохранить участников
          </button>
        </footer>
      </section>
    </div>
  );
}
