import { describe, expect, it } from 'vitest';

import {
  diagramPointFromClient,
  overlayPointFromDiagram,
  parsePresenceMessage,
  participantInitials,
  presenceSocketUrl,
} from './presence';

const participant = {
  connection_id: 'c1',
  user_id: 'u1',
  name: 'Алиса',
  color: '#2563eb',
};

describe('participantInitials', () => {
  it('берёт до двух первых букв', () => {
    expect(participantInitials('Алиса')).toBe('А');
    expect(participantInitials('Алиса Иванова')).toBe('АИ');
    expect(participantInitials('  иван   петров  ')).toBe('ИП');
    expect(participantInitials('')).toBe('');
  });
});

describe('parsePresenceMessage', () => {
  it('читает снапшот, join, leave и cursor', () => {
    expect(
      parsePresenceMessage(
        JSON.stringify({ type: 'presence', participants: [participant], self: 'c1' }),
      ),
    ).toEqual({ type: 'presence', participants: [participant], self: 'c1' });
    expect(parsePresenceMessage(JSON.stringify({ type: 'join', participant }))).toEqual({
      type: 'join',
      participant,
    });
    expect(parsePresenceMessage(JSON.stringify({ type: 'leave', connection_id: 'c1' }))).toEqual({
      type: 'leave',
      connection_id: 'c1',
    });
    expect(
      parsePresenceMessage(JSON.stringify({ type: 'cursor', ...participant, x: 5, y: -7 })),
    ).toEqual({ type: 'cursor', ...participant, x: 5, y: -7 });
  });

  it('отбрасывает мусор и будущие типы', () => {
    expect(parsePresenceMessage('не json')).toBeNull();
    expect(
      parsePresenceMessage(JSON.stringify({ type: 'cursor', ...participant, x: '5' })),
    ).toBeNull();
    expect(parsePresenceMessage(JSON.stringify({ type: 'unknown' }))).toBeNull();
    expect(parsePresenceMessage(JSON.stringify({ type: 'leave' }))).toBeNull();
  });
});

describe('presenceSocketUrl', () => {
  const location = { protocol: 'http:', host: 'localhost:5173' };

  it('строит ws-адрес через прокси и кодирует токен', () => {
    expect(presenceSocketUrl('d1', 'a b', '/api/v1', location)).toBe(
      'ws://localhost:5173/api/v1/diagrams/d1/presence?token=a%20b',
    );
    expect(presenceSocketUrl('d1', null, '/api/v1', location)).toBe(
      'ws://localhost:5173/api/v1/diagrams/d1/presence',
    );
  });

  it('уважает абсолютный https-адрес API', () => {
    expect(presenceSocketUrl('d1', 't', 'https://api.example.com/api/v1', location)).toBe(
      'wss://api.example.com/api/v1/diagrams/d1/presence?token=t',
    );
  });
});

describe('координаты курсора', () => {
  const viewbox = { x: 100, y: 50, scale: 2 };

  it('переводит клик в координаты диаграммы и обратно', () => {
    const rect = { left: 20, top: 10 };
    const diagram = diagramPointFromClient({ x: 220, y: 210 }, rect, viewbox);
    expect(diagram).toEqual({ x: 200, y: 150 });
    expect(overlayPointFromDiagram(diagram, viewbox)).toEqual({ x: 200, y: 200 });
  });
});
