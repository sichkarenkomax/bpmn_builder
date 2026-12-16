import type { InspectorElement, InspectorPatch } from '../../lib/inspector';
import { isSequenceFlowType } from '../../lib/inspector';
import { participantInitials, type PresenceParticipant } from '../../lib/presence';
import { formatCombo, type ShortcutAction, type ShortcutMap } from '../../lib/shortcuts';
import { Select } from '../Select';
import { AlignIcon, DirectionIcon, FillColorIcon, StrokeColorIcon } from './editor-modules';

export interface EditorToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  shortcuts: ShortcutMap;
  executeAction: (action: ShortcutAction) => void;
  onOpenHistory: () => void;
  onOpenAttachments: () => void;
  onAddTextAnnotation: () => void;
  choreographyDiagram: boolean;
  onOpenParticipants: () => void;
  onOpenCustomTypes: () => void;
  minimapOpen: boolean;
  onOpenTheme: () => void;
  presenceOthers: PresenceParticipant[];
  validationState: string;
  validationStatusLabel: string;
  validationSummaryTitle: string | undefined;
  validationCount: number;
  simulationOpen: boolean;
  onToggleSimulation: () => void;
  warningsOpen: boolean;
  onToggleWarnings: () => void;
  problemsOpen: boolean;
  onToggleProblems: () => void;
  autoLayout: boolean;
  onAutoLayoutChange: (next: boolean) => void;
  commentsOpen: boolean;
  onToggleComments: () => void;
  openComments: number;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
}

export function EditorToolbar({
  canUndo,
  canRedo,
  shortcuts,
  executeAction,
  onOpenHistory,
  onOpenAttachments,
  onAddTextAnnotation,
  choreographyDiagram,
  onOpenParticipants,
  onOpenCustomTypes,
  minimapOpen,
  onOpenTheme,
  presenceOthers,
  validationState,
  validationStatusLabel,
  validationSummaryTitle,
  validationCount,
  simulationOpen,
  onToggleSimulation,
  warningsOpen,
  onToggleWarnings,
  problemsOpen,
  onToggleProblems,
  autoLayout,
  onAutoLayoutChange,
  commentsOpen,
  onToggleComments,
  openComments,
  inspectorOpen,
  onToggleInspector,
}: EditorToolbarProps) {
  return (
    <div
      className="editor-toolbar editor-toolbar--actions"
      role="toolbar"
      aria-label="Действия редактора"
    >
      <div className="editor-toolbar__section" role="group" aria-label="Правка">
        <span className="editor-toolbar__label">Правка</span>
        <button
          type="button"
          className="ghost-button ghost-button--small"
          title={`Отменить (${formatCombo(shortcuts.undo)})`}
          aria-label="Отменить"
          disabled={!canUndo}
          onClick={() => executeAction('undo')}
        >
          <span aria-hidden="true">↶</span>
        </button>
        <button
          type="button"
          className="ghost-button ghost-button--small"
          title={`Повторить (${formatCombo(shortcuts.redo)})`}
          aria-label="Повторить"
          disabled={!canRedo}
          onClick={() => executeAction('redo')}
        >
          <span aria-hidden="true">↷</span>
        </button>
        <button
          type="button"
          className="ghost-button ghost-button--small"
          title="История версий: сравнить и восстановить"
          aria-label="История версий"
          onClick={() => onOpenHistory()}
        >
          <span aria-hidden="true">🕘</span>
          <span className="ghost-button__label">История</span>
        </button>
        <button
          type="button"
          className="ghost-button ghost-button--small"
          title="Вложения схемы или выбранного элемента"
          aria-label="Вложения"
          onClick={() => onOpenAttachments()}
        >
          <span aria-hidden="true">📎</span>
          <span className="ghost-button__label">Вложения</span>
        </button>
      </div>

      <div className="editor-toolbar__section" role="group" aria-label="Вставка">
        <span className="editor-toolbar__label">Вставка</span>
        <button
          type="button"
          className="ghost-button ghost-button--small"
          title="Добавить заметку (Markdown); текст правится в «Свойствах»"
          aria-label="Заметка"
          onClick={onAddTextAnnotation}
        >
          <span aria-hidden="true">🗒</span>
          <span className="ghost-button__label">Заметка</span>
        </button>
        {choreographyDiagram ? (
          <button
            type="button"
            className="ghost-button ghost-button--small"
            title="Участники хореографии: добавить, переименовать, удалить"
            aria-label="Участники"
            onClick={() => onOpenParticipants()}
          >
            <span aria-hidden="true">👥</span>
            <span className="ghost-button__label">Участники</span>
          </button>
        ) : (
          <button
            type="button"
            className="ghost-button ghost-button--small"
            title="Свои элементы: добавить типы и открыть их в палитре"
            aria-label="Свои элементы"
            onClick={() => onOpenCustomTypes()}
          >
            <span aria-hidden="true">✚</span>
            <span className="ghost-button__label">Свои элементы</span>
          </button>
        )}
      </div>

      <div className="editor-toolbar__section" role="group" aria-label="Вид">
        <span className="editor-toolbar__label">Вид</span>
        <button
          type="button"
          className="ghost-button ghost-button--small"
          title={`Вписать (${formatCombo(shortcuts.fit)})`}
          aria-label="Вписать"
          onClick={() => executeAction('fit')}
        >
          <span aria-hidden="true">⤢</span>
        </button>
        <button
          type="button"
          className={
            minimapOpen
              ? 'ghost-button ghost-button--small ghost-button--active'
              : 'ghost-button ghost-button--small'
          }
          title={`Мини-карта (${formatCombo(shortcuts.toggleMinimap)})`}
          aria-label="Мини-карта"
          aria-pressed={minimapOpen}
          onClick={() => executeAction('toggleMinimap')}
        >
          <span aria-hidden="true">▦</span>
        </button>
        <button
          type="button"
          className="ghost-button ghost-button--small"
          title="Тема"
          aria-label="Тема"
          onClick={() => onOpenTheme()}
        >
          <span aria-hidden="true">🎨</span>
        </button>
      </div>

      {presenceOthers.length > 0 ? (
        <div className="editor-toolbar__section" role="group" aria-label="На схеме">
          <span className="editor-toolbar__label">На схеме</span>
          <div className="presence-list" aria-live="polite" aria-atomic="true">
            {presenceOthers.map((participant) => (
              <span
                key={participant.connection_id}
                className="presence-avatar"
                role="img"
                title={participant.name}
                aria-label={participant.name}
                style={{ background: participant.color }}
              >
                {participantInitials(participant.name)}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="editor-toolbar__section" role="group" aria-label="Проверка">
        <span className="editor-toolbar__label">Проверка</span>
        <span
          className={`validation-status validation-status--${validationState}`}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          title={validationSummaryTitle}
        >
          {validationStatusLabel}
        </span>
        {choreographyDiagram ? null : (
          <button
            type="button"
            className={
              simulationOpen
                ? 'ghost-button ghost-button--small ghost-button--active'
                : 'ghost-button ghost-button--small'
            }
            title="Симуляция процесса: прогон токена по схеме"
            aria-label="Симуляция процесса"
            aria-pressed={simulationOpen}
            data-simulation-toggle="true"
            onClick={onToggleSimulation}
          >
            <span aria-hidden="true">▶</span>
            <span className="ghost-button__label">Симуляция</span>
          </button>
        )}
      </div>

      <div className="editor-toolbar__section" role="group" aria-label="Панели">
        <span className="editor-toolbar__label">Панели</span>
        <button
          type="button"
          className={
            warningsOpen
              ? 'ghost-button ghost-button--small ghost-button--active'
              : 'ghost-button ghost-button--small'
          }
          title="Предупреждения и ошибки на холсте (по сохранённой версии)"
          aria-label={
            validationCount > 0
              ? `Предупреждения и ошибки: ${validationCount}`
              : 'Предупреждения и ошибки'
          }
          aria-pressed={warningsOpen}
          onClick={onToggleWarnings}
        >
          <span aria-hidden="true">⚠</span>
          {validationCount > 0 ? (
            <span
              className="editor-toolbar__count editor-toolbar__count--warning"
              aria-live="polite"
              aria-atomic="true"
            >
              {validationCount}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          className={
            problemsOpen
              ? 'ghost-button ghost-button--small ghost-button--active'
              : 'ghost-button ghost-button--small'
          }
          title="Проблемы схемы"
          aria-label={validationCount > 0 ? `Проблемы: ${validationCount}` : 'Проблемы'}
          aria-pressed={problemsOpen}
          onClick={onToggleProblems}
        >
          <span aria-hidden="true">⚑</span>
          {validationCount > 0 ? (
            <span
              className="editor-toolbar__count editor-toolbar__count--warning"
              aria-live="polite"
              aria-atomic="true"
            >
              {validationCount}
            </span>
          ) : null}
        </button>
        <label
          className="editor-toolbar__auto"
          title="Вернуть панели на холст и расположить их автоматически"
        >
          <input
            type="checkbox"
            checked={autoLayout}
            aria-label="Автоположение окон"
            onChange={(event) => onAutoLayoutChange(event.currentTarget.checked)}
          />
          <span>Автоположение</span>
        </label>
        <button
          type="button"
          className={
            commentsOpen
              ? 'ghost-button ghost-button--small ghost-button--active'
              : 'ghost-button ghost-button--small'
          }
          title="Комментарии"
          aria-label="Комментарии"
          aria-pressed={commentsOpen}
          onClick={onToggleComments}
        >
          <span aria-hidden="true">💬</span>
          {openComments > 0 ? <span className="editor-toolbar__count">{openComments}</span> : null}
        </button>
        <button
          type="button"
          className={
            inspectorOpen
              ? 'ghost-button ghost-button--small ghost-button--active'
              : 'ghost-button ghost-button--small'
          }
          title="Свойства"
          aria-label="Свойства"
          aria-pressed={inspectorOpen}
          onClick={onToggleInspector}
        >
          <span aria-hidden="true">☰</span>
        </button>
      </div>
    </div>
  );
}

export interface EditorFormatToolbarProps {
  selectedInspector: InspectorElement | null;
  applyPatch: (patch: InspectorPatch) => void;
}

export function EditorFormatToolbar({ selectedInspector, applyPatch }: EditorFormatToolbarProps) {
  return (
    <div
      className="editor-toolbar editor-toolbar--format"
      role="toolbar"
      aria-label="Форматирование"
    >
      <div className="editor-toolbar__section" role="group" aria-label="Текст">
        <span className="editor-toolbar__label">Текст</span>
        {(
          [
            ['left', 'По левому краю'],
            ['center', 'По центру'],
            ['right', 'По правому краю'],
          ] as const
        ).map(([value, title]) => (
          <button
            key={value}
            type="button"
            className={
              (selectedInspector?.textAlign || 'center') === value
                ? 'ghost-button ghost-button--small ghost-button--active'
                : 'ghost-button ghost-button--small'
            }
            disabled={!selectedInspector}
            title={title}
            aria-label={title}
            aria-pressed={(selectedInspector?.textAlign || 'center') === value}
            onClick={() => applyPatch({ textAlign: value })}
          >
            <AlignIcon align={value} />
          </button>
        ))}
        <span className="editor-toolbar__divider" aria-hidden="true" />
        <button
          type="button"
          className={
            selectedInspector?.isBold
              ? 'ghost-button ghost-button--small ghost-button--active'
              : 'ghost-button ghost-button--small'
          }
          disabled={!selectedInspector}
          aria-pressed={selectedInspector?.isBold ?? false}
          title="Жирный текст"
          onClick={() => applyPatch({ isBold: !selectedInspector?.isBold })}
        >
          <strong>Ж</strong>
        </button>
        <button
          type="button"
          className={
            selectedInspector?.isItalic
              ? 'ghost-button ghost-button--small ghost-button--active'
              : 'ghost-button ghost-button--small'
          }
          disabled={!selectedInspector}
          aria-pressed={selectedInspector?.isItalic ?? false}
          title="Курсив"
          onClick={() => applyPatch({ isItalic: !selectedInspector?.isItalic })}
        >
          <em>К</em>
        </button>
        <Select
          className="editor-toolbar__size"
          aria-label="Размер шрифта"
          disabled={!selectedInspector}
          value={selectedInspector?.fontSize ?? ''}
          onChange={(event) => applyPatch({ fontSize: event.target.value })}
        >
          <option value="">11</option>
          {[8, 9, 10, 12, 14, 16, 18, 24, 32, 48].map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </Select>
        <label className="editor-toolbar__color" title="Цвет текста">
          <span aria-hidden="true">А</span>
          <input
            type="color"
            aria-label="Цвет текста"
            disabled={!selectedInspector}
            value={selectedInspector?.fontColor || '#22242a'}
            onChange={(event) => applyPatch({ fontColor: event.target.value })}
          />
        </label>
        <span className="editor-toolbar__divider" aria-hidden="true" />
        {(
          [
            ['', 'Направление текста: горизонтально'],
            ['vertical', 'Направление текста: вертикально'],
            ['rotate', 'Направление текста: поворот'],
          ] as const
        ).map(([value, title]) => (
          <button
            key={value}
            type="button"
            className={
              (selectedInspector?.textDirection || '') === value
                ? 'ghost-button ghost-button--small ghost-button--active'
                : 'ghost-button ghost-button--small'
            }
            disabled={!selectedInspector}
            title={title}
            aria-label={title}
            aria-pressed={(selectedInspector?.textDirection || '') === value}
            onClick={() => applyPatch({ textDirection: value })}
          >
            <DirectionIcon value={value} />
          </button>
        ))}
      </div>
      <div className="editor-toolbar__section" role="group" aria-label="Стиль элементов">
        <span className="editor-toolbar__label">Стиль</span>
        <label className="editor-toolbar__color" title="Заливка">
          <FillColorIcon />
          <input
            type="color"
            aria-label="Заливка"
            disabled={!selectedInspector || isSequenceFlowType(selectedInspector.type)}
            value={selectedInspector?.fillColor || '#ffffff'}
            onChange={(event) => applyPatch({ fillColor: event.target.value })}
          />
        </label>
        <label className="editor-toolbar__color" title="Обводка">
          <StrokeColorIcon />
          <input
            type="color"
            aria-label="Обводка"
            disabled={!selectedInspector}
            value={selectedInspector?.strokeColor || '#22242a'}
            onChange={(event) => applyPatch({ strokeColor: event.target.value })}
          />
        </label>
        <span className="editor-toolbar__divider" aria-hidden="true" />
        <Select
          className="editor-toolbar__size editor-toolbar__size--wide"
          aria-label="Шрифт"
          disabled={!selectedInspector}
          value={selectedInspector?.fontFamily ?? ''}
          onChange={(event) => applyPatch({ fontFamily: event.target.value })}
        >
          <option value="">Шрифт</option>
          <option value="Inter">Inter</option>
          <option value="Arial">Arial</option>
          <option value="Georgia">Georgia</option>
          <option value="Times New Roman">Times New Roman</option>
          <option value="Courier New">Courier New</option>
          <option value="system-ui">Системный</option>
        </Select>
        <label className="editor-toolbar__cell" title="Толщина линии">
          <span>Толщина</span>
          <input
            type="number"
            aria-label="Толщина линии"
            min={1}
            max={6}
            disabled={!selectedInspector}
            value={selectedInspector?.strokeWidth ?? ''}
            placeholder="1"
            onChange={(event) => applyPatch({ strokeWidth: event.target.value })}
          />
        </label>
        <Select
          className="editor-toolbar__size"
          aria-label="Линия"
          disabled={!selectedInspector}
          value={selectedInspector?.strokeStyle ?? ''}
          onChange={(event) => applyPatch({ strokeStyle: event.target.value })}
        >
          <option value="">сплошная</option>
          <option value="dashed">пунктир</option>
          <option value="dotted">точки</option>
        </Select>
        <Select
          className="editor-toolbar__size"
          aria-label="Прозрачность"
          disabled={!selectedInspector}
          value={selectedInspector?.opacity || '1'}
          onChange={(event) => applyPatch({ opacity: event.target.value })}
        >
          {['1', '0.9', '0.8', '0.7', '0.6', '0.5', '0.4', '0.3', '0.2', '0.1'].map((value) => (
            <option key={value} value={value}>
              {Math.round(Number(value) * 100)}%
            </option>
          ))}
        </Select>
        <span className="editor-toolbar__divider" aria-hidden="true" />
        <button
          type="button"
          className="ghost-button ghost-button--small"
          disabled={
            !selectedInspector || (!selectedInspector.fillColor && !selectedInspector.strokeColor)
          }
          onClick={() => applyPatch({ fillColor: '', strokeColor: '' })}
        >
          Сбросить стиль
        </button>
      </div>
    </div>
  );
}
