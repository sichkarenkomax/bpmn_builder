import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';

import { useBackendHealth } from '../hooks/useBackendHealth';
import { logout } from '../lib/api';
import { clearSession, getStoredUser, isAuthenticated } from '../lib/auth';
import { FRONTEND_MODULES } from '../modules/registry';
import { loadTheme } from '../lib/theme';
import { NotificationsBell } from './NotificationsBell';
import { ThemeToggle } from './ThemeToggle';
import { UpdateNotice } from './UpdateNotice';
import { t } from '../lib/i18n';

function DiagramsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="6" rx="2" />
      <rect x="3.5" y="13.5" width="10" height="6" rx="2" />
      <path d="M17.5 14v6M14.5 17h6" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.54 15a1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.46 9v.09A1.7 1.7 0 0 0 21 10h.09a2 2 0 1 1 0 4H21a1.7 1.7 0 0 0-1.6 1Z" />
    </svg>
  );
}

function ModuleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </svg>
  );
}

function AdminIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <path d="M12 3.5 5 6v5.5c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6l-7-2.5Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function BackendBadge() {
  const state = useBackendHealth();

  if (state.status === 'checking') {
    return (
      <span className="app-status app-status--muted">
        <span className="app-status__dot" aria-hidden="true" />
        {t('Проверяю API')}{' '}
      </span>
    );
  }
  if (state.status === 'online') {
    return (
      <span className="app-status app-status--ok" title={`API ${state.version}`}>
        <span className="app-status__dot" aria-hidden="true" />
        API {state.version}
      </span>
    );
  }
  return (
    <span className="app-status app-status--error" title={state.reason}>
      <span className="app-status__dot" aria-hidden="true" />
      {t('API недоступен')}{' '}
    </span>
  );
}

function AccountBadge() {
  const user = getStoredUser();
  if (!user) {
    return (
      <Link className="app-rail__account-link" to="/auth">
        {t('Войти')}{' '}
      </Link>
    );
  }
  const signOut = async () => {
    try {
      await logout();
    } finally {
      clearSession();
      window.location.assign('/auth');
    }
  };
  return (
    <div className="app-rail__account" title={user.email ?? user.display_name}>
      <span className="app-rail__account-name">{user.display_name}</span>
      <button type="button" className="app-rail__account-link" onClick={signOut}>
        {t('Выйти')}{' '}
      </button>
    </div>
  );
}

function sectionName(pathname: string): string {
  if (pathname === '/d/new') {
    return t('Новая диаграмма');
  }
  if (pathname.startsWith('/d/')) {
    return t('Редактор диаграммы');
  }
  if (pathname === '/') {
    return t('Диаграммы');
  }
  if (pathname === '/settings') {
    return t('Настройки');
  }
  if (pathname === '/admin') {
    return t('Администрирование');
  }
  if (pathname.startsWith('/modules/')) {
    const name = pathname.split('/')[2] ?? '';
    return FRONTEND_MODULES.find((module) => module.name === name)?.title ?? t('Модуль');
  }
  return t('Страница');
}

export function Layout() {
  const { pathname } = useLocation();
  const authenticated = isAuthenticated() && getStoredUser() !== null;
  if (!authenticated) {
    return <Navigate to="/auth" replace state={{ from: pathname }} />;
  }
  const diagramsActive = pathname === '/' || (pathname.startsWith('/d/') && pathname !== '/d/new');
  const newDiagramActive = pathname === '/d/new';
  const settingsActive = pathname === '/settings';
  const adminActive = pathname === '/admin';
  // В локальном режиме без входа бэкенд считает пользователя администратором
  // (анонимный principal), поэтому раздел не скрываем при отсутствии профиля.
  const storedUser = getStoredUser();
  const isAdmin = storedUser?.is_admin === true;
  // В редакторе рельс скрыт: холсту нужна вся доступная ширина.
  const editorFocus = pathname.startsWith('/d/') && pathname !== '/d/new';

  return (
    <div className={`app-shell${editorFocus ? ' app-shell--editor' : ''}`}>
      <aside className="app-rail" aria-label={t('Основная навигация')}>
        <Link className="app-rail__brand" to="/" aria-label={t('FLOC — Flow Composer, на главную')}>
          <span className="app-rail__mark" aria-hidden="true">
            <img
              src="/brand/floc-logo-pack/svg/floc-icon-white.svg"
              alt=""
              width="34"
              height="34"
            />
          </span>
        </Link>

        <nav className="app-rail__nav">
          <Link
            className={`app-rail__link${newDiagramActive ? ' is-active' : ''}`}
            to="/d/new"
            aria-current={newDiagramActive ? 'page' : undefined}
          >
            <span className="app-rail__icon">
              <PlusIcon />
            </span>
            <span className="app-rail__label">{t('Новая')}</span>
          </Link>
          <Link
            className={`app-rail__link${diagramsActive ? ' is-active' : ''}`}
            to="/"
            aria-current={diagramsActive ? 'page' : undefined}
          >
            <span className="app-rail__icon">
              <DiagramsIcon />
            </span>
            <span className="app-rail__label">{t('Диаграммы')}</span>
          </Link>
          {FRONTEND_MODULES.map((module) => {
            const active = pathname === module.path;
            return (
              <Link
                key={module.name}
                className={`app-rail__link${active ? ' is-active' : ''}`}
                to={module.path}
                aria-current={active ? 'page' : undefined}
              >
                <span className="app-rail__icon" aria-hidden="true">
                  <ModuleIcon />
                </span>
                <span className="app-rail__label">{module.title}</span>
              </Link>
            );
          })}
          {isAdmin ? (
            <Link
              className={`app-rail__link${adminActive ? ' is-active' : ''}`}
              to="/admin"
              aria-current={adminActive ? 'page' : undefined}
            >
              <span className="app-rail__icon" aria-hidden="true">
                <AdminIcon />
              </span>
              <span className="app-rail__label">{t('Админка')}</span>
            </Link>
          ) : null}
          <Link
            className={`app-rail__link${settingsActive ? ' is-active' : ''}`}
            to="/settings"
            aria-current={settingsActive ? 'page' : undefined}
          >
            <span className="app-rail__icon">
              <SettingsIcon />
            </span>
            <span className="app-rail__label">{t('Настройки')}</span>
          </Link>
        </nav>

        <div className="app-rail__footer">
          <AccountBadge />
          <Link className="app-rail__version" to="/about" title={t('О программе')}>
            v0.5
          </Link>
        </div>
      </aside>

      <div className="app-frame">
        <UpdateNotice />
        <header className="app-topbar">
          <nav className="app-topbar__crumbs" aria-label={t('Хлебные крошки')}>
            <Link className="app-topbar__root" to="/" title="FLOC — Flow Composer">
              FLOC
            </Link>
            <span className="app-topbar__separator" aria-hidden="true">
              /
            </span>
            <span className="app-topbar__current" aria-current="page">
              {sectionName(pathname)}
            </span>
          </nav>
          {/* Сюда страница диаграммы переносит название, метаданные и действия. */}
          <div className="app-topbar__diagram" id="app-topbar-diagram" />
          <div className="app-topbar__actions">
            <NotificationsBell />
            <BackendBadge />
            <ThemeToggle initial={loadTheme()} />
          </div>
        </header>

        <main className="app-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
