import { useEffect, useRef, useState } from 'react';

import {
  ApiError,
  deleteAttachment,
  fetchAttachmentBlob,
  fetchAttachments,
  uploadAttachment,
  type AttachmentSummary,
} from '../lib/api';
import { t } from '../lib/i18n';

const MAX_BYTES = 10 * 1024 * 1024;

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return t('{0} МБ', { 0: (bytes / (1024 * 1024)).toFixed(1) });
  }
  return t('{0} КБ', { 0: Math.max(1, Math.round(bytes / 1024)) });
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AttachmentsDialog({
  open,
  diagramId,
  elementId,
  elementName,
  onClose,
}: {
  open: boolean;
  diagramId: string;
  elementId: string | null;
  elementName: string | null;
  onClose: () => void;
}) {
  const [items, setItems] = useState<AttachmentSummary[]>([]);
  const [scope, setScope] = useState<'diagram' | 'element'>(elementId ? 'element' : 'diagram');
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    id: string;
    name: string;
    type: string;
    url: string;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setScope(elementId ? 'element' : 'diagram');
  }, [elementId]);

  const releasePreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      releasePreview();
      setPreview(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchAttachments(diagramId, scope === 'element' ? elementId : null, controller.signal)
      .then(setItems)
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t('не удалось загрузить вложения'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [diagramId, elementId, open, scope]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (preview) {
          releasePreview();
          setPreview(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, open, preview]);

  if (!open) {
    return null;
  }

  const refresh = async () => {
    const next = await fetchAttachments(diagramId, scope === 'element' ? elementId : null);
    setItems(next);
  };

  const upload = async (file: File) => {
    if (file.size > MAX_BYTES) {
      setError(t('файл больше 10 МБ'));
      return;
    }
    setUploading(true);
    setError(null);
    try {
      await uploadAttachment(diagramId, file, scope === 'element' ? elementId : null);
      await refresh();
    } catch (err) {
      const detail =
        err instanceof ApiError &&
        err.detail &&
        typeof err.detail === 'object' &&
        'detail' in err.detail &&
        err.detail.detail &&
        typeof err.detail.detail === 'object' &&
        'message' in err.detail.detail
          ? String(err.detail.detail.message)
          : null;
      setError(detail || t('не удалось загрузить файл: проверьте формат и размер'));
    } finally {
      setUploading(false);
      if (fileRef.current) {
        fileRef.current.value = '';
      }
    }
  };

  const openAttachment = async (item: AttachmentSummary) => {
    setError(null);
    try {
      const blob = await fetchAttachmentBlob(diagramId, item.id);
      const url = URL.createObjectURL(blob);
      if (item.previewable) {
        releasePreview();
        previewUrlRef.current = url;
        setPreview({
          id: item.id,
          name: item.filename,
          type: item.content_type ?? blob.type,
          url,
        });
        return;
      }
      const link = document.createElement('a');
      link.href = url;
      link.download = item.filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(t('не удалось открыть вложение'));
    }
  };

  const remove = async (item: AttachmentSummary) => {
    if (!window.confirm(t('Удалить «{0}»?', { 0: item.filename }))) {
      return;
    }
    setError(null);
    try {
      await deleteAttachment(diagramId, item.id);
      if (preview?.id === item.id) {
        releasePreview();
        setPreview(null);
      }
      await refresh();
    } catch {
      setError(t('не удалось удалить вложение'));
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="dialog dialog--attachments"
        role="dialog"
        aria-modal="true"
        aria-label={t('Вложения')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">{t('Вложения')}</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Закрыть')}{' '}
          </button>
        </header>

        <div className="attachments__scope" role="group" aria-label={t('Куда прикрепить файл')}>
          <button
            type="button"
            className={scope === 'diagram' ? 'ghost-button ghost-button--active' : 'ghost-button'}
            onClick={() => setScope('diagram')}
          >
            {t('К схеме')}{' '}
          </button>
          <button
            type="button"
            className={scope === 'element' ? 'ghost-button ghost-button--active' : 'ghost-button'}
            disabled={!elementId}
            title={elementId ? undefined : t('Выберите элемент на холсте')}
            onClick={() => setScope('element')}
          >
            {elementId ? t('К элементу: {0}', { 0: elementName || elementId }) : t('К элементу')}
          </button>
        </div>

        <p className="dialog__hint">
          {t(
            'Изображения, PDF, TXT, CSV, DOCX и XLSX до 10 МБ. Файлы хранятся в S3/MinIO и доступны только тем, у кого есть доступ к схеме.',
          )}{' '}
        </p>

        {error ? <p className="dialog__error">{error}</p> : null}

        <div className="attachments__upload">
          <input
            ref={fileRef}
            type="file"
            aria-label={t('Файл вложения')}
            accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx"
            disabled={uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void upload(file);
              }
            }}
          />
          {uploading ? <span className="dialog__hint">{t('Загружаю…')}</span> : null}
        </div>

        {loading ? <p className="dialog__hint">{t('Загружаю список…')}</p> : null}
        {!loading && items.length === 0 ? (
          <p className="dialog__hint">{t('Вложений пока нет.')}</p>
        ) : null}

        <div className="attachments__list">
          {items.map((item) => (
            <article key={item.id} className="attachment">
              <div className="attachment__main">
                <strong className="attachment__name">{item.filename}</strong>
                <span className="attachment__meta">
                  {formatSize(item.size)} · {formatDate(item.created_at)}
                  {item.element_id ? ` · ${item.element_id}` : t(' · вся схема')}
                </span>
              </div>
              <div className="attachment__actions">
                <button
                  type="button"
                  className="ghost-button ghost-button--small"
                  onClick={() => void openAttachment(item)}
                >
                  {item.previewable ? t('Открыть') : t('Скачать')}
                </button>
                <button
                  type="button"
                  className="ghost-button ghost-button--small"
                  onClick={() => void remove(item)}
                >
                  {t('Удалить')}{' '}
                </button>
              </div>
            </article>
          ))}
        </div>

        {preview ? (
          <div className="attachments__preview">
            <div className="attachments__preview-head">
              <strong>{preview.name}</strong>
              <button
                type="button"
                className="ghost-button ghost-button--small"
                onClick={() => {
                  releasePreview();
                  setPreview(null);
                }}
              >
                {t('Закрыть просмотр')}{' '}
              </button>
            </div>
            {preview.type.startsWith('image/') ? (
              <img src={preview.url} alt={preview.name} />
            ) : (
              <iframe src={preview.url} title={preview.name} />
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
