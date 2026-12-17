import { useEffect, useRef, useState } from 'react';

import NavigatedViewer from 'bpmn-js/lib/NavigatedViewer';
import { t } from '../lib/i18n';

/**
 * Предпросмотр контрольной точки: показывает схему, но не трогает рабочую
 * копию. Восстановление остаётся отдельным осознанным действием.
 */
export function VersionPreviewDialog({
  open,
  label,
  xml,
  loading,
  error,
  restoring,
  onRestore,
  onClose,
}: {
  open: boolean;
  label: string;
  xml: string | null;
  loading: boolean;
  error: string | null;
  restoring: boolean;
  onRestore: () => void;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewerError, setViewerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || xml === null || containerRef.current === null) {
      return;
    }
    let cancelled = false;
    const viewer = new NavigatedViewer({ container: containerRef.current });
    setViewerError(null);

    void viewer
      .importXML(xml)
      .then(() => {
        if (!cancelled) {
          const canvas = viewer.get('canvas') as { zoom: (value: string) => void };
          canvas.zoom('fit-viewport');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setViewerError(t('не удалось отобразить схему этой версии'));
        }
      });

    return () => {
      cancelled = true;
      viewer.destroy();
    };
  }, [open, xml]);

  if (!open) {
    return null;
  }

  const failure = error ?? viewerError;

  return (
    <div
      className="dialog-backdrop dialog-backdrop--preview"
      role="presentation"
      onMouseDown={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <section
        className="dialog dialog--preview"
        role="dialog"
        aria-modal="true"
        aria-label={t('Предпросмотр версии')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <div className="version-preview__heading">
            <h2 className="dialog__title">{t('Предпросмотр версии')}</h2>
            <p className="version-preview__label">{label}</p>
          </div>
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Закрыть')}{' '}
          </button>
        </header>

        <div className="version-preview__body">
          {loading ? <p className="dialog__hint">{t('Загружаю версию…')}</p> : null}
          {failure ? <p className="dialog__error">{failure}</p> : null}
          {!loading && !failure ? (
            <div className="version-preview__canvas" ref={containerRef} />
          ) : null}
        </div>

        <footer className="dialog__footer version-preview__footer">
          <p className="dialog__hint">
            {t(
              'Просмотр не меняет рабочую копию. Восстановление создаст новую версию в истории.',
            )}{' '}
          </p>
          <div className="version-preview__actions">
            <button type="button" className="ghost-button" onClick={onClose}>
              {t('Назад')}{' '}
            </button>
            <button
              type="button"
              className="ghost-button ghost-button--primary"
              disabled={loading || failure !== null || restoring}
              onClick={onRestore}
            >
              {restoring ? t('Восстанавливаю…') : t('Восстановить эту версию')}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
