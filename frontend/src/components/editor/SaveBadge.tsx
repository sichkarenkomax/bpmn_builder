import type { SaveState } from './editor-modules';

export function SaveBadge({ state }: { state: SaveState }) {
  if (state.kind === 'saving') {
    return <span className="badge badge--muted">сохраняю…</span>;
  }
  if (state.kind === 'dirty') {
    return <span className="badge badge--muted">есть изменения</span>;
  }
  if (state.kind === 'error') {
    return (
      <span className="badge badge--error" title={state.message}>
        не сохранено
      </span>
    );
  }
  return <span className="badge badge--ok">сохранено</span>;
}
