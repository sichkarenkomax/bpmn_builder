/** Адреса WebSocket живых обновлений (4.7). */

import { API_BASE } from './api';

function socketUrl(path: string, token: string | null): string {
  const base = API_BASE;
  const origin = base.startsWith('http') ? new URL(base) : null;
  const secure = origin ? origin.protocol === 'https:' : window.location.protocol === 'https:';
  const protocol = secure ? 'wss:' : 'ws:';
  const prefix = origin ? origin.pathname.replace(/\/$/, '') : base.replace(/\/$/, '');
  const host = origin ? origin.host : window.location.host;
  const query = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${protocol}//${host}${prefix}${path}${query}`;
}

export function diagramLiveSocketUrl(diagramId: string, token: string | null): string {
  return socketUrl(`/diagrams/${diagramId}/live`, token);
}

export function notificationsLiveSocketUrl(token: string | null): string {
  return socketUrl('/notifications/live', token);
}

export interface LiveEvent {
  type: string;
  [key: string]: unknown;
}

export function parseLiveEvent(data: unknown): LiveEvent | null {
  if (typeof data !== 'string') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(data);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const type = (parsed as { type?: unknown }).type;
    return typeof type === 'string' ? (parsed as LiveEvent) : null;
  } catch {
    return null;
  }
}
