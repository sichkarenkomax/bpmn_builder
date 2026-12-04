import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { DiagramEditor } from '../components/DiagramEditor';
import { DiagramTypePicker } from '../components/DiagramTypePicker';
import { useDiagram } from '../hooks/useDiagram';
import { diagramTypeLabel, updateDiagram, type DiagramSummary } from '../lib/api';

type DiagramStatus = 'draft' | 'approved' | 'archived';

type MetaDraft = {
  title: string;
  description: string;
  status: DiagramStatus;
  versionRetentionDays: string;
  versionLimit: string;
};

const STATUS_LABELS: Record<string, string> = {
  draft: 'черновик',
  approved: 'утверждена',
  archived: 'в архиве',
};

function normalizeStatus(value: string): DiagramStatus {
  return value === 'approved' || value === 'archived' ? value : 'draft';
}

function draftFromMeta(meta: DiagramSummary): MetaDraft {
  return {
    title: meta.title,
    description: meta.description ?? '',
    status: normalizeStatus(meta.status),
    versionRetentionDays:
      meta.version_retention_days === null || meta.version_retention_days === undefined
        ? ''
        : String(meta.version_retention_days),
    versionLimit:
      meta.version_limit === null || meta.version_limit === undefined
        ? ''
        : String(meta.version_limit),
  };
}

function DiagramHeader({
  meta,
  draft,
  onOpenSettings,
}: {
  meta: DiagramSummary;
  draft: MetaDraft;
  onOpenSettings: () => void;
}) {
  return (
    <div className="page-head page-head--diagram">
      <div className="page-head__text">
        <span className="page-head__eyebrow">Диаграмма</span>
        <h1 className="page-head__title">{draft.title}</h1>
        <p className="page-head__meta">
          <span className={`diagram-card__status diagram-card__status--${draft.status}`}>
            {STATUS_LABELS[draft.status] ?? draft.status}
          </span>
          <span aria-hidden="true">·</span>
          <span>{diagramTypeLabel(meta.diagram_type)} · BPMN 2.0</span>
          <span aria-hidden="true">·</span>
          <span>
            etag: <code>{meta.etag?.slice(0, 12)}</code>
          </span>
        </p>
      </div>
      <div className="page-head__actions">
        <button type="button" className="btn btn--ghost" onClick={onOpenSettings}>
          Настройки схемы
        </button>
        <Link className="btn btn--ghost" to="/">
          К списку
        </Link>
      </div>
    </div>
  );
}

function DiagramWorkspace({ meta, xml }: { meta: DiagramSummary; xml: string }) {
  const [draft, setDraft] = useState<MetaDraft>(() => draftFromMeta(meta));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [validateSignal, setValidateSignal] = useState(0);

  useEffect(() => {
    setDraft(draftFromMeta(meta));
  }, [meta]);

  const save = async () => {
    const nextTitle = draft.title.trim();
    if (!nextTitle) {
      setError('название не может быть пустым');
      return;
    }
    const parseLimit = (
      raw: string,
      min: number,
      max: number,
      label: string,
    ): number | null | undefined => {
      const value = raw.trim();
      if (!value) {
        return null;
      }
      const number = Number(value);
      if (!Number.isInteger(number) || number < min || number > max) {
        setError(`${label}: целое число от ${min} до ${max}`);
        return undefined;
      }
      return number;
    };
    const retentionDays = parseLimit(draft.versionRetentionDays, 1, 3650, 'срок хранения');
    if (retentionDays === undefined) {
      return;
    }
    const versionLimit = parseLimit(draft.versionLimit, 1, 10_000, 'лимит версий');
    if (versionLimit === undefined) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await updateDiagram(meta.id, {
        title: nextTitle,
        description: draft.description.trim(),
        status: draft.status,
        version_retention_days: retentionDays,
        version_limit: versionLimit,
      });
      setDraft(draftFromMeta(updated));
      setSettingsOpen(false);
    } catch {
      setError('не удалось сохранить настройки');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DiagramHeader meta={meta} draft={draft} onOpenSettings={() => setSettingsOpen(true)} />
      <DiagramEditor
        diagramId={meta.id}
        ownerId={meta.owner_id}
        initialXml={xml}
        initialEtag={meta.etag}
        settingsOpen={settingsOpen}
        onSettingsOpen={() => setSettingsOpen(true)}
        onSettingsClose={() => setSettingsOpen(false)}
        validateSignal={validateSignal}
        onCheck={() => setValidateSignal((value) => value + 1)}
        metaDraft={draft}
        metaSaving={saving}
        metaError={error}
        onMetaChange={(patch) => {
          setDraft((current) => ({ ...current, ...patch }));
          setError(null);
        }}
        onMetaSave={() => void save()}
      />
    </>
  );
}

export function DiagramPage() {
  const { diagramId = '' } = useParams<{ diagramId: string }>();
  const isNew = diagramId === 'new';
  const loadable = useDiagram(isNew ? null : diagramId);

  if (isNew) {
    return (
      <section className="page page--centered">
        <div className="empty-state">
          <span className="page-head__eyebrow">Новая диаграмма</span>
          <h1 className="page-head__title">Что моделируем?</h1>
          <p className="empty-state__text">
            Процесс описывает последовательность работ, хореография — обмен сообщениями между
            участниками.
          </p>
          <DiagramTypePicker />
          <Link className="btn btn--ghost" to="/">
            К списку
          </Link>
        </div>
      </section>
    );
  }

  if (loadable.state === 'loading') {
    return (
      <section className="page page--centered">
        <p className="empty-state__text">Загружаю диаграмму…</p>
      </section>
    );
  }

  if (loadable.state === 'missing' || loadable.state === 'error') {
    return (
      <section className="page page--centered">
        <div className="empty-state">
          <span className="page-head__eyebrow">Диаграмма</span>
          <h1 className="page-head__title">
            {loadable.state === 'missing' ? 'Диаграмма не найдена' : 'Не удалось загрузить'}
          </h1>
          {loadable.state === 'error' ? (
            <p className="empty-state__text">{loadable.message}</p>
          ) : null}
          <Link className="btn btn--primary" to="/">
            К списку
          </Link>
        </div>
      </section>
    );
  }

  const { meta, xml } = loadable.data;

  return (
    <section className="page page--diagram">
      <DiagramWorkspace meta={meta} xml={xml} />
    </section>
  );
}
