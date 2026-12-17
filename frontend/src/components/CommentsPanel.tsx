import { useEffect, useRef, useState } from 'react';

import { usePanelDrag } from '../hooks/usePanelDrag';
import type { CommentStatus, DiagramComment } from '../lib/api';
import { canModifyComment, commentAuthorLabel, formatCommentTime } from '../lib/comments';
import { MARKDOWN_TOOLS } from '../lib/markdown-tools';
import { applyFormat, type FormatKind, type TextSelection } from '../lib/markdown-toolbar';
import { MarkdownView } from './MarkdownView';
import { t } from '../lib/i18n';

/** Панель обсуждения выбранного элемента (1.3.8). */
export function CommentsPanel({
  elementName,
  comments,
  currentUserId,
  diagramOwnerId,
  isAdmin,
  busy,
  error,
  onCreate,
  onToggleResolved,
  onDelete,
  onClose,
  scope,
  autoLayout,
  total,
  hasMore,
  loadingMore,
  status,
  onlyMine,
  onStatusChange,
  onOnlyMineChange,
  onLoadMore,
  subscribed,
  onToggleSubscription,
}: {
  elementName: string | null;
  comments: DiagramComment[];
  currentUserId: string | null;
  diagramOwnerId: string | null;
  isAdmin: boolean;
  busy: boolean;
  error: string | null;
  onCreate: (body: string) => void;
  onToggleResolved: (comment: DiagramComment) => void;
  onDelete: (comment: DiagramComment) => void;
  onClose: () => void;
  scope: string;
  autoLayout: boolean;
  total: number;
  hasMore: boolean;
  loadingMore: boolean;
  status: CommentStatus;
  onlyMine: boolean;
  onStatusChange: (status: CommentStatus) => void;
  onOnlyMineChange: (onlyMine: boolean) => void;
  onLoadMore: () => void;
  subscribed: boolean | null;
  onToggleSubscription: () => void;
}) {
  const [body, setBody] = useState('');
  const [preview, setPreview] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [pendingSelection, setPendingSelection] = useState<
    (TextSelection & { nonce: number }) | null
  >(null);
  const drag = usePanelDrag('comments', scope, autoLayout);

  useEffect(() => {
    if (!pendingSelection) {
      return;
    }
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(pendingSelection.start, pendingSelection.end);
    }
    setPendingSelection(null);
  }, [pendingSelection]);

  const submit = () => {
    const trimmed = body.trim();
    if (!trimmed || busy || !elementName) {
      return;
    }
    onCreate(trimmed);
    setBody('');
    setPreview(false);
  };

  const format = (kind: FormatKind) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    const result = applyFormat(kind, body, textarea.selectionStart, textarea.selectionEnd);
    setBody(result.value);
    setPendingSelection({ ...result, nonce: Date.now() });
  };

  const insertMention = () => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? start;
    const next = `${body.slice(0, start)}@${body.slice(end)}`;
    setBody(next);
    setPendingSelection({ start: start + 1, end: start + 1, nonce: Date.now() });
  };

  return (
    <section
      ref={drag.panelRef}
      className="comments-panel"
      style={drag.panelStyle}
      aria-label={t('Комментарии')}
    >
      <header className="comments-panel__header" {...drag.handleProps}>
        <div>
          <h2 className="comments-panel__title">{t('Комментарии')}</h2>
          <p className="comments-panel__element">
            {elementName ? <code>{elementName}</code> : t('элемент не выбран')}
          </p>
        </div>
        <button
          type="button"
          className="ghost-button ghost-button--small"
          title={t('Закрыть')}
          aria-label={t('Закрыть')}
          onClick={onClose}
        >
          <span aria-hidden="true">×</span>
        </button>
      </header>

      {elementName ? null : (
        <p className="comments-panel__hint">
          {t(
            'Выберите элемент на холсте или нажмите на маркер с цифрой, чтобы открыть его обсуждение.',
          )}{' '}
        </p>
      )}

      {elementName ? (
        <div
          className="comments-panel__filters"
          role="group"
          aria-label={t('Фильтры комментариев')}
        >
          {(
            [
              ['all', t('Все')],
              ['open', t('Открытые')],
              ['resolved', t('Решённые')],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={
                status === value
                  ? 'comments-panel__filter comments-panel__filter--active'
                  : 'comments-panel__filter'
              }
              aria-pressed={status === value}
              onClick={() => onStatusChange(value)}
            >
              {label}
            </button>
          ))}
          <label className="comments-panel__mine">
            <input
              type="checkbox"
              checked={onlyMine}
              disabled={!currentUserId}
              onChange={(event) => onOnlyMineChange(event.target.checked)}
            />
            {t('Мои')}{' '}
          </label>
          <button
            type="button"
            className="ghost-button ghost-button--small comments-panel__subscribe"
            disabled={busy || subscribed === null}
            title={t('Уведомлять об ответах в этой ветке')}
            aria-pressed={subscribed === true}
            onClick={onToggleSubscription}
          >
            {subscribed ? t('Вы подписаны') : t('Подписаться')}
          </button>
          <span className="comments-panel__count">
            {comments.length} {t('из')} {total}
          </span>
        </div>
      ) : null}

      {elementName ? (
        <div className="comments-panel__list">
          {comments.length === 0 ? (
            <p className="comments-panel__hint">
              {status === 'all' && !onlyMine
                ? t('Пока нет сообщений — начните обсуждение.')
                : t('Нет комментариев по выбранному фильтру.')}
            </p>
          ) : (
            comments.map((comment) => (
              <article
                key={comment.id}
                className={
                  comment.resolved_at ? 'comment comment--resolved' : 'comment comment--open'
                }
              >
                <header className="comment__meta">
                  <span className="comment__author">
                    {commentAuthorLabel(comment.author_id, currentUserId)}
                  </span>
                  <span className="comment__time">{formatCommentTime(comment.created_at)}</span>
                  {comment.resolved_at ? (
                    <span className="comment__badge">{t('решено')}</span>
                  ) : null}
                </header>
                <div className="comment__body">
                  <MarkdownView text={comment.body} />
                </div>
                <div className="comment__actions">
                  <button
                    type="button"
                    className="ghost-button ghost-button--small"
                    disabled={busy}
                    onClick={() => onToggleResolved(comment)}
                  >
                    {comment.resolved_at ? t('Вернуть') : t('Решить')}
                  </button>
                  {canModifyComment(comment, currentUserId, diagramOwnerId, isAdmin) ? (
                    <button
                      type="button"
                      className="ghost-button ghost-button--small"
                      disabled={busy}
                      onClick={() => onDelete(comment)}
                    >
                      {t('Удалить')}{' '}
                    </button>
                  ) : null}
                </div>
              </article>
            ))
          )}
          {hasMore ? (
            <button
              type="button"
              className="ghost-button ghost-button--small"
              disabled={loadingMore}
              onClick={onLoadMore}
            >
              {loadingMore ? t('Загружаю…') : t('Показать ещё')}
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="comments-panel__error">{error}</p> : null}

      {autoLayout ? null : (
        <span
          className="comments-panel__resize"
          aria-hidden="true"
          title={t('Изменить размер')}
          {...drag.resizeHandleProps}
        />
      )}

      {elementName ? (
        <div className="comments-panel__composer">
          <div
            className="comments-panel__tools"
            role="group"
            aria-label={t('Форматирование комментария')}
          >
            <button
              type="button"
              className="docs-editor__tool"
              disabled={busy || preview}
              title={t('Упомянуть коллегу: @email — он получит уведомление')}
              aria-label={t('Упомянуть коллегу')}
              onClick={insertMention}
            >
              @
            </button>
            {MARKDOWN_TOOLS.map((item) => (
              <button
                key={item.kind}
                type="button"
                className="docs-editor__tool"
                disabled={busy || preview}
                title={item.title}
                aria-label={item.title}
                onClick={() => format(item.kind)}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className={
                preview
                  ? 'docs-editor__preview docs-editor__preview--active'
                  : 'docs-editor__preview'
              }
              aria-pressed={preview}
              onClick={() => setPreview((current) => !current)}
            >
              {preview ? t('Редактирование') : t('Предпросмотр')}
            </button>
          </div>
          {preview ? (
            <div className="comments-panel__preview">
              <MarkdownView text={body} />
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              className="comments-panel__input"
              aria-label={t('Новый комментарий')}
              placeholder={t('Markdown: **важно**, `код`, [ссылка](https://…)')}
              rows={3}
              value={body}
              disabled={busy}
              onChange={(event) => setBody(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
          )}
          <div className="comments-panel__send">
            <span className="comments-panel__hint">
              {t('Markdown · @email — уведомление · Ctrl+Enter — отправить')}{' '}
            </span>
            <button
              type="button"
              className="ghost-button ghost-button--primary ghost-button--small"
              disabled={busy || body.trim() === ''}
              onClick={submit}
            >
              {t('Отправить')}{' '}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
