import { useEffect, useState } from 'react';

import {
  ApiError,
  bulkDiagramAccess,
  fetchAccessGroups,
  fetchDirectoryUsers,
  type AccessGroup,
  type AccessRole,
  type BulkAccessResult,
  type DirectoryUser,
} from '../lib/api';

import { getStoredUser } from '../lib/auth';
import { t } from '../lib/i18n';

const ROLE_LABELS: Record<AccessRole, string> = {
  viewer: t('Чтение'),
  commenter: t('Комментарии'),
  editor: t('Изменение'),
};

function errorMessage(reason: unknown): string {
  if (reason instanceof ApiError) {
    const payload = reason.detail as { detail?: string | { message?: string } } | undefined;
    const detail = payload?.detail;
    if (typeof detail === 'string') {
      return detail;
    }
    if (detail?.message) {
      return detail.message;
    }
  }
  return reason instanceof Error ? reason.message : t('не удалось изменить доступ');
}

/** 4.17: права группе (через папки) или отдельному пользователю (прямой ACL). */
export function BulkAccessDialog({
  open,
  diagramIds,
  onClose,
  onApplied,
}: {
  open: boolean;
  diagramIds: string[];
  onClose: () => void;
  onApplied: () => void;
}) {
  const [groups, setGroups] = useState<AccessGroup[]>([]);
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [target, setTarget] = useState<'group' | 'user'>('group');
  const [groupId, setGroupId] = useState('');
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<AccessRole>('viewer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkAccessResult | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setResult(null);
    setError(null);
    const controller = new AbortController();
    const me = getStoredUser()?.id;
    void Promise.all([
      fetchAccessGroups(controller.signal).catch(() => [] as AccessGroup[]),
      fetchDirectoryUsers('', controller.signal).catch(() => [] as DirectoryUser[]),
    ])
      .then(([groupList, userList]) => {
        const available = userList.filter((user) => user.id !== me);
        setGroups(groupList);
        setUsers(available);
        setGroupId((current) =>
          current && groupList.some((group) => group.id === current)
            ? current
            : (groupList[0]?.id ?? ''),
        );
        setUserId((current) =>
          current && available.some((user) => user.id === current)
            ? current
            : (available[0]?.id ?? ''),
        );
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setError(errorMessage(reason));
        }
      });
    return () => controller.abort();
  }, [open]);

  if (!open) {
    return null;
  }

  const selected = target === 'group' ? groupId : userId;

  const apply = async (nextRole: AccessRole | null) => {
    if (!selected) {
      setError(target === 'group' ? t('выберите группу доступа') : t('выберите пользователя'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const value = await bulkDiagramAccess({
        diagram_ids: diagramIds,
        ...(target === 'group' ? { group_id: groupId } : { user_id: userId }),
        role: nextRole,
      });
      setResult(value);
      if (value.applied) {
        onApplied();
      }
    } catch (reason) {
      setError(errorMessage(reason));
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
        className="dialog access-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('Доступ к схемам')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="dialog__header">
          <h2 className="dialog__title">{t('Доступ к схемам')}</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            {t('Закрыть')}{' '}
          </button>
        </header>

        <div className="dialog__body access-dialog__body">
          <p className="dialog__hint">
            {t('Выбрано схем:')} {diagramIds.length}
            {t(
              '. Группе права выдаются на папку схемы и наследуются вложенными папками; пользователю — напрямую на каждую схему.',
            )}{' '}
          </p>
          {error ? <p className="dialog__error">{error}</p> : null}

          <label className="settings-field">
            <span>{t('Кому')}</span>
            <select
              value={target}
              onChange={(event) => setTarget(event.target.value as 'group' | 'user')}
            >
              <option value="group">{t('Группе')}</option>
              <option value="user">{t('Пользователю')}</option>
            </select>
          </label>

          {target === 'group' ? (
            <label className="settings-field">
              <span>{t('Группа доступа')}</span>
              <select value={groupId} onChange={(event) => setGroupId(event.target.value)}>
                {groups.length === 0 ? <option value="">{t('Нет доступных групп')}</option> : null}
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="settings-field">
              <span>{t('Пользователь')}</span>
              <select value={userId} onChange={(event) => setUserId(event.target.value)}>
                {users.length === 0 ? (
                  <option value="">{t('Нет доступных пользователей')}</option>
                ) : null}
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.display_name || user.email} ({user.email})
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="access-dialog__role">
            <label className="settings-field">
              <span>{t('Роль')}</span>
              <select value={role} onChange={(event) => setRole(event.target.value as AccessRole)}>
                {(Object.keys(ROLE_LABELS) as AccessRole[]).map((value) => (
                  <option key={value} value={value}>
                    {ROLE_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy || !selected}
              onClick={() => void apply(role)}
            >
              {busy ? t('Применяю…') : t('Выдать доступ')}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy || !selected}
              onClick={() => void apply(null)}
            >
              {t('Отозвать')}{' '}
            </button>
          </div>

          {result ? (
            <div className={`access-dialog__result${result.applied ? ' is-applied' : ''}`}>
              <p>
                {result.applied
                  ? t('Готово: изменено схем — {0}.', { 0: result.items.length })
                  : t('Изменений нет: исправьте ошибки и повторите.')}
              </p>
              <ul className="access-dialog__items">
                {result.items.map((item) => (
                  <li key={item.diagram_id} className={item.ok ? '' : 'is-error'}>
                    <strong>{item.title}</strong>
                    {item.folder_name ? <span> · {item.folder_name}</span> : null}
                    <span> — {item.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
