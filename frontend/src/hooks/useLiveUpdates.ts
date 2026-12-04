/** WebSocket живых комментариев и уведомлений (4.7). */

import { useEffect, useRef } from 'react';

import { getToken } from '../lib/auth';
import {
  diagramLiveSocketUrl,
  notificationsLiveSocketUrl,
  parseLiveEvent,
  type LiveEvent,
} from '../lib/live';

const TERMINAL_CODES = new Set([4401, 4403, 4404]);

function useLiveSocket(url: string | null, onEvent: (event: LiveEvent) => void): void {
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!url || typeof WebSocket === 'undefined') {
      return;
    }
    let closed = false;
    let retry = 0;
    let timer: number | null = null;
    let socket: WebSocket | null = null;

    const connect = () => {
      socket = new WebSocket(url);
      socket.onopen = () => {
        retry = 0;
      };
      socket.onmessage = (message) => {
        const event = parseLiveEvent(message.data);
        if (event && event.type !== 'ready' && event.type !== 'ping') {
          callbackRef.current(event);
        }
      };
      socket.onclose = (event) => {
        if (closed || TERMINAL_CODES.has(event.code)) {
          return;
        }
        retry += 1;
        timer = window.setTimeout(connect, Math.min(10_000, 500 * 2 ** retry));
      };
      socket.onerror = () => socket?.close();
    };

    connect();

    return () => {
      closed = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      socket?.close();
    };
  }, [url]);
}

/** Живые события диаграммы: создание, правка, удаление комментария. */
export function useDiagramLive(
  diagramId: string,
  onEvent: (event: LiveEvent) => void,
  enabled = true,
): void {
  const token = getToken();
  useLiveSocket(enabled && diagramId ? diagramLiveSocketUrl(diagramId, token) : null, onEvent);
}

/** Живые уведомления текущего пользователя. */
export function useNotificationsLive(onEvent: (event: LiveEvent) => void, enabled = true): void {
  const token = getToken();
  useLiveSocket(enabled ? notificationsLiveSocketUrl(token) : null, onEvent);
}
