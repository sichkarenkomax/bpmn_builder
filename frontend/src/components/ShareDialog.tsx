import { useEffect, useMemo, useState } from 'react';

import {
  createPublicShare,
  fetchDiagramAcl,
  fetchDirectoryUsers,
  fetchPublicShares,
  grantDiagramAccess,
  reissuePublicShare,
  revokeDiagramAccess,
  revokePublicShare,
  transferDiagram,
  type AclEntry,
  type DirectoryUser,
  type PublicShare,
  type PublicShareCreated,
} from '../lib/api';
import { OwnerBadge } from './OwnerBadge';
import { t } from '../lib/i18n';

type Role = 'viewer' | 'commenter' | 'editor';

const ROLE_LABELS: Record<Role, string> = {
  viewer: t('Чтение'),
  commenter: t('Комментарии'),
  editor: t('Изменение'),
};

function localDateTime(value: Date): string {
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

function errorText(fallback: string, reason: unknown): string {
  if (reason instanceof Error && reason.message) {
    return `${fallback}: ${reason.message}`;
  }
  return fallback;
}

/** Копирование работает и на http, где Clipboard API недоступен. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  }
}

function shareUrl(share: PublicShare | PublicShareCreated): string | null {
  return share.path ? `${window.location.origin}${share.path}` : null;
}

/** 4.9 и 4.16: публичные ссылки, доступ людям и передача владения. */
export function ShareDialog({
  open,
  diagramId,
  ownerName,
  ownerDeleted = false,
  canTransfer,
  currentUserId,
  onTransferred,
  onClose,
}: {
  open: boolean;
  diagramId: string;
  ownerName?: string | null;
  ownerDeleted?: boolean;
  canTransfer: boolean;
  currentUserId?: string | null;
  onTransferred: () => void;
  onClose: () => void;
}) {
  const [shares, setShares] = useState<PublicShare[]>([]);
  const [label, setLabel] = useState('');
  const [password, setPassword] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [created, setCreated] = useState<PublicShareCreated | null>(null);
  const [entries, setEntries] = useState<AclEntry[]>([]);
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [grantUserId, setGrantUserId] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [transferUserId, setTransferUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const controller = new AbortController();
    setError(null);
    setNotice(null);
    void Promise.all([
      fetchPublicShares(diagramId),
      fetchDiagramAcl(diagramId, controller.signal).catch(() => [] as AclEntry[]),
      fetchDirectoryUsers('', controller.signal).catch(() => [] as DirectoryUser[]),
    ])
      .then(([shareList, acl, directory]) => {
        setShares(shareList);
        setEntries(acl);
        setUsers(directory);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t('не удалось загрузить доступ'));
        }
      });
    return () => controller.abort();
  }, [diagramId, open]);

  const availableUsers = useMemo(
    () => users.filter((user) => user.id !== currentUserId),
    [currentUserId, users],
  );

  if (!open) {
    return null;
  }

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const share = await createPublicShare(diagramId, label.trim(), {
        password: password.trim() || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
      });
      setShares((current) => [share, ...current]);
      setCreated(share);
      setLabel('');
      setPassword('');
      setExpiresAt('');
      setCopiedId(null);
    } catch (reason) {
      setError(errorText(t('не удалось создать ссылку'), reason));
    } finally {
      setBusy(false);
    }
  };

  const reissue = async (share: PublicShare) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await reissuePublicShare(diagramId, share.id);
      setShares((current) => current.map((item) => (item.id === share.id ? updated : item)));
      setCopiedId(null);
    } catch (reason) {
      setError(errorText(t('не удалось перевыпустить адрес'), reason));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setBusy(true);
    try {
      await revokePublicShare(diagramId, id);
      setShares((current) => current.filter((share) => share.id !== id));
      setCreated((current) => (current?.id === id ? null : current));
    } catch {
      setError(t('не удалось отозвать ссылку'));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (share: PublicShare | PublicShareCreated) => {
    const url = shareUrl(share);
    if (!url) {
      setError(t('у старой ссылки не сохранён адрес — создайте новую'));
      return;
    }
    if (await copyText(url)) {
      setCopiedId(share.id);
      setError(null);
    } else {
      setError(t('не удалось скопировать, выделите ссылку вручную'));
    }
  };

  const grant = async () => {
    if (!grantUserId) {
      setError(t('выберите пользователя из списка'));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await grantDiagramAccess(diagramId, grantUserId, role);
      setEntries(updated);
      setGrantUserId('');
      setNotice(t('Доступ выдан'));
    } catch (reason) {
      setError(errorText(t('не удалось выдать доступ'), reason));
    } finally {
      setBusy(false);
    }
  };

  const revokeEntry = async (userId: string) => {
    setBusy(true);
    setError(null);
    try {
      await revokeDiagramAccess(diagramId, userId);
      setEntries((current) => current.filter((entry) => entry.user_id !== userId));
      setNotice(t('Доступ отозван'));
    } catch (reason) {
      setError(errorText(t('не удалось отозвать доступ'), reason));
    } finally {
      setBusy(false);
    }
  };

  const transfer = async () => {
    const target = availableUsers.find((user) => user.id === transferUserId);
    if (!target) {
      setError(t('выберите нового владельца из списка'));
      return;
    }
    if (
      !window.confirm(
        t(
          'Передать владение схемой пользователю {0}? Прежний владелец сохранит доступ только по общим правам.',
          { 0: target.display_name || target.email },
        ),
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await transferDiagram(diagramId, target.id);
      onTransferred();
      onClose();
    } catch (reason) {
      setError(errorText(t('не удалось передать владение'), reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={() => {
        if (!busy) {
          onClose();
        }
      }}
    >
      <section
        className="dialog dialog--wide"
        role="dialog"
        aria-modal="true"
        aria-label={t('Доступ к схеме')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">{t('Доступ к схеме')}</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Закрыть')}{' '}
          </button>
        </header>

        <div className="dialog__body share-dialog">
          {error ? <p className="dialog__error">{error}</p> : null}
          {notice ? (
            <p className="dialog__hint" role="status">
              {notice}
            </p>
          ) : null}

          <section className="share-dialog__section">
            <h3 className="settings-section__title">{t('Доступ пользователям')}</h3>
            <p className="dialog__hint">
              {t('Выберите аккаунт из списка — email вводить не нужно. Владелец —')}{' '}
              <OwnerBadge name={ownerName} deleted={ownerDeleted} />.
            </p>
            <div className="share-dialog__create">
              <label className="settings-field">
                <span>{t('Пользователь')}</span>
                <select
                  value={grantUserId}
                  onChange={(event) => setGrantUserId(event.target.value)}
                >
                  <option value="">{t('Выберите аккаунт…')}</option>
                  {availableUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.display_name || user.email} ({user.email})
                    </option>
                  ))}
                </select>
              </label>
              <label className="settings-field share-dialog__role">
                <span>{t('Роль')}</span>
                <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
                  {(Object.keys(ROLE_LABELS) as Role[]).map((value) => (
                    <option key={value} value={value}>
                      {ROLE_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy || !grantUserId}
                onClick={() => void grant()}
              >
                {t('Выдать доступ')}{' '}
              </button>
            </div>
            <ul className="share-dialog__list">
              {entries.map((entry) => (
                <li key={entry.user_id} className="share-dialog__item">
                  <div>
                    <span className="share-dialog__label">
                      {entry.display_name || entry.email || entry.user_id.slice(0, 8)}
                    </span>
                    <span className="share-dialog__meta">
                      {entry.email ?? t('email неизвестен')} ·{' '}
                      {ROLE_LABELS[entry.role] ?? entry.role}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="ghost-button ghost-button--danger"
                    disabled={busy}
                    onClick={() => void revokeEntry(entry.user_id)}
                  >
                    {t('Отозвать')}{' '}
                  </button>
                </li>
              ))}
              {entries.length === 0 ? (
                <li className="dialog__hint">{t('Отдельный доступ никому не выдан.')}</li>
              ) : null}
            </ul>
          </section>

          <section className="share-dialog__section">
            <h3 className="settings-section__title">{t('Публичные ссылки')}</h3>
            <p className="dialog__hint">
              {t(
                'Ссылка открывает схему только для чтения без входа. Адрес можно посмотреть и скопировать в любой момент. Пароль и дату удаления выберите при создании; без даты ссылка бессрочная.',
              )}{' '}
            </p>
            <div className="share-dialog__create share-dialog__create--stacked">
              <label className="settings-field">
                <span>{t('Название ссылки')}</span>
                <input
                  value={label}
                  maxLength={120}
                  placeholder={t('Например, для клиента')}
                  onChange={(event) => setLabel(event.target.value)}
                />
              </label>
              <label className="settings-field">
                <span>{t('Пароль (необязательно)')}</span>
                <input
                  type="password"
                  value={password}
                  autoComplete="new-password"
                  placeholder={t('минимум 4 символа')}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <label className="settings-field share-dialog__role">
                <span>{t('Действует до (необязательно)')}</span>
                <input
                  type="datetime-local"
                  value={expiresAt}
                  min={localDateTime(new Date())}
                  onChange={(event) => setExpiresAt(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() => void create()}
              >
                {t('Создать')}{' '}
              </button>
            </div>

            {created ? (
              <div className="share-dialog__created">
                <span>{t('Ссылка создана')}</span>
                <code>{shareUrl(created)}</code>
                <button type="button" className="ghost-button" onClick={() => void copy(created)}>
                  {copiedId === created.id ? t('Скопировано') : t('Скопировать')}
                </button>
              </div>
            ) : null}

            <ul className="share-dialog__list">
              {shares.map((share) => {
                const url = shareUrl(share);
                return (
                  <li key={share.id} className="share-dialog__item share-dialog__item--share">
                    <div>
                      <span className="share-dialog__label">
                        {share.label || t('Без названия')}
                      </span>
                      {url ? (
                        <a
                          className="share-dialog__url"
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {url}
                        </a>
                      ) : (
                        <span className="share-dialog__meta">
                          {t('адрес не сохранён — создайте новую ссылку')}{' '}
                        </span>
                      )}
                      <span className="share-dialog__meta">
                        {new Date(share.created_at).toLocaleString('ru-RU')}
                        {share.has_password ? t(' · с паролем') : ''}
                        {share.expires_at
                          ? t(' · до {0}', {
                              0: new Date(share.expires_at).toLocaleString('ru-RU'),
                            })
                          : t(' · бессрочная')}
                      </span>
                    </div>
                    <div className="share-dialog__actions">
                      {url ? (
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => void copy(share)}
                        >
                          {copiedId === share.id ? t('Скопировано') : t('Скопировать')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ghost-button"
                          disabled={busy}
                          onClick={() => void reissue(share)}
                        >
                          {t('Перевыпустить')}{' '}
                        </button>
                      )}
                      <button
                        type="button"
                        className="ghost-button ghost-button--danger"
                        disabled={busy}
                        onClick={() => void revoke(share.id)}
                      >
                        {t('Отозвать')}{' '}
                      </button>
                    </div>
                  </li>
                );
              })}
              {shares.length === 0 ? (
                <li className="dialog__hint">{t('Публичных ссылок пока нет.')}</li>
              ) : null}
            </ul>
          </section>

          {canTransfer ? (
            <section className="share-dialog__section">
              <h3 className="settings-section__title">{t('Передача владения')}</h3>
              <p className="dialog__hint">
                {t(
                  'Выберите аккаунт из списка. Передача записывается в журнал аудита; имя прежнего владельца сохранится в истории.',
                )}{' '}
              </p>
              <div className="share-dialog__create">
                <label className="settings-field">
                  <span>{t('Новый владелец')}</span>
                  <select
                    value={transferUserId}
                    onChange={(event) => setTransferUserId(event.target.value)}
                  >
                    <option value="">{t('Выберите аккаунт…')}</option>
                    {availableUsers.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.display_name || user.email} ({user.email})
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy || !transferUserId}
                  onClick={() => void transfer()}
                >
                  {t('Передать')}{' '}
                </button>
              </div>
            </section>
          ) : null}
        </div>

        <footer className="dialog__footer">
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Готово')}{' '}
          </button>
        </footer>
      </section>
    </div>
  );
}
