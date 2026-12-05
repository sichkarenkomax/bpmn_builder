import './styles/tokens.css';
import './styles/global.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import { App } from './App';
import { ToastProvider } from './components/ToastProvider';
import { hydratePreferencesFromAccount } from './lib/preferences';
import { applyTheme, loadTheme } from './lib/theme';

applyTheme(loadTheme(), document.documentElement);

const container = document.getElementById('root');
if (!container) {
  throw new Error('Не найден контейнер #root');
}

// 4.18: до первого рендера подтягиваем настройки учётной записи, чтобы тема,
// вид списка и горячие клавиши сразу были из аккаунта, а не только из браузера.
async function bootstrap(): Promise<void> {
  // Медленный API не должен задерживать первый экран дольше пары секунд.
  await Promise.race([
    hydratePreferencesFromAccount().catch(() => false),
    new Promise((resolve) => window.setTimeout(resolve, 2000)),
  ]);
  applyTheme(loadTheme(), document.documentElement);
  createRoot(container! as HTMLElement).render(
    <StrictMode>
      <BrowserRouter>
        <ToastProvider>
          <App />
        </ToastProvider>
      </BrowserRouter>
    </StrictMode>,
  );
}

void bootstrap();
