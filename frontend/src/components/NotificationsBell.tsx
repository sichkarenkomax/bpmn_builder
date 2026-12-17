import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from '../lib/api';
import { getStoredUser } from '../lib/auth';
import { formatCommentTime } from '../lib/comments';
import { useNotificationsLive } from '../hooks/useLiveUpdates';
import { t } from '../lib/i18n';

/** Колокольчик: комментарии (4.5) и события модулей (5.5.4). */
export function NotificationsBell() {
  const user = getStoredUser();
  const userId = user?.id;
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) {
      return;
    }
    setLoading(true);
    try {
      const page = await fetchNotifications({ limit: 20 });
      setItems(page.items);
      setUnread(page.unread);
      setError(null);
    } catch {
      setError(t('не удалось загрузить уведомления'));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      return;
    }
    void load();
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load, userId]);

  // 4.7: сервер присылает событие сразу после появления уведомления.
  useNotificationsLive(() => void load(), Boolean(userId));

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (!user) {
    return null;
  }

  const markRead = async (item: NotificationItem) => {
    if (item.read_at) {
      return;
    }
    setItems((current) =>
      current.map((entry) =>
        entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry,
      ),
    );
    setUnread((current) => Math.max(0, current - 1));
    try {
      await markNotificationRead(item.id);
    } catch {
      void load();
    }
  };

  const markAll = async () => {
    setItems((current) =>
      current.map((entry) => ({
        ...entry,
        read_at: entry.read_at ?? new Date().toISOString(),
      })),
    );
    setUnread(0);
    try {
      await markAllNotificationsRead();
    } catch {
      void load();
    }
  };

  return (
    <div className="notifications">
      <button
        type="button"
        className="app-icon-button notifications__trigger"
        title={t('Уведомления')}
        aria-label={
          unread > 0 ? t('Уведомления, непрочитанных: {0}', { 0: unread }) : t('Уведомления')
        }
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 4 1.5 5.5 1.5 5.5H5s1.5-1.5 1.5-5.5Z" />
          <path d="M10 18.5a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 ? (
          <span className="notifications__badge">{unread > 9 ? '9+' : unread}</span>
        ) : null}
      </button>

      {open ? (
        <section className="notifications__panel" aria-label={t('Уведомления')}>
          <header className="notifications__header">
            <strong>{t('Уведомления')}</strong>
            <div className="notifications__actions">
              {unread > 0 ? (
                <button
                  type="button"
                  className="ghost-button ghost-button--small"
                  onClick={markAll}
                >
                  {t('Прочитать все')}{' '}
                </button>
              ) : null}
              <button
                type="button"
                className="ghost-button ghost-button--small"
                aria-label={t('Закрыть уведомления')}
                title={t('Закрыть')}
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
          </header>

          {error ? <p className="notifications__error">{error}</p> : null}
          {!error && items.length === 0 && !loading ? (
            <p className="notifications__hint">{t('Пока нет уведомлений.')}</p>
          ) : null}

          <div className="notifications__list">
            {items.map((item) => {
              const className = item.read_at ? 'notification' : 'notification notification--unread';
              const content = (
                <>
                  <span className="notification__kind">
                    {item.kind === 'mention'
                      ? t('Вас упомянули')
                      : item.kind === 'comment'
                        ? t('Новый ответ в ветке')
                        : t('Событие модуля{0}', { 0: item.module ? ` «${item.module}»` : '' })}
                  </span>
                  <span className="notification__title">
                    {item.title ?? item.diagram_title ?? t('Уведомление')}
                  </span>
                  <span className="notification__meta">
                    {item.kind === 'module'
                      ? formatCommentTime(item.created_at)
                      : `${item.author_name ?? t('Коллега')} · ${formatCommentTime(item.created_at)}`}
                  </span>
                  <span className="notification__body">{item.body}</span>
                </>
              );
              const onClick = () => void markRead(item);
              if (item.url) {
                const external = /^https?:\/\//.test(item.url);
                return external ? (
                  <a
                    key={item.id}
                    href={item.url}
                    className={className}
                    target="_blank"
                    rel="noreferrer"
                    onClick={onClick}
                  >
                    {content}
                  </a>
                ) : (
                  <Link key={item.id} to={item.url} className={className} onClick={onClick}>
                    {content}
                  </Link>
                );
              }
              return item.diagram_id ? (
                <Link
                  key={item.id}
                  to={`/d/${item.diagram_id}`}
                  className={className}
                  onClick={onClick}
                >
                  {content}
                </Link>
              ) : (
                <div key={item.id} className={className} onClick={onClick} role="presentation">
                  {content}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
