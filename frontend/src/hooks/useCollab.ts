/** WebSocket совместного редактирования диаграммы (4.4). */

import { useEffect, useState } from 'react';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';

import { getToken } from '../lib/auth';
import { COLLAB_FRAGMENT, COLLAB_ROOM, collabSocketUrl } from '../lib/collab';

//: Коды закрытия, после которых переподключаться бессмысленно (нет доступа).
const TERMINAL_CODES = new Set([4401, 4403, 4404]);

export interface UseCollabResult {
  doc: Y.Doc | null;
  fragment: Y.XmlFragment | null;
  /** Первичная синхронизация прошла: документ можно читать и писать. */
  synced: boolean;
  connected: boolean;
  /** Доступ запрещён или сервер закрыл канал насовсем. */
  denied: boolean;
}

export function useCollab(diagramId: string, enabled: boolean): UseCollabResult {
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  const [fragment, setFragment] = useState<Y.XmlFragment | null>(null);
  const [synced, setSynced] = useState(false);
  const [connected, setConnected] = useState(false);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!enabled || !diagramId || typeof WebSocket === 'undefined') {
      return;
    }
    const document = new Y.Doc();
    const shared = document.get(COLLAB_FRAGMENT, Y.XmlFragment);
    const token = getToken();
    const provider = new WebsocketProvider(
      collabSocketUrl(diagramId),
      COLLAB_ROOM,
      document,
      token ? { params: { token } } : {},
    );

    const onStatus = (event: { status: string }) => {
      setConnected(event.status === 'connected');
    };
    const onSync = (isSynced: boolean) => {
      if (isSynced) {
        setSynced(true);
      }
    };
    const onClose = (event: CloseEvent | null) => {
      if (event && TERMINAL_CODES.has(event.code)) {
        setDenied(true);
        provider.disconnect();
      }
    };
    provider.on('status', onStatus);
    provider.on('sync', onSync);
    provider.on('connection-close', onClose);

    setDoc(document);
    setFragment(shared);

    return () => {
      provider.off('status', onStatus);
      provider.off('sync', onSync);
      provider.off('connection-close', onClose);
      provider.destroy();
      document.destroy();
      setDoc(null);
      setFragment(null);
      setSynced(false);
      setConnected(false);
      setDenied(false);
    };
  }, [diagramId, enabled]);

  return { doc, fragment, synced, connected, denied };
}
