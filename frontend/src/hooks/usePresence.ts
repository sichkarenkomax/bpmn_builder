/** WebSocket присутствия для открытой диаграммы (4.3). */

import { useCallback, useEffect, useRef, useState } from 'react';

import { getToken } from '../lib/auth';
import {
  CURSOR_TTL_MS,
  parsePresenceMessage,
  presenceSocketUrl,
  type PresenceCursor,
  type PresenceParticipant,
} from '../lib/presence';

//: Коды закрытия, после которых переподключаться бессмысленно (нет доступа).
const TERMINAL_CODES = new Set([4401, 4403, 4404]);

export interface UsePresenceResult {
  participants: PresenceParticipant[];
  cursors: PresenceCursor[];
  /** id своего соединения: первый снапшот приходит с сервера. */
  selfId: string | null;
  online: boolean;
  sendCursor: (x: number, y: number) => void;
}

export function usePresence(diagramId: string, enabled: boolean): UsePresenceResult {
  const [participants, setParticipants] = useState<PresenceParticipant[]>([]);
  const [cursors, setCursors] = useState<Record<string, PresenceCursor & { at: number }>>({});
  const [selfId, setSelfId] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const closedRef = useRef(false);

  useEffect(() => {
    if (!enabled || !diagramId || typeof WebSocket === 'undefined') {
      return;
    }
    closedRef.current = false;
    let retry = 0;
    let timer: number | null = null;

    const connect = () => {
      const socket = new WebSocket(presenceSocketUrl(diagramId, getToken()));
      socketRef.current = socket;

      socket.onopen = () => {
        retry = 0;
        setOnline(true);
      };

      socket.onmessage = (event) => {
        const message = parsePresenceMessage(event.data);
        if (!message) {
          return;
        }
        switch (message.type) {
          case 'presence':
            setParticipants(message.participants);
            setSelfId(message.self ?? null);
            break;
          case 'join':
            setParticipants((current) =>
              current.some((item) => item.connection_id === message.participant.connection_id)
                ? current
                : [...current, message.participant],
            );
            break;
          case 'leave':
            setParticipants((current) =>
              current.filter((item) => item.connection_id !== message.connection_id),
            );
            setCursors((current) => {
              const next = { ...current };
              delete next[message.connection_id];
              return next;
            });
            break;
          case 'cursor':
            setCursors((current) => ({
              ...current,
              [message.connection_id]: {
                connection_id: message.connection_id,
                user_id: message.user_id,
                name: message.name,
                color: message.color,
                x: message.x,
                y: message.y,
                at: Date.now(),
              },
            }));
            break;
        }
      };

      socket.onclose = (event) => {
        setOnline(false);
        if (closedRef.current || TERMINAL_CODES.has(event.code)) {
          return;
        }
        retry += 1;
        timer = window.setTimeout(connect, Math.min(10_000, 500 * 2 ** retry));
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connect();

    return () => {
      closedRef.current = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      socketRef.current?.close();
      socketRef.current = null;
      setParticipants([]);
      setCursors({});
      setSelfId(null);
      setOnline(false);
    };
  }, [diagramId, enabled]);

  // Курсор без движения 5 секунд исчезает: человек мог уйти, но вкладка жива.
  useEffect(() => {
    const interval = window.setInterval(() => {
      const limit = Date.now() - CURSOR_TTL_MS;
      setCursors((current) => {
        const next = Object.fromEntries(
          Object.entries(current).filter(([, cursor]) => cursor.at > limit),
        );
        return Object.keys(next).length === Object.keys(current).length ? current : next;
      });
    }, 2_000);
    return () => window.clearInterval(interval);
  }, []);

  const sendCursor = useCallback((x: number, y: number) => {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) {
      return;
    }
    socket.send(JSON.stringify({ type: 'cursor', x, y }));
  }, []);

  return {
    participants,
    cursors: Object.values(cursors).filter((cursor) => cursor.connection_id !== selfId),
    selfId,
    online,
    sendCursor,
  };
}
