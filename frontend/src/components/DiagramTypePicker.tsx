import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { createDiagram } from '../lib/api';
import { SelectMenu } from './SelectMenu';
import {
  buildNewDiagram,
  diagramKindTitle,
  DIAGRAM_KINDS,
  type DiagramKind,
} from '../lib/diagram-types';
import { withPortalDefaults } from '../lib/portal-defaults';

/**
 * Создание схемы: сначала выбираем, что моделируем — процесс или хореографию.
 * Шаблоны готовых схем больше не нужны: пустой документ нужного типа
 * собирается сразу.
 */
export function DiagramTypePicker({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate();
  const [kind, setKind] = useState<DiagramKind>('process');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const title = diagramKindTitle(kind);
      const diagram = await createDiagram(title, withPortalDefaults(buildNewDiagram(kind)));
      navigate(`/d/${diagram.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'не удалось создать диаграмму');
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
        <span className="diagram-type-picker__label">Тип схемы</span>
        <SelectMenu
          ariaLabel="Тип схемы"
          className="diagram-type-picker__select"
          value={kind}
          options={DIAGRAM_KINDS.map((item) => ({ value: item.id, label: item.title }))}
          onChange={(value) => setKind(value as DiagramKind)}
        />
      </div>
      <button
        type="button"
        className="btn btn--ghost"
        onClick={() => void create()}
        disabled={busy}
      >
        {busy ? 'Создаю…' : 'Создать'}
      </button>
      {!compact ? (
        <span className="page__subtitle">
          {DIAGRAM_KINDS.find((item) => item.id === kind)?.description}
        </span>
      ) : null}
      {error ? <p className="canvas__overlay--error">{error}</p> : null}
    </div>
  );
}
