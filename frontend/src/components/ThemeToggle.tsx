import { useEffect, useState } from 'react';

import { syncPreferencesToAccount } from '../lib/preferences';
import { isTheme, nextTheme, setTheme, THEME_EVENT, type Theme } from '../lib/theme';
import { t } from '../lib/i18n';

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.5 12h-2M21.5 12h-2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M20 14.5A8.2 8.2 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
    </svg>
  );
}

export function ThemeToggle({ initial }: { initial: Theme }) {
  const [theme, setThemeState] = useState<Theme>(initial);

  // Тему может переключить и чекбокс тёмного холста в редакторе.
  useEffect(() => {
    const onChange = (event: Event) => {
      const next = (event as CustomEvent<Theme>).detail;
      if (isTheme(next)) {
        setThemeState(next);
      }
    };
    window.addEventListener(THEME_EVENT, onChange);
    return () => window.removeEventListener(THEME_EVENT, onChange);
  }, []);

  const toggle = () => {
    const updated = nextTheme(theme);
    setThemeState(updated);
    setTheme(updated);
    syncPreferencesToAccount();
  };

  return (
    <button
      type="button"
      className="app-icon-button"
      onClick={toggle}
      aria-label={theme === 'light' ? t('Включить тёмную тему') : t('Включить светлую тему')}
      title={theme === 'light' ? t('Включить тёмную тему') : t('Включить светлую тему')}
    >
      {theme === 'light' ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}
