import { useEffect, useState } from 'react';

import { Select } from '../components/Select';
import { fetchValidationRules, type ValidationRuleInfo } from '../lib/api';
import { ShortcutEditor } from '../components/ShortcutEditor';
import {
  AUTOSAVE_DEFAULT_SECONDS,
  AUTOSAVE_MAX_SECONDS,
  AUTOSAVE_MIN_SECONDS,
  clampAutosaveSeconds,
  loadAutosaveSeconds,
  saveAutosaveSeconds,
} from '../lib/autosave';
import {
  loadCanvasMouseMode,
  saveCanvasMouseMode,
  type CanvasMouseMode,
} from '../lib/mouse-settings';
import { loadMarkdownToolbarEnabled, saveMarkdownToolbarEnabled } from '../lib/markdown-settings';
import { loadPortalDefaults, savePortalDefaults } from '../lib/portal-defaults';
import {
  loadResizeDefaults,
  saveResizeDefaults,
  type ResizeDefaults,
} from '../lib/resize-defaults';
import { loadShortcuts, saveShortcuts, type ShortcutMap } from '../lib/shortcuts';
import { getLocale, setLocale, type Locale } from '../lib/i18n';
import { flushPreferencesToAccount, syncPreferencesToAccount } from '../lib/preferences';
import { loadSimulationManual, saveSimulationManual } from '../lib/simulation-settings';
import { loadTypePaletteEnabled, saveTypePaletteEnabled } from '../lib/type-palette';
import {
  loadDisabledStyleRules,
  loadGatewayBranchCondition,
  loadValidationMode,
  loadValidationStrict,
  loadValidationStyle,
  saveDisabledStyleRules,
  saveGatewayBranchCondition,
  saveValidationMode,
  saveValidationStrict,
  saveValidationStyle,
  type GatewayBranchCondition,
  type ValidationMode,
} from '../lib/validation-settings';
import { t } from '../lib/i18n';

/**
 * Глобальные настройки платформы. Действуют на все схемы, в которых значение
 * не переопределено вручную в «Настройках схемы» редактора.
 */
export function SettingsPage() {
  const [autosaveDraft, setAutosaveDraft] = useState(() => String(loadAutosaveSeconds()));
  const [validationMode, setValidationMode] = useState<ValidationMode>(() => loadValidationMode());
  const [validationStyle, setValidationStyle] = useState(() => loadValidationStyle());
  const [validationStrict, setValidationStrict] = useState(() => loadValidationStrict());
  const [styleRules, setStyleRules] = useState<ValidationRuleInfo[]>([]);
  const [disabledStyleRules, setDisabledStyleRules] = useState<string[]>(() =>
    loadDisabledStyleRules(),
  );
  const [simulationManual, setSimulationManual] = useState(() => loadSimulationManual());
  const [branchCondition, setBranchCondition] = useState<GatewayBranchCondition>(() =>
    loadGatewayBranchCondition(),
  );
  const [markdownToolbar, setMarkdownToolbar] = useState(() => loadMarkdownToolbarEnabled());
  const [typePalette, setTypePalette] = useState(() => loadTypePaletteEnabled());
  const [mouseMode, setMouseMode] = useState<CanvasMouseMode>(() => loadCanvasMouseMode());
  const [resizeDefaults, setResizeDefaults] = useState<ResizeDefaults>(() => loadResizeDefaults());
  const [defaultTheme, setDefaultTheme] = useState<'colored' | 'mono'>(() => {
    const theme = loadPortalDefaults().theme;
    return theme === 'colored' ? 'colored' : 'mono';
  });
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(() => loadShortcuts());
  const [saved, setSaved] = useState(false);
  const [locale, setLocaleState] = useState<Locale>(() => getLocale());

  useEffect(() => {
    const controller = new AbortController();
    void fetchValidationRules(controller.signal)
      .then((rules) => {
        setStyleRules(rules.filter((rule) => rule.category === 'style'));
      })
      .catch(() => {
        // Каталог — подсказка: без сети настройка всё равно сохраняется.
      });
    return () => controller.abort();
  }, []);

  const toggleStyleRule = (ruleId: string, enabled: boolean) => {
    const next = enabled
      ? disabledStyleRules.filter((item) => item !== ruleId)
      : [...disabledStyleRules, ruleId];
    setDisabledStyleRules(saveDisabledStyleRules(next));
    flashSaved();
  };

  const flashSaved = () => {
    setSaved(true);
    // 4.18: личные предпочтения уезжают в учётную запись, а не остаются
    // только в localStorage этого браузера.
    syncPreferencesToAccount();
    window.setTimeout(() => setSaved(false), 1800);
  };

  const commitAutosave = () => {
    const next = saveAutosaveSeconds(clampAutosaveSeconds(Number(autosaveDraft)));
    setAutosaveDraft(String(next));
    flashSaved();
  };

  const changeResize = (patch: Partial<ResizeDefaults>) => {
    const next = saveResizeDefaults({ ...resizeDefaults, ...patch });
    setResizeDefaults(next);
    flashSaved();
  };

  const changeLocale = (next: Locale) => {
    if (next === locale) {
      return;
    }
    setLocale(next);
    setLocaleState(next);
    // Строки модулей вычисляются на импорте, поэтому после сохранения
    // перезагружаем страницу уже на новом языке.
    void flushPreferencesToAccount().finally(() => window.location.reload());
  };

  return (
    <section className="page page--list settings-page">
      <header className="page-head">
        <div className="page-head__text">
          <span className="page-head__eyebrow">{t('Платформа')}</span>
          <h1 className="page-head__title">{t('Настройки')}</h1>
          <p className="page-head__subtitle">
            {t('Действуют на все схемы, где значение не переопределено в редакторе.')}{' '}
          </p>
        </div>
        <div className="page-head__actions">
          <span className="settings-saved" role="status" aria-live="polite">
            {saved ? t('Сохранено') : ''}
          </span>
        </div>
      </header>

      <div className="settings-card">
        <h2 className="settings-card__title">{t('Язык интерфейса')}</h2>
        <div className="settings-section">
          <label className="settings-field">
            <span>{t('Язык')}</span>
            <Select value={locale} onChange={(event) => changeLocale(event.target.value as Locale)}>
              <option value="ru">Русский</option>
              <option value="en">English</option>
            </Select>
          </label>
          <p className="dialog__hint">{t('Язык сохраняется в учётной записи и браузере.')} </p>
        </div>
      </div>

      <div className="settings-card">
        <h2 className="settings-card__title">{t('Платформа')}</h2>

        <div className="settings-section">
          <h3 className="settings-section__title">{t('Автосохранение')}</h3>
          <label className="settings-field">
            <span>{t('Период сохранения на сервер, секунд')}</span>
            <input
              type="number"
              min={AUTOSAVE_MIN_SECONDS}
              max={AUTOSAVE_MAX_SECONDS}
              value={autosaveDraft}
              onChange={(event) => setAutosaveDraft(event.target.value)}
              onBlur={commitAutosave}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitAutosave();
                }
              }}
            />
          </label>
          <p className="dialog__hint">
            {t('По умолчанию')} {AUTOSAVE_DEFAULT_SECONDS} {t('с (3 минуты), допустимо от')}{' '}
            {AUTOSAVE_MIN_SECONDS} {t('до')} {AUTOSAVE_MAX_SECONDS}{' '}
            {t('с. Локальный черновик пишется чаще — он страхует от потери правок.')}{' '}
          </p>
        </div>

        <div className="settings-section">
          <h3 className="settings-section__title">{t('Проверка схемы')}</h3>
          <label className="settings-field">
            <span>{t('Когда проверять')}</span>
            <Select
              value={validationMode}
              onChange={(event) => {
                setValidationMode(saveValidationMode(event.target.value as ValidationMode));
                flashSaved();
              }}
            >
              <option value="manual">{t('Только по требованию')}</option>
              <option value="after-save">{t('После сохранения')}</option>
            </Select>
          </label>
          <p className="dialog__hint">
            {t(
              '«Только по требованию» — значение по умолчанию: проверка запускается кнопкой «Проверить» или горячей клавишей. «После сохранения» обновляет отчёт автоматически.',
            )}{' '}
          </p>
          <label className="settings-field settings-field--checkbox">
            <input
              type="checkbox"
              checked={validationStyle}
              onChange={(event) => {
                setValidationStyle(saveValidationStyle(event.target.checked));
                flashSaved();
              }}
            />
            <span>{t('Правила хорошего тона (BPMN-STYLE-*)')}</span>
          </label>
          <p className="dialog__hint">
            {t(
              'Рекомендации по качеству схемы не блокируют сохранение и не делают отчёт невалидным. Ниже каждую рекомендацию можно выключить отдельно; это действует на проверки из редактора и не меняет конфиг сервера для CI.',
            )}{' '}
          </p>
          {styleRules.length > 0 ? (
            <div className="settings-style-rules">
              {styleRules.map((rule) => (
                <label
                  key={rule.rule_id}
                  className="settings-field settings-field--checkbox"
                  title={t(rule.description)}
                >
                  <input
                    type="checkbox"
                    checked={!disabledStyleRules.includes(rule.rule_id)}
                    onChange={(event) => toggleStyleRule(rule.rule_id, event.currentTarget.checked)}
                  />
                  <span>
                    {t(rule.title)} <small className="settings-rule-id">{rule.rule_id}</small>
                  </span>
                </label>
              ))}
            </div>
          ) : null}
          <label className="settings-field settings-field--checkbox">
            <input
              type="checkbox"
              checked={validationStrict}
              onChange={(event) => {
                setValidationStrict(saveValidationStrict(event.target.checked));
                flashSaved();
              }}
            />
            <span>{t('Строгий режим рекомендаций')}</span>
          </label>
          <p className="dialog__hint">
            {t(
              'В строгом режиме рекомендации показываются как предупреждения: они заметнее, но по-прежнему не влияют на поле «valid».',
            )}{' '}
          </p>
          <label className="settings-field">
            <span>{t('«Ветка без условия» проверять по')}</span>
            <Select
              value={branchCondition}
              onChange={(event) => {
                setBranchCondition(
                  saveGatewayBranchCondition(event.target.value as GatewayBranchCondition),
                );
                flashSaved();
              }}
            >
              <option value="expression">{t('Условию (conditionExpression)')}</option>
              <option value="name">{t('Названию потока')}</option>
            </Select>
          </label>
          <p className="dialog__hint">
            {t(
              'Поток по умолчанию не проверяется в обоих режимах. В режиме названия ветка считается заполненной, даже если условие не задано.',
            )}{' '}
          </p>
        </div>
      </div>

      <div className="settings-card">
        <h2 className="settings-card__title">{t('Симуляция')}</h2>

        <div className="settings-section">
          <h3 className="settings-section__title">{t('Выбор ветки')}</h3>
          <label className="settings-field settings-field--checkbox">
            <input
              type="checkbox"
              checked={simulationManual}
              onChange={(event) => {
                setSimulationManual(saveSimulationManual(event.target.checked));
                flashSaved();
              }}
            />
            <span>{t('По умолчанию выбирать ветку вручную')}</span>
          </label>
          <p className="dialog__hint">
            {t(
              'Чекбокс в панели симуляции включён по умолчанию: прогон останавливается на шлюзе до вычисления условий, и вы сами выбираете поток. Параллельный шлюз проходит все ветки без выбора.',
            )}{' '}
          </p>
        </div>
      </div>

      <div className="settings-card">
        <h2 className="settings-card__title">{t('Редактор')}</h2>

        <div className="settings-section">
          <h3 className="settings-section__title">{t('Поведение')}</h3>
          <label className="settings-field settings-field--checkbox">
            <input
              type="checkbox"
              checked={markdownToolbar}
              onChange={(event) => {
                setMarkdownToolbar(saveMarkdownToolbarEnabled(event.target.checked));
                flashSaved();
              }}
            />
            <span>{t('Markdown-панель в документации элемента')}</span>
          </label>
          <p className="dialog__hint">
            {t('Панель форматирования и предпросмотр в инспекторе. По умолчанию включена.')}{' '}
          </p>
          <label className="settings-field settings-field--checkbox">
            <input
              type="checkbox"
              checked={typePalette}
              onChange={(event) => {
                setTypePalette(saveTypePaletteEnabled(event.target.checked));
                flashSaved();
              }}
            />
            <span>{t('Палитра смены типа сразу в ПКМ-меню')}</span>
          </label>
          <p className="dialog__hint">
            {t(
              'Показывает палитру значков слева от ПКМ-меню сразу после правого клика по элементу. По умолчанию включена.',
            )}{' '}
          </p>
          <label className="settings-field">
            <span>{t('Левая кнопка на пустом холсте')}</span>
            <Select
              value={mouseMode}
              onChange={(event) => {
                setMouseMode(saveCanvasMouseMode(event.target.value as CanvasMouseMode));
                flashSaved();
              }}
            >
              <option value="select">{t('Выделение рамкой')}</option>
              <option value="pan">{t('Перемещение холста')}</option>
            </Select>
          </label>
          <p className="dialog__hint">
            {t('По умолчанию — выделение рамкой. Средняя кнопка мыши всегда двигает холст.')}{' '}
          </p>
        </div>
      </div>

      <div className="settings-card">
        <h2 className="settings-card__title">{t('Вид схемы')}</h2>
        <p className="dialog__hint">
          {t(
            'Значения по умолчанию для новых и неизменённых схем. В редакторе их можно переопределить для конкретной диаграммы.',
          )}{' '}
        </p>
        <div className="settings-section">
          <h3 className="settings-section__title">{t('Тема по умолчанию')}</h3>
          <label className="settings-field">
            <span>{t('Схемы без собственной темы открываются в теме')}</span>
            <Select
              value={defaultTheme}
              onChange={(event) => {
                const next = event.target.value === 'colored' ? 'colored' : 'mono';
                savePortalDefaults({ ...loadPortalDefaults(), theme: next });
                setDefaultTheme(next);
                flashSaved();
              }}
            >
              <option value="mono">{t('Чёрно-белая')}</option>
              <option value="colored">{t('Цветная')}</option>
            </Select>
          </label>
          <p className="dialog__hint">
            {t('Действует на схемы, где тема не задана явно; выбор в диалоге «Тема» важнее.')}{' '}
          </p>
        </div>

        <div className="settings-section">
          <h3 className="settings-section__title">{t('Размеры элементов')}</h3>
          <label className="settings-field settings-field--checkbox">
            <input
              type="checkbox"
              checked={resizeDefaults.tasks}
              onChange={(event) => changeResize({ tasks: event.target.checked })}
            />
            <span>{t('Задачи и подпроцессы тянутся за ручки')}</span>
          </label>
          <label className="settings-field settings-field--checkbox">
            <input
              type="checkbox"
              checked={resizeDefaults.others}
              onChange={(event) => changeResize({ others: event.target.checked })}
            />
            <span>{t('Остальные элементы тянутся за ручки')}</span>
          </label>
          <label className="settings-field settings-field--checkbox">
            <input
              type="checkbox"
              checked={resizeDefaults.compactBoundaryEvents}
              onChange={(event) => changeResize({ compactBoundaryEvents: event.target.checked })}
            />
            <span>{t('Компактные граничные события')}</span>
          </label>
        </div>
      </div>

      <div className="settings-card">
        <h2 className="settings-card__title">{t('Горячие клавиши')}</h2>
        <ShortcutEditor
          shortcuts={shortcuts}
          onChange={(next) => {
            setShortcuts(next);
            saveShortcuts(next);
            flashSaved();
          }}
        />
      </div>
    </section>
  );
}
