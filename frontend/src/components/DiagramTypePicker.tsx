import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { createDiagram, fetchNotations, type NotationInfo } from '../lib/api';
import { SelectMenu } from './SelectMenu';
import { buildNewDiagram, DIAGRAM_KINDS, type DiagramKind } from '../lib/diagram-types';
import { withPortalDefaults } from '../lib/portal-defaults';
import { t } from '../lib/i18n';

const FALLBACK: NotationInfo[] = DIAGRAM_KINDS.map((kind) => ({
  name: kind.id,
  title: kind.title,
  diagram_type: kind.id,
  description: kind.description,
  icon: kind.id,
  builtin: true,
}));

/**
 * Создание схемы: нотации приходят из реестра ядра и модулей (5.6.1).
 * Если API недоступен, остаются встроенные процесс и хореография.
 */
export function DiagramTypePicker({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate();
  const [notations, setNotations] = useState<NotationInfo[]>(FALLBACK);
  const [notation, setNotation] = useState('process');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchNotations(controller.signal)
      .then((items) => {
        if (items.length > 0) {
          setNotations(items);
          setNotation((current) =>
            items.some((item) => item.name === current) ? current : (items[0]?.name ?? current),
          );
        }
      })
      .catch(() => {
        // Реестр недоступен — остаёмся на встроенном списке.
      });
    return () => controller.abort();
  }, []);

  const selected = notations.find((item) => item.name === notation) ?? FALLBACK[0]!;

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const title = t(selected?.title || 'Новая схема');
      // Встроенные нотации собираются локально, чтобы создание работало даже
      // со старым backend; модульные — силами реестра на сервере.
      const local = selected?.builtin
        ? withPortalDefaults(buildNewDiagram(selected.diagram_type as DiagramKind, title))
        : undefined;
      const diagram = await createDiagram(
        title,
        local,
        undefined,
        selected?.builtin ? undefined : selected?.name,
      );
      navigate(`/d/${diagram.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('не удалось создать диаграмму'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        compact ? 'diagram-type-picker diagram-type-picker--compact' : 'diagram-type-picker'
      }
    >
      <div className="diagram-type-picker__field">
        <span className="diagram-type-picker__label">{t('Тип схемы')}</span>
        <SelectMenu
          ariaLabel={t('Тип схемы')}
          className="diagram-type-picker__select"
          value={notation}
          options={notations.map((item) => ({ value: item.name, label: t(item.title) }))}
          onChange={setNotation}
        />
      </div>
      <button
        type="button"
        className="btn btn--ghost"
        onClick={() => void create()}
        disabled={busy}
      >
        {busy ? t('Создаю…') : t('Создать')}
      </button>
      {!compact ? <span className="page__subtitle">{t(selected?.description ?? '')}</span> : null}
      {error ? <p className="canvas__overlay--error">{error}</p> : null}
    </div>
  );
}
