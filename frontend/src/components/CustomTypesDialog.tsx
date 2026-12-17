import { useEffect, useRef, useState } from 'react';

import {
  CUSTOM_BASE_TYPES,
  createCustomType,
  customTypeIconUrl,
  normalizeCustomTypes,
  parseCustomTypeSet,
  serializeCustomTypeSet,
  type CustomType,
} from '../lib/custom-types';
import { downloadText } from '../lib/export';
import { Select } from './Select';
import { t } from '../lib/i18n';

/**
 * Реестр пользовательских элементов: создать, изменить, удалить, импортировать
 * и выгрузить набор. Сами элементы на холсте остаются стандартными BPMN-узлами.
 */
export function CustomTypesDialog({
  open,
  types,
  onSave,
  onClose,
}: {
  open: boolean;
  types: readonly CustomType[];
  onSave: (types: CustomType[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<CustomType[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setDraft(types.map((type) => ({ ...type, template: { ...type.template } })));
    setSelectedId(types[0]?.id ?? null);
    setNotice(null);
  }, [open, types]);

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

  const selected = draft.find((type) => type.id === selectedId) ?? null;

  const updateSelected = (patch: Partial<CustomType>) => {
    setDraft((current) =>
      current.map((type) => (type.id === selectedId ? { ...type, ...patch } : type)),
    );
  };

  const updateTemplate = (patch: Partial<CustomType['template']>) => {
    setDraft((current) =>
      current.map((type) =>
        type.id === selectedId ? { ...type, template: { ...type.template, ...patch } } : type,
      ),
    );
  };

  const addType = () => {
    const next = createCustomType(draft);
    setDraft((current) => [...current, next]);
    setSelectedId(next.id);
    setNotice(null);
  };

  const removeSelected = () => {
    if (!selected) {
      return;
    }
    const remaining = draft.filter((type) => type.id !== selected.id);
    setDraft(remaining);
    setSelectedId(remaining[0]?.id ?? null);
    setNotice(t('Тип удалён из палитры. Уже нарисованные элементы останутся стандартными узлами.'));
  };

  const importFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    const result = parseCustomTypeSet(await file.text());
    if (result.types.length === 0) {
      setNotice(result.warnings.join(' ') || t('В файле не нашлось типов.'));
      return;
    }
    setDraft((current) => {
      const merged = [...current];
      for (const type of result.types) {
        const index = merged.findIndex((item) => item.id === type.id);
        if (index >= 0) {
          merged[index] = type;
        } else {
          merged.push(type);
        }
      }
      return merged;
    });
    const first = result.types[0];
    if (first) {
      setSelectedId(first.id);
    }
    setNotice(
      result.warnings.length > 0
        ? t('Импортировано типов: {0}. {1}', {
            0: result.types.length,
            1: result.warnings.join(' '),
          })
        : t('Импортировано типов: {0}.', { 0: result.types.length }),
    );
    if (fileRef.current) {
      fileRef.current.value = '';
    }
  };

  const save = () => {
    const normalized = normalizeCustomTypes(draft);
    if (normalized.warnings.length > 0) {
      setNotice(normalized.warnings.join(' '));
      return;
    }
    onSave(normalized.types);
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="dialog dialog--wide custom-types-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('Свои элементы')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">{t('Свои элементы')}</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Закрыть')}{' '}
          </button>
        </header>

        <p className="dialog__hint">
          {t(
            'Создайте тип, сохраните набор — он появится в палитре слева отдельной группой. Выберите плитку и кликните на холст: получится стандартный BPMN-узел с атрибутом',
          )}{' '}
          <code>bs:custom-type</code>
          {t(
            ', поэтому Camunda Modeler откроет его как обычную задачу или событие. Шаблон расширений попадает в',
          )}{' '}
          <code>camunda:properties</code> {t('нового элемента.')}{' '}
        </p>

        <div className="custom-types">
          <aside className="custom-types__list" aria-label={t('Список своих типов')}>
            <button type="button" className="ghost-button" onClick={addType}>
              {t('+ Добавить тип')}{' '}
            </button>
            {draft.length === 0 ? (
              <p className="dialog__hint">{t('Пока нет своих типов.')}</p>
            ) : (
              <ul>
                {draft.map((type) => (
                  <li key={type.id}>
                    <button
                      type="button"
                      className={
                        type.id === selectedId
                          ? 'custom-types__item custom-types__item--active'
                          : 'custom-types__item'
                      }
                      onClick={() => {
                        setSelectedId(type.id);
                        setNotice(null);
                      }}
                    >
                      <img src={customTypeIconUrl(type.icon)} alt="" aria-hidden="true" />
                      <span>
                        <strong>{type.name || t('Без названия')}</strong>
                        <small>{type.category}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="custom-types__io">
              <label className="ghost-button ghost-button--small">
                {t('Импорт')}{' '}
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(event) => void importFile(event.target.files?.[0])}
                />
              </label>
              <button
                type="button"
                className="ghost-button ghost-button--small"
                disabled={draft.length === 0}
                onClick={() =>
                  downloadText(
                    serializeCustomTypeSet(draft),
                    'bpmn-custom-types.json',
                    'application/json',
                  )
                }
              >
                {t('Экспорт')}{' '}
              </button>
            </div>
          </aside>

          <div className="custom-types__editor">
            {selected ? (
              <>
                <label className="settings-field">
                  <span>{t('Название')}</span>
                  <input
                    value={selected.name}
                    maxLength={80}
                    placeholder={t('Согласование с юристом')}
                    onChange={(event) => updateSelected({ name: event.target.value })}
                  />
                </label>
                <div className="custom-types__row">
                  <label className="settings-field">
                    <span>{t('Категория палитры')}</span>
                    <input
                      value={selected.category}
                      maxLength={40}
                      placeholder={t('Свои элементы')}
                      onChange={(event) => updateSelected({ category: event.target.value })}
                    />
                  </label>
                  <label className="settings-field">
                    <span>{t('Базовый узел')}</span>
                    <Select
                      value={selected.baseType}
                      onChange={(event) => updateSelected({ baseType: event.target.value })}
                    >
                      {CUSTOM_BASE_TYPES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                  </label>
                </div>

                <label className="settings-field">
                  <span>{t('Иконка (SVG)')}</span>
                  <textarea
                    rows={3}
                    value={selected.icon}
                    placeholder={t('<svg …>…</svg>; пусто — стандартная иконка')}
                    onChange={(event) => updateSelected({ icon: event.target.value })}
                  />
                </label>
                <div className="custom-types__preview">
                  <img src={customTypeIconUrl(selected.icon)} alt={t('Предпросмотр иконки')} />
                  <span>
                    {t(
                      'Пустой или некорректный SVG заменяется стандартной иконкой; скрипты внутри SVG не выполняются.',
                    )}{' '}
                  </span>
                </div>

                <label className="settings-field">
                  <span>{t('Название нового элемента')}</span>
                  <input
                    value={selected.template.name}
                    maxLength={80}
                    placeholder={selected.name || t('Без подписи')}
                    onChange={(event) => updateTemplate({ name: event.target.value })}
                  />
                </label>

                <div className="custom-types__properties">
                  <span className="settings-field">
                    <span>{t('Шаблон расширений (camunda:properties)')}</span>
                  </span>
                  {selected.template.properties.map((property, index) => (
                    <div className="attr-row" key={index}>
                      <input
                        aria-label={t('Имя свойства шаблона')}
                        value={property.name}
                        placeholder={t('ключ')}
                        onChange={(event) =>
                          updateTemplate({
                            properties: selected.template.properties.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, name: event.target.value } : item,
                            ),
                          })
                        }
                      />
                      <input
                        aria-label={t('Значение свойства шаблона')}
                        value={property.value}
                        placeholder={t('значение')}
                        onChange={(event) =>
                          updateTemplate({
                            properties: selected.template.properties.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, value: event.target.value } : item,
                            ),
                          })
                        }
                      />
                      <button
                        type="button"
                        className="ghost-button ghost-button--small"
                        title={t('Удалить свойство')}
                        aria-label={t('Удалить свойство шаблона')}
                        onClick={() =>
                          updateTemplate({
                            properties: selected.template.properties.filter(
                              (_item, itemIndex) => itemIndex !== index,
                            ),
                          })
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="ghost-button ghost-button--small"
                    onClick={() =>
                      updateTemplate({
                        properties: [...selected.template.properties, { name: '', value: '' }],
                      })
                    }
                  >
                    {t('Добавить свойство')}{' '}
                  </button>
                </div>

                <p className="dialog__hint">
                  ID: <code>{selected.id}</code>
                  {t(
                    '. Удаление типа не меняет XML уже нарисованных элементов — они просто перестают быть «своими».',
                  )}{' '}
                </p>
                <button
                  type="button"
                  className="ghost-button ghost-button--danger"
                  onClick={removeSelected}
                >
                  {t('Удалить тип')}{' '}
                </button>
              </>
            ) : (
              <p className="dialog__hint">{t('Выберите тип слева или добавьте новый.')}</p>
            )}
          </div>
        </div>

        {notice ? (
          <p className="dialog__error" role="status">
            {notice}
          </p>
        ) : null}

        <footer className="dialog__footer">
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Отмена')}{' '}
          </button>
          <button type="button" className="ghost-button ghost-button--primary" onClick={save}>
            {t('Сохранить набор')}{' '}
          </button>
        </footer>
      </section>
    </div>
  );
}
