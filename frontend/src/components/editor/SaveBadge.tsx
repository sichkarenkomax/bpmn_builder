import type { SaveState } from './editor-modules';
import { t } from '../../lib/i18n';

export function SaveBadge({ state }: { state: SaveState }) {
  if (state.kind === 'saving') {
    return <span className="badge badge--muted">{t('сохраняю…')}</span>;
  }
  if (state.kind === 'dirty') {
    return <span className="badge badge--muted">{t('есть изменения')}</span>;
  }
  if (state.kind === 'error') {
    return (
      <span className="badge badge--error" title={state.message}>
        {t('не сохранено')}{' '}
      </span>
    );
  }
  return <span className="badge badge--ok">{t('сохранено')}</span>;
}
