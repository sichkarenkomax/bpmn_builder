import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { Select } from './Select';

import {
  AUTOSAVE_DEFAULT_SECONDS,
  AUTOSAVE_MAX_SECONDS,
  AUTOSAVE_MIN_SECONDS,
  clampAutosaveSeconds,
} from '../lib/autosave';
import type { CanvasMouseMode } from '../lib/mouse-settings';
import type { ValidationMode } from '../lib/validation-settings';
import { t } from '../lib/i18n';

export type DiagramMetaStatus = 'draft' | 'approved' | 'archived';

export type DiagramMetaDraft = {
  title: string;
  description: string;
  status: DiagramMetaStatus;
  versionRetentionDays: string;
  versionLimit: string;
};

/**
 * Настройки схемы. Показывают действующие значения и переопределяют
 * глобальные настройки только для открытой диаграммы.
 */
export function SettingsDialog({
  open,
  meta,
  metaSaving,
  metaError,
  onMetaChange,
  onMetaSave,
  autosaveSeconds,
  onAutosaveChange,
  validationMode,
  onValidationModeChange,
  markdownToolbar,
  onMarkdownToolbarChange,
  mouseMode,
  onMouseModeChange,
  typePalette,
  onTypePaletteChange,
  resizeTasks,
  resizeOthers,
  compactBoundaryEvents,
  onResizeChange,
  defaultTheme,
  onDefaultThemeChange,
  onSavePortalDefaults,
  hasOverrides,
  onResetOverrides,
  onClose,
}: {
  open: boolean;
  meta: DiagramMetaDraft;
  metaSaving: boolean;
  metaError: string | null;
  onMetaChange: (patch: Partial<DiagramMetaDraft>) => void;
  onMetaSave: () => void;
  autosaveSeconds: number;
  onAutosaveChange: (seconds: number) => void;
  validationMode: ValidationMode;
  onValidationModeChange: (mode: ValidationMode) => void;
  markdownToolbar: boolean;
  onMarkdownToolbarChange: (enabled: boolean) => void;
  mouseMode: CanvasMouseMode;
  onMouseModeChange: (mode: CanvasMouseMode) => void;
  typePalette: boolean;
  onTypePaletteChange: (enabled: boolean) => void;
  resizeTasks: boolean;
  resizeOthers: boolean;
  compactBoundaryEvents: boolean;
  onResizeChange: (patch: {
    tasks?: boolean;
    others?: boolean;
    compactBoundaryEvents?: boolean;
  }) => void;
  defaultTheme: 'colored' | 'mono';
  onDefaultThemeChange: (theme: 'colored' | 'mono') => void;
  onSavePortalDefaults: () => void;
  hasOverrides: boolean;
  onResetOverrides: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'schema' | 'view'>('schema');
  const [periodDraft, setPeriodDraft] = useState(String(autosaveSeconds));

  useEffect(() => {
    if (!open) {
      return;
    }
    setTab('schema');
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setPeriodDraft(String(autosaveSeconds));
  }, [open, autosaveSeconds]);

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

  const commitPeriod = () => {
    const next = clampAutosaveSeconds(Number(periodDraft));
    setPeriodDraft(String(next));
    onAutosaveChange(next);
  };

  if (!open) {
    return null;
  }

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('Настройки схемы')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">{t('Настройки схемы')}</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Закрыть')}{' '}
          </button>
        </header>

        <div className="dialog-tabs" role="tablist" aria-label={t('Разделы настроек схемы')}>
          <button
            type="button"
            role="tab"
            id="settings-tab-schema"
            aria-selected={tab === 'schema'}
            aria-controls="settings-panel-schema"
            className={tab === 'schema' ? 'dialog-tab dialog-tab--active' : 'dialog-tab'}
            onClick={() => setTab('schema')}
          >
            {t('Схема')}{' '}
          </button>
          <button
            type="button"
            role="tab"
            id="settings-tab-view"
            aria-selected={tab === 'view'}
            aria-controls="settings-panel-view"
            className={tab === 'view' ? 'dialog-tab dialog-tab--active' : 'dialog-tab'}
            onClick={() => setTab('view')}
          >
            {t('Вид')}{' '}
          </button>
        </div>

        {tab === 'schema' ? (
          <div
            id="settings-panel-schema"
            role="tabpanel"
            aria-labelledby="settings-tab-schema"
            className="dialog-form"
          >
            <label>
              <span>{t('Название')}</span>
              <input
                value={meta.title}
                maxLength={255}
                onChange={(event) => onMetaChange({ title: event.target.value })}
              />
            </label>
            <label>
              <span>{t('Описание')}</span>
              <textarea
                rows={4}
                value={meta.description}
                maxLength={5000}
                placeholder={t('Что описывает процесс, границы, ответственные…')}
                onChange={(event) => onMetaChange({ description: event.target.value })}
              />
            </label>
            <label>
              <span>{t('Статус')}</span>
              <Select
                value={meta.status}
                onChange={(event) =>
                  onMetaChange({ status: event.target.value as DiagramMetaStatus })
                }
              >
                <option value="draft">{t('Черновик')}</option>
                <option value="approved">{t('Утверждена')}</option>
                <option value="archived">{t('В архиве')}</option>
              </Select>
            </label>
            <label>
              <span>{t('Хранить версии, дней')}</span>
              <input
                inputMode="numeric"
                value={meta.versionRetentionDays}
                placeholder={t('как в глобальных настройках')}
                onChange={(event) => onMetaChange({ versionRetentionDays: event.target.value })}
              />
            </label>
            <label>
              <span>{t('Максимум версий')}</span>
              <input
                inputMode="numeric"
                value={meta.versionLimit}
                placeholder={t('как в глобальных настройках')}
                onChange={(event) => onMetaChange({ versionLimit: event.target.value })}
              />
            </label>
            <p className="dialog__hint">
              {t(
                'Пустое поле наследует глобальную политику. Закреплённые и текущая версии не удаляются; чистка выполняется дважды в сутки.',
              )}{' '}
            </p>

            {metaError ? <p className="dialog__error">{metaError}</p> : null}

            <footer className="dialog__footer">
              <button
                type="button"
                className="ghost-button"
                onClick={onClose}
                disabled={metaSaving}
              >
                {t('Отмена')}{' '}
              </button>
              <button
                type="button"
                className="ghost-button ghost-button--primary"
                onClick={onMetaSave}
                disabled={metaSaving}
              >
                {metaSaving ? t('Сохраняю…') : t('Сохранить')}
              </button>
            </footer>
          </div>
        ) : (
          <div
            id="settings-panel-view"
            role="tabpanel"
            aria-labelledby="settings-tab-view"
            className="dialog-form"
          >
            <p className="dialog__hint">
              {t('Здесь меняются значения только для этой схемы. Остальные схемы используют')}{' '}
              <Link to="/settings" target="_blank" rel="noreferrer">
                {t('глобальные настройки')}{' '}
              </Link>
              {t('. Горячие клавиши теперь настраиваются там же.')}{' '}
            </p>

            <div className="settings-section">
              <h3 className="settings-section__title">{t('Размеры элементов')}</h3>
              <label className="settings-field settings-field--checkbox">
                <span>{t('Задачи, подпроцессы и комментарии тянутся за ручки')}</span>
                <input
                  type="checkbox"
                  checked={resizeTasks}
                  onChange={(event) => onResizeChange({ tasks: event.target.checked })}
                />
              </label>
              <label className="settings-field settings-field--checkbox">
                <span>{t('События, шлюзы и данные тянутся за ручки')}</span>
                <input
                  type="checkbox"
                  checked={resizeOthers}
                  onChange={(event) => onResizeChange({ others: event.target.checked })}
                />
              </label>
              <label className="settings-field settings-field--checkbox">
                <span>{t('Компактные граничные события (18×18 вместо 36×36)')}</span>
                <input
                  type="checkbox"
                  checked={compactBoundaryEvents}
                  onChange={(event) =>
                    onResizeChange({ compactBoundaryEvents: event.target.checked })
                  }
                />
              </label>
              <p className="dialog__hint">
                {t(
                  'Разрешения действуют на эту схему и сохраняются вместе с ней. Компактность меняет только новые граничные события — уже нарисованные остаются как есть.',
                )}{' '}
              </p>
              <div className="settings-inline-action">
                <button
                  type="button"
                  className="ghost-button ghost-button--small"
                  onClick={onSavePortalDefaults}
                >
                  {t('Сделать значениями по умолчанию для новых схем')}{' '}
                </button>
              </div>
            </div>

            <div className="settings-section">
              <h3 className="settings-section__title">{t('Тема по умолчанию')}</h3>
              <label className="settings-field">
                <span>{t('Схемы без собственной темы открываются в теме')}</span>
                <Select
                  value={defaultTheme}
                  onChange={(event) =>
                    onDefaultThemeChange(event.target.value === 'colored' ? 'colored' : 'mono')
                  }
                >
                  <option value="mono">{t('Чёрно-белая')}</option>
                  <option value="colored">{t('Цветная')}</option>
                </Select>
              </label>
              <p className="dialog__hint">
                {t(
                  'Действует на схемы, где тема не задана явно. Если тема выбрана в диалоге «Тема», она важнее этой настройки.',
                )}{' '}
              </p>
            </div>

            <div className="settings-section">
              <h3 className="settings-section__title">{t('Автосохранение')}</h3>
              <label className="settings-field">
                <span>{t('Период сохранения на сервер, секунд')}</span>
                <input
                  type="number"
                  min={AUTOSAVE_MIN_SECONDS}
                  max={AUTOSAVE_MAX_SECONDS}
                  value={periodDraft}
                  onChange={(event) => setPeriodDraft(event.target.value)}
                  onBlur={commitPeriod}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      commitPeriod();
                    }
                  }}
                />
              </label>
              <p className="dialog__hint">
                {t('По умолчанию в глобальных настройках')} {AUTOSAVE_DEFAULT_SECONDS}{' '}
                {t('с, допустимо от')} {AUTOSAVE_MIN_SECONDS} {t('до')} {AUTOSAVE_MAX_SECONDS}{' '}
                {t('с. Локальный черновик пишется чаще — он страхует от потери правок.')}{' '}
              </p>
            </div>

            <div className="settings-section">
              <h3 className="settings-section__title">{t('Проверка схемы')}</h3>
              <label className="settings-field">
                <span>{t('Когда проверять')}</span>
                <Select
                  value={validationMode}
                  onChange={(event) => onValidationModeChange(event.target.value as ValidationMode)}
                >
                  <option value="after-save">{t('После сохранения')}</option>
                  <option value="manual">{t('Только по требованию')}</option>
                </Select>
              </label>
              <p className="dialog__hint">
                {t(
                  '«После сохранения» обновляет отчёт и маркеры автоматически. «Только по требованию» запускает проверку кнопкой «Проверить» или горячей клавишей.',
                )}{' '}
              </p>
            </div>

            <div className="settings-section">
              <h3 className="settings-section__title">{t('Редактор')}</h3>
              <label className="settings-field settings-field--checkbox">
                <input
                  type="checkbox"
                  checked={markdownToolbar}
                  onChange={(event) => onMarkdownToolbarChange(event.target.checked)}
                />
                <span>{t('Markdown-панель в документации элемента')}</span>
              </label>
              <p className="dialog__hint">
                {t(
                  'Включает панель форматирования (заголовки, списки, ссылки) и предпросмотр в инспекторе. Выключите, чтобы вернуться к простому текстовому полю.',
                )}{' '}
              </p>
              <label className="settings-field settings-field--checkbox">
                <input
                  type="checkbox"
                  checked={typePalette}
                  onChange={(event) => onTypePaletteChange(event.target.checked)}
                />
                <span>{t('Палитра смены типа сразу в ПКМ-меню')}</span>
              </label>
              <p className="dialog__hint">
                {t(
                  'Показывает палитру значков слева от ПКМ-меню сразу после правого клика по элементу. Выключенная настройка прячет палитру, но оставляет пункт «Сменить тип» в меню.',
                )}{' '}
              </p>
              <label className="settings-field">
                <span>{t('Левая кнопка на пустом холсте')}</span>
                <Select
                  value={mouseMode}
                  onChange={(event) => onMouseModeChange(event.target.value as CanvasMouseMode)}
                >
                  <option value="select">{t('Выделение рамкой')}</option>
                  <option value="pan">{t('Перемещение холста')}</option>
                </Select>
              </label>
              <p className="dialog__hint">
                {t(
                  'Средняя кнопка мыши всегда двигает холст. В режиме выделения рамка захватывает элементы, целиком попавшие внутрь; Shift добавляет их к текущему выделению.',
                )}{' '}
              </p>
            </div>

            <footer className="dialog__footer">
              <button
                type="button"
                className="ghost-button"
                onClick={onResetOverrides}
                disabled={!hasOverrides}
                title={t('Вернуть значения из глобальных настроек')}
              >
                {t('Сбросить для схемы')}{' '}
              </button>
              <button
                type="button"
                className="ghost-button ghost-button--primary"
                onClick={onClose}
              >
                {t('Готово')}{' '}
              </button>
            </footer>
          </div>
        )}
      </section>
    </div>
  );
}
