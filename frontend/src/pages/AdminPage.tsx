import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  addGroupMember,
  createAccessGroup,
  deleteAccessGroup,
  fetchAccessGroups,
  fetchAdminFolders,
  fetchAdminUsers,
  fetchAuditEvents,
  fetchSecuritySettings,
  grantGroupFolder,
  removeGroupMember,
  revokeGroupFolder,
  saveSecuritySettings,
  updateAccessGroup,
  updateAdminUser,
  type AccessGroup,
  type AdminFolder,
  type AdminUser,
  type AuditEvent,
  type SecuritySettings,
} from '../lib/api';
import { getStoredUser } from '../lib/auth';
import { t } from '../lib/i18n';
import { BackupsTab, UpdateTab } from '../components/AdminMaintenance';

type Tab = 'security' | 'users' | 'groups' | 'audit' | 'updates' | 'backups';
type Role = 'viewer' | 'commenter' | 'editor';

const ROLE_LABELS: Record<string, string> = {
  viewer: t('Чтение'),
  commenter: t('Комментарии'),
  editor: t('Изменение'),
  owner: t('Владелец'),
};

function formatBytes(value: number): string {
  if (value >= 1024 * 1024) {
    return t('{0} МиБ', { 0: (value / (1024 * 1024)).toFixed(1) });
  }
  return t('{0} КиБ', { 0: Math.round(value / 1024) });
}

const AUDIT_LABELS: Record<string, string> = {
  'diagram.owner_transfer': t('Передача владения'),
  'diagram.group_access_bulk': t('Массовые права группы'),
};

function auditDetails(event: AuditEvent): string {
  const details = event.details;
  if (event.action === 'diagram.owner_transfer') {
    return `${String(details['from_name'] ?? '—')} → ${String(details['to_name'] ?? '—')} (${String(
      details['to_email'] ?? '',
    )})`;
  }
  if (event.action === 'diagram.group_access_bulk') {
    const role = details['role'];
    const count = String(details['diagram_count'] ?? 0);
    return t('{0}; схем: {1}', {
      0: role === null ? 'отзыв' : `роль: ${ROLE_LABELS[String(role)] ?? role}`,
      1: count,
    });
  }
  return JSON.stringify(details);
}

function AuditTab() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetchAuditEvents({ limit: 200 }, controller.signal)
      .then((value) => {
        setEvents(value);
        setError(null);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t('не удалось загрузить журнал аудита'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  if (error) {
    return <p className="dialog__error">{error}</p>;
  }
  if (loading) {
    return <p className="empty-state__text">{t('Загружаю журнал…')}</p>;
  }

  return (
    <div className="admin-grid">
      <section className="admin-card">
        <h2 className="settings-card__title">{t('Журнал аудита')}</h2>
        <p className="dialog__hint">
          {t(
            'Передача владения схемой и массовая выдача прав группам. Имена сохраняются снимком: удаление учётной записи не стирает историю.',
          )}{' '}
        </p>
        <ul className="admin-list audit-list">
          {events.map((event) => (
            <li key={event.id}>
              <span>
                <strong>{AUDIT_LABELS[event.action] ?? event.action}</strong>{' '}
                <small>
                  {event.subject_name ?? event.subject_id.slice(0, 8)} · {auditDetails(event)}
                </small>
                <small>
                  {event.actor_name ?? t('неизвестный')} ·{' '}
                  {new Date(event.created_at).toLocaleString('ru-RU')}
                </small>
              </span>
            </li>
          ))}
          {events.length === 0 ? <li className="dialog__hint">{t('Событий пока нет.')}</li> : null}
        </ul>
      </section>
    </div>
  );
}

function SecurityTab() {
  const [settings, setSettings] = useState<SecuritySettings | null>(null);
  const [draft, setDraft] = useState<SecuritySettings | null>(null);
  const [hosts, setHosts] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchSecuritySettings(controller.signal)
      .then((value) => {
        setSettings(value);
        setDraft(value);
        setHosts(value.markdown_image_hosts.join(', '));
        setError(null);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t('не удалось загрузить настройки безопасности'));
        }
      });
    return () => controller.abort();
  }, []);

  if (error) {
    return <p className="dialog__error">{error}</p>;
  }
  if (!draft) {
    return <p className="empty-state__text">{t('Загружаю политику…')}</p>;
  }

  const patch = (next: Partial<SecuritySettings>) => {
    setDraft((current) => (current ? { ...current, ...next } : current));
    setSaved(false);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await saveSecuritySettings({
        rate_limit_enabled: draft.rate_limit_enabled,
        rate_limit_per_minute: draft.rate_limit_per_minute,
        rate_limit_write_per_minute: draft.rate_limit_write_per_minute,
        request_timeout_seconds: draft.request_timeout_seconds,
        max_request_body_bytes: draft.max_request_body_bytes,
        hsts_enabled: draft.hsts_enabled,
        content_security_policy: draft.content_security_policy,
        markdown_image_hosts: hosts
          .split(',')
          .map((host) => host.trim())
          .filter(Boolean),
      });
      setDraft(updated);
      setSettings(updated);
      setHosts(updated.markdown_image_hosts.join(', '));
      setSaved(true);
    } catch {
      setError(t('не удалось сохранить: проверьте числа и хосты картинок'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-grid">
      <section className="admin-card">
        <h2 className="settings-card__title">{t('Лимиты запросов')}</h2>
        <label className="settings-field settings-field--checkbox">
          <input
            type="checkbox"
            checked={draft.rate_limit_enabled}
            onChange={(event) => patch({ rate_limit_enabled: event.target.checked })}
          />
          <span>{t('Ограничение включено')}</span>
        </label>
        <label className="settings-field">
          <span>{t('Чтение, запросов в минуту')}</span>
          <input
            type="number"
            min={1}
            max={100000}
            value={draft.rate_limit_per_minute}
            onChange={(event) => patch({ rate_limit_per_minute: Number(event.target.value) })}
          />
        </label>
        <label className="settings-field">
          <span>{t('Запись, запросов в минуту')}</span>
          <input
            type="number"
            min={1}
            max={100000}
            value={draft.rate_limit_write_per_minute}
            onChange={(event) => patch({ rate_limit_write_per_minute: Number(event.target.value) })}
          />
        </label>
        <label className="settings-field">
          <span>{t('Таймаут запроса, секунд')}</span>
          <input
            type="number"
            min={1}
            max={300}
            step={0.5}
            value={draft.request_timeout_seconds}
            onChange={(event) => patch({ request_timeout_seconds: Number(event.target.value) })}
          />
        </label>
        <label className="settings-field">
          <span>{t('Лимит тела, байт')}</span>
          <input
            type="number"
            min={1024}
            max={512 * 1024 * 1024}
            value={draft.max_request_body_bytes}
            onChange={(event) => patch({ max_request_body_bytes: Number(event.target.value) })}
          />
          <small className="dialog__hint">
            {t('Сейчас:')} {formatBytes(draft.max_request_body_bytes)}
          </small>
        </label>
      </section>

      <section className="admin-card">
        <h2 className="settings-card__title">{t('Заголовки и картинки')}</h2>
        <label className="settings-field settings-field--checkbox">
          <input
            type="checkbox"
            checked={draft.hsts_enabled}
            onChange={(event) => patch({ hsts_enabled: event.target.checked })}
          />
          <span>{t('HSTS (только для HTTPS)')}</span>
        </label>
        <label className="settings-field">
          <span>Content-Security-Policy</span>
          <textarea
            rows={3}
            value={draft.content_security_policy}
            onChange={(event) => patch({ content_security_policy: event.target.value })}
          />
        </label>
        <label className="settings-field">
          <span>{t('Хосты картинок Markdown через запятую')}</span>
          <input
            value={hosts}
            placeholder="images.example.com"
            onChange={(event) => {
              setHosts(event.target.value);
              setSaved(false);
            }}
          />
        </label>
        <p className="dialog__hint">
          {t(
            'Свой origin и data:image разрешены всегда. Список применяется в предпросмотре Markdown после сохранения.',
          )}{' '}
        </p>
        <div className="admin-actions">
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? t('Сохраняю…') : t('Сохранить')}
          </button>
          <span className="settings-saved" role="status">
            {saved ? t('Сохранено') : ''}
          </span>
        </div>
      </section>

      <section className="admin-card admin-card--wide">
        <h2 className="settings-card__title">{t('Эффективные security headers')}</h2>
        <dl className="admin-headers">
          {Object.entries(draft.headers).map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <code>{value}</code>
              </dd>
            </div>
          ))}
        </dl>
        <p className="dialog__hint">
          {settings?.updated_at
            ? t('Изменено {0}', { 0: new Date(settings.updated_at).toLocaleString('ru-RU') })
            : t('Действуют значения окружения по умолчанию.')}
        </p>
      </section>
    </div>
  );
}

function UsersTab() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  const [sort, setSort] = useState('name');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setUsers(await fetchAdminUsers({ query, role, sort }, signal));
        setError(null);
      } catch {
        if (!signal?.aborted) {
          setError(t('не удалось загрузить пользователей'));
        }
      }
    },
    [query, role, sort],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load]);

  const patch = async (user: AdminUser, next: { is_admin?: boolean; is_active?: boolean }) => {
    setBusy(true);
    try {
      const updated = await updateAdminUser(user.id, next);
      setUsers((current) =>
        current.map((item) =>
          item.id === updated.id ? { ...item, ...updated, groups: item.groups } : item,
        ),
      );
      setError(null);
    } catch {
      setError(t('не удалось изменить пользователя'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="admin-card admin-card--wide">
      <div className="admin-toolbar">
        <input
          className="admin-search"
          value={query}
          placeholder={t('Поиск по имени или email')}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          value={role}
          onChange={(event) => setRole(event.target.value)}
          aria-label={t('Роль')}
        >
          <option value="all">{t('Все роли')}</option>
          <option value="admin">{t('Администраторы')}</option>
          <option value="member">{t('Пользователи')}</option>
          <option value="inactive">{t('Отключённые')}</option>
        </select>
        <select
          value={sort}
          onChange={(event) => setSort(event.target.value)}
          aria-label={t('Сортировка')}
        >
          <option value="name">{t('По имени')}</option>
          <option value="email">{t('По email')}</option>
          <option value="created">{t('Сначала новые')}</option>
        </select>
      </div>
      {error ? <p className="dialog__error">{error}</p> : null}
      <div className="admin-users">
        {users.map((user) => (
          <article key={user.id} className="admin-user">
            <div className="admin-user__avatar" aria-hidden="true">
              {user.display_name.slice(0, 1).toUpperCase()}
            </div>
            <div className="admin-user__body">
              <strong>{user.display_name}</strong>
              <span>{[user.username, user.email].filter(Boolean).join(' · ')}</span>
              <span className="admin-user__groups">
                {user.groups.length > 0 ? user.groups.join(' · ') : t('Без групп')}
              </span>
            </div>
            <div className="admin-user__roles">
              <span
                className={`diagram-card__status${user.is_admin ? ' diagram-card__status--approved' : ''}`}
              >
                {user.is_admin ? t('Админ') : t('Пользователь')}
              </span>
              {!user.is_active ? (
                <span className="admin-user__inactive">{t('отключён')}</span>
              ) : null}
            </div>
            <div className="admin-user__actions">
              <button
                type="button"
                className="ghost-button"
                disabled={busy}
                onClick={() => void patch(user, { is_admin: !user.is_admin })}
              >
                {user.is_admin ? t('Снять админа') : t('Сделать админом')}
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={busy}
                onClick={() => void patch(user, { is_active: !user.is_active })}
              >
                {user.is_active ? t('Отключить') : t('Включить')}
              </button>
            </div>
          </article>
        ))}
        {users.length === 0 && !error ? (
          <p className="empty-state__text">{t('Никого не нашли.')}</p>
        ) : null}
      </div>
    </section>
  );
}

function GroupTree({
  groups,
  selected,
  onSelect,
  depth = 0,
}: {
  groups: AccessGroup[];
  selected: string | null;
  onSelect: (id: string) => void;
  depth?: number;
}) {
  return (
    <ul className="admin-group-tree" style={{ paddingLeft: depth === 0 ? 0 : 14 }}>
      {groups.map((group) => (
        <li key={group.id}>
          <button
            type="button"
            className={`admin-group-tree__item${selected === group.id ? ' is-active' : ''}`}
            onClick={() => onSelect(group.id)}
          >
            <span aria-hidden="true">📁</span>
            <span>{group.name}</span>
            <small>{group.members.length}</small>
          </button>
          {groups.some((item) => item.parent_id === group.id) ? (
            <GroupTree
              groups={groups.filter((item) => item.parent_id === group.id)}
              selected={selected}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function GroupsTab() {
  const [groups, setGroups] = useState<AccessGroup[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [folders, setFolders] = useState<AdminFolder[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newParent, setNewParent] = useState('');
  const [memberId, setMemberId] = useState('');
  const [folderId, setFolderId] = useState('');
  const [folderRole, setFolderRole] = useState<Role>('viewer');
  const [rename, setRename] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextGroups, nextUsers, nextFolders] = await Promise.all([
        fetchAccessGroups(),
        fetchAdminUsers({}),
        fetchAdminFolders(),
      ]);
      setGroups(nextGroups);
      setUsers(nextUsers);
      setFolders(nextFolders);
      setSelected((current) =>
        current && nextGroups.some((group) => group.id === current)
          ? current
          : (nextGroups[0]?.id ?? null),
      );
      setError(null);
    } catch {
      setError(t('не удалось загрузить группы'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = groups.find((group) => group.id === selected) ?? null;
  useEffect(() => {
    setRename(current?.name ?? '');
    setMemberId('');
    setFolderId('');
  }, [current?.id, current?.name]);

  const roots = useMemo(() => groups.filter((group) => group.parent_id === null), [groups]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch {
      setError(t('действие не выполнено: проверьте выбранные элементы'));
    } finally {
      setBusy(false);
    }
  };

  const availableUsers = users.filter(
    (user) => !current?.members.some((member) => member.id === user.id),
  );
  const availableFolders = folders.filter(
    (folder) => !current?.folders.some((grant) => grant.folder_id === folder.id),
  );

  return (
    <div className="admin-groups">
      <aside className="admin-card admin-groups__tree">
        <h2 className="settings-card__title">{t('Группы-папки')}</h2>
        {roots.length > 0 ? (
          <GroupTree groups={roots} selected={selected} onSelect={setSelected} />
        ) : (
          <p className="dialog__hint">{t('Групп пока нет.')}</p>
        )}
        <div className="admin-create">
          <input
            value={newName}
            placeholder={t('Новая группа')}
            onChange={(event) => setNewName(event.target.value)}
          />
          <select value={newParent} onChange={(event) => setNewParent(event.target.value)}>
            <option value="">{t('Верхний уровень')}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || !newName.trim()}
            onClick={() =>
              void run(async () => {
                await createAccessGroup(newName.trim(), newParent || null);
                setNewName('');
                setNewParent('');
              })
            }
          >
            {t('Создать')}{' '}
          </button>
        </div>
      </aside>

      <section className="admin-card admin-groups__detail">
        {error ? <p className="dialog__error">{error}</p> : null}
        {current ? (
          <>
            <div className="admin-group-head">
              <input
                className="admin-group-name"
                value={rename}
                onChange={(event) => setRename(event.target.value)}
                aria-label={t('Название группы')}
              />
              <button
                type="button"
                className="ghost-button"
                disabled={busy || !rename.trim() || rename.trim() === current.name}
                onClick={() =>
                  void run(async () => {
                    await updateAccessGroup(current.id, { name: rename.trim() });
                  })
                }
              >
                {t('Переименовать')}{' '}
              </button>
              <button
                type="button"
                className="ghost-button ghost-button--danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await deleteAccessGroup(current.id);
                    setSelected(null);
                  })
                }
              >
                {t('Удалить группу')}{' '}
              </button>
            </div>
            <p className="dialog__hint">
              {t(
                'Удаление группы не удаляет людей и схемы. Доступ к папкам просто снимается.',
              )}{' '}
            </p>

            <h3 className="settings-section__title">{t('Пользователи')}</h3>
            <ul className="admin-list">
              {current.members.map((member) => (
                <li key={member.id}>
                  <span>
                    <strong>{member.display_name}</strong> <small>{member.email}</small>
                  </span>
                  <button
                    type="button"
                    className="ghost-button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => removeGroupMember(current.id, member.id).then(() => {}))
                    }
                  >
                    {t('Убрать')}{' '}
                  </button>
                </li>
              ))}
              {current.members.length === 0 ? (
                <li className="dialog__hint">{t('Пока никого.')}</li>
              ) : null}
            </ul>
            <div className="admin-add-row">
              <select value={memberId} onChange={(event) => setMemberId(event.target.value)}>
                <option value="">{t('Выберите пользователя')}</option>
                {availableUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.display_name} · {user.email}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ghost-button"
                disabled={busy || !memberId}
                onClick={() =>
                  void run(async () => {
                    await addGroupMember(current.id, memberId);
                    setMemberId('');
                  })
                }
              >
                {t('Добавить в группу')}{' '}
              </button>
            </div>

            <h3 className="settings-section__title">{t('Доступ к папкам')}</h3>
            <ul className="admin-list">
              {current.folders.map((grant) => (
                <li key={grant.folder_id}>
                  <span>
                    <strong>{grant.folder_path}</strong> <small>{ROLE_LABELS[grant.role]}</small>
                  </span>
                  <button
                    type="button"
                    className="ghost-button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => revokeGroupFolder(current.id, grant.folder_id).then(() => {}))
                    }
                  >
                    {t('Отозвать')}{' '}
                  </button>
                </li>
              ))}
              {current.folders.length === 0 ? (
                <li className="dialog__hint">{t('Доступ к папкам не выдан.')}</li>
              ) : null}
            </ul>
            <div className="admin-add-row">
              <select value={folderId} onChange={(event) => setFolderId(event.target.value)}>
                <option value="">{t('Выберите папку')}</option>
                {availableFolders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.path}
                  </option>
                ))}
              </select>
              <select
                value={folderRole}
                onChange={(event) => setFolderRole(event.target.value as Role)}
              >
                <option value="viewer">{t('Чтение')}</option>
                <option value="commenter">{t('Комментарии')}</option>
                <option value="editor">{t('Изменение')}</option>
              </select>
              <button
                type="button"
                className="ghost-button"
                disabled={busy || !folderId}
                onClick={() =>
                  void run(async () => {
                    await grantGroupFolder(current.id, folderId, folderRole);
                    setFolderId('');
                  })
                }
              >
                {t('Выдать доступ')}{' '}
              </button>
            </div>
            <p className="dialog__hint">
              {t(
                'Доступ на папку наследуется вложенными папками и всеми схемами в них. Прямая выдача пользователю на схему по-прежнему доступна владельцу.',
              )}{' '}
            </p>
          </>
        ) : (
          <p className="empty-state__text">{t('Выберите группу слева.')}</p>
        )}
      </section>
    </div>
  );
}

export function AdminPage() {
  const user = getStoredUser();
  const [tab, setTab] = useState<Tab>('security');

  // Без профиля — локальный анонимный администратор; в production API
  // всё равно ответит 403/401 на админские запросы.
  if (user !== null && !user.is_admin) {
    return (
      <section className="page page--centered">
        <div className="empty-state">
          <h1 className="page-head__title">{t('Нужны права администратора')}</h1>
          <p className="empty-state__text">{t('Раздел доступен владельцу установки.')}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="page page--list admin-page">
      <header className="page-head">
        <div className="page-head__text">
          <span className="page-head__eyebrow">{t('Платформа')}</span>
          <h1 className="page-head__title">{t('Администрирование')}</h1>
          <p className="page-head__subtitle">
            {t('Безопасность установки, пользователи и группы доступа к папкам схем.')}{' '}
          </p>
        </div>
      </header>
      <nav className="admin-tabs" aria-label={t('Разделы админки')}>
        {(
          [
            ['security', t('Безопасность')],
            ['users', t('Пользователи')],
            ['groups', t('Группы доступа')],
            ['audit', t('Аудит')],
            ['updates', t('Обновления')],
            ['backups', t('Бэкапы')],
          ] as [Tab, string][]
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`admin-tabs__item${tab === value ? ' is-active' : ''}`}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === 'security' ? <SecurityTab /> : null}
      {tab === 'users' ? <UsersTab /> : null}
      {tab === 'groups' ? <GroupsTab /> : null}
      {tab === 'audit' ? <AuditTab /> : null}
      {tab === 'updates' ? <UpdateTab /> : null}
      {tab === 'backups' ? <BackupsTab /> : null}
    </section>
  );
}
