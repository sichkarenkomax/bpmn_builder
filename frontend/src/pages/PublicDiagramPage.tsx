import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import NavigatedViewer from 'bpmn-js/lib/NavigatedViewer';

import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';

import { ApiError, fetchPublicDiagram, unlockPublicDiagram, type PublicDiagram } from '../lib/api';
import { applyThemeToGfx, normalizeThemeId, themeById, type ThemeId } from '../lib/diagram-theme';
import { applyTheme, loadTheme, nextTheme, saveTheme, type Theme } from '../lib/theme';
import { fitDiagramIntoViewport } from '../lib/viewport';
import { t } from '../lib/i18n';

function passwordRequired(reason: unknown): boolean {
  if (!(reason instanceof ApiError) || reason.status !== 401) {
    return false;
  }
  const payload = reason.detail as { detail?: { code?: string }; code?: string } | undefined;
  const code = payload?.detail?.code ?? payload?.code;
  return code === 'PasswordRequired';
}

function documentTheme(xml: string): ThemeId {
  try {
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    return normalizeThemeId(root.getAttribute('bs:theme')) ?? 'colored';
  } catch {
    return 'colored';
  }
}

function paintScheme(viewer: NavigatedViewer, themeId: ThemeId): void {
  const canvas = viewer.get('canvas') as {
    getGraphics: (element: unknown) => SVGGElement | undefined;
  };
  const registry = viewer.get('elementRegistry') as {
    getAll: () => { businessObject?: { $type?: string } }[];
  };
  const theme = themeById(themeId);
  for (const element of registry.getAll()) {
    const type = element.businessObject?.$type;
    if (type) {
      applyThemeToGfx(canvas.getGraphics(element), type, theme);
    }
  }
}

/** 4.9: публичный просмотр без входа, редактор недоступен по построению. */
export function PublicDiagramPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [diagram, setDiagram] = useState<PublicDiagram | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setThemeState] = useState<Theme>(() => loadTheme());
  const [schemeTheme, setSchemeTheme] = useState<ThemeId>('colored');
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<NavigatedViewer | null>(null);

  // Публичная страница живёт отдельно от приложения: тема применяется к корню
  // документа, чтобы перекрашивались и токены, и фильтр холста.
  useEffect(() => {
    applyTheme(theme, document.documentElement);
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLocked(false);
    void fetchPublicDiagram(token, controller.signal)
      .then((value) => {
        setDiagram(value);
        setSchemeTheme(documentTheme(value.xml));
        setError(null);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (passwordRequired(reason)) {
          setLocked(true);
          setDiagram(null);
          setError(null);
          return;
        }
        setError(
          reason instanceof ApiError && reason.status === 404
            ? t('Ссылка не найдена, отозвана или истекла')
            : t('Не удалось загрузить схему'),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (diagram === null || containerRef.current === null) {
      return;
    }
    setSchemeTheme(documentTheme(diagram.xml));
    const container = containerRef.current;
    const viewer = new NavigatedViewer({ container });
    viewerRef.current = viewer;
    let cancelled = false;
    const fit = () => {
      fitDiagramIntoViewport(viewer.get('canvas'));
    };
    // Холст получает размер после первой раскладки; ResizeObserver догоняет
    // этот момент и заодно пересчитывает масштаб при повороте экрана.
    const observer = new ResizeObserver(() => {
      if (!cancelled) {
        fit();
      }
    });
    observer.observe(container);
    void viewer
      .importXML(diagram.xml)
      .then(() => {
        if (!cancelled) {
          window.requestAnimationFrame(() => {
            fit();
            paintScheme(viewer, documentTheme(diagram.xml));
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(t('Не удалось отобразить схему'));
        }
      });
    return () => {
      cancelled = true;
      observer.disconnect();
      viewerRef.current = null;
      viewer.destroy();
    };
  }, [diagram]);

  // Цветная/чёрно-белая нотация применяется поверх отрисованной схемы и не
  // записывается в XML: публичный просмотр остаётся только для чтения.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (viewer && diagram !== null) {
      paintScheme(viewer, schemeTheme);
    }
  }, [diagram, schemeTheme]);

  const unlock = async () => {
    if (!password.trim()) {
      setPasswordError(t('введите пароль'));
      return;
    }
    setUnlocking(true);
    setPasswordError(null);
    try {
      const value = await unlockPublicDiagram(token, password);
      setDiagram(value);
      setSchemeTheme(documentTheme(value.xml));
      setLocked(false);
      setPassword('');
    } catch (reason) {
      setPasswordError(
        reason instanceof ApiError && reason.status === 403
          ? t('Неверный пароль')
          : t('Не удалось открыть ссылку'),
      );
    } finally {
      setUnlocking(false);
    }
  };

  const fitViewport = () => {
    const viewer = viewerRef.current;
    if (!viewer) {
      return;
    }
    fitDiagramIntoViewport(viewer.get('canvas'));
  };

  const toggleSchemeTheme = () => {
    setSchemeTheme((current) => (current === 'mono' ? 'colored' : 'mono'));
  };

  // Во вкладке публичной страницы тоже показываем название схемы.
  useEffect(() => {
    document.title = diagram?.title ? `${diagram.title} — FLOC` : t('Публичный просмотр — FLOC');
    return () => {
      document.title = 'FLOC — Flow Composer';
    };
  }, [diagram?.title]);

  const toggleTheme = () => {
    const updated = nextTheme(theme);
    saveTheme(updated);
    setThemeState(updated);
  };

  return (
    <div className="public-view">
      <header className="public-view__header">
        <div className="public-view__brand">
          <Link className="app-topbar__root" to="/">
            FLOC
          </Link>
          <span className="app-topbar__separator">/</span>
          <span>{t('Публичный просмотр')}</span>
        </div>
        <div className="public-view__actions">
          {diagram ? (
            <div className="public-view__title">
              <h1>{diagram.title}</h1>
              <span>{t('Только чтение')}</span>
            </div>
          ) : null}
          {diagram ? (
            <button
              type="button"
              className="ghost-button"
              onClick={toggleSchemeTheme}
              title={t('Цветная или чёрно-белая схема')}
            >
              {schemeTheme === 'mono' ? t('Цветная схема') : t('Ч/Б схема')}
            </button>
          ) : null}
          <button
            type="button"
            className="ghost-button"
            onClick={fitViewport}
            title={t('Показать схему целиком')}
          >
            {t('Вписать')}{' '}
          </button>
          <button
            type="button"
            className="ghost-button"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? t('Включить тёмную тему') : t('Включить светлую тему')}
            title={theme === 'light' ? t('Включить тёмную тему') : t('Включить светлую тему')}
          >
            {theme === 'light' ? t('Тёмная тема') : t('Светлая тема')}
          </button>
        </div>
      </header>

      <main className="public-view__body">
        {loading ? <p className="empty-state__text">{t('Загружаю схему…')}</p> : null}
        {locked && !loading ? (
          <form
            className="empty-state public-view__password"
            onSubmit={(event) => {
              event.preventDefault();
              void unlock();
            }}
          >
            <h2 className="page-head__title">{t('Ссылка защищена паролем')}</h2>
            <p className="empty-state__text">
              {t('Введите пароль, который выдал владелец схемы.')}
            </p>
            <label className="settings-field">
              <span>{t('Пароль')}</span>
              <input
                type="password"
                value={password}
                autoFocus
                autoComplete="current-password"
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            {passwordError ? <p className="dialog__error">{passwordError}</p> : null}
            <button type="submit" className="btn btn--primary" disabled={unlocking}>
              {unlocking ? t('Проверяю…') : t('Открыть схему')}
            </button>
          </form>
        ) : null}
        {error && !locked ? (
          <div className="empty-state">
            <h2 className="page-head__title">{error}</h2>
            <p className="empty-state__text">
              {t('Попросите владельца схемы выдать новую ссылку.')}
            </p>
          </div>
        ) : null}
        {!loading && !error && !locked ? (
          <>
            {diagram?.description ? (
              <p className="public-view__description">{diagram.description}</p>
            ) : null}
            <div className="public-view__canvas" ref={containerRef} />
          </>
        ) : null}
      </main>
    </div>
  );
}

export default PublicDiagramPage;
