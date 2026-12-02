import { describe, expect, it } from 'vitest';

import {
  CHOREO_INITIATOR_ATTR,
  CHOREO_PARTICIPANTS_ATTR,
  readChoreographyParticipants,
} from './choreography';
import { ChoreographyRestrictionsProvider } from './choreography-restrictions';

interface EntryAction {
  action: {
    click: (event: Event, element: ElementLike) => void;
    dragstart: (event: Event) => void;
  };
}

interface ElementLike {
  businessObject: { name?: string; $attrs: Record<string, string> };
}

function setup(source: ElementLike) {
  const appended: { source: unknown; shape: unknown }[] = [];
  let contextPadProvider: unknown;
  const provider = new ChoreographyRestrictionsProvider(
    {
      registerProvider: (registered: unknown) => {
        contextPadProvider = registered;
      },
    },
    {
      createShape: (attrs) => ({
        businessObject: { name: undefined, $attrs: {}, type: attrs.type },
      }),
    },
    {
      append: (element, shape) => {
        appended.push({ source: element, shape });
      },
    },
    { start: () => undefined },
  );
  expect(contextPadProvider).toBe(provider);

  const entries = (
    provider.getContextPadEntries(source) as (
      value: Record<string, unknown>,
    ) => Record<string, EntryAction>
  )({
    'append.append-task': {},
    'append.gateway': {},
    replace: {},
  });
  return { entries, appended };
}

const SOURCE: ElementLike = {
  businessObject: {
    $attrs: {
      'bs:choreo': 'choreographyTask',
      [CHOREO_PARTICIPANTS_ATTR]: JSON.stringify([
        { id: 'Participant_2', name: 'Поставщик' },
        { id: 'Participant_1', name: 'Покупатель' },
      ]),
      [CHOREO_INITIATOR_ATTR]: 'Participant_2',
    },
  },
};

describe('context pad хореографии', () => {
  it('убирает задачу процесса и замену, оставляя создание элементов хореографии', () => {
    const { entries } = setup(SOURCE);

    expect(entries['append.append-task']).toBeUndefined();
    expect(entries['replace']).toBeUndefined();
    expect(entries['append.gateway']).not.toBeUndefined();
    expect(entries['append-choreography-task']).not.toBeUndefined();
    expect(entries['append-sub-choreography']).not.toBeUndefined();
  });

  it('создаёт следующую задачу с теми же участниками и инициатором', () => {
    const { entries, appended } = setup(SOURCE);
    const entry = entries['append-choreography-task'];
    expect(entry).not.toBeUndefined();

    entry?.action.click(new Event('click'), SOURCE);
    expect(appended).toHaveLength(1);
    const shape = appended[0]?.shape as {
      businessObject: { $attrs: Record<string, string> };
    };
    const bo = shape.businessObject;
    expect(bo.$attrs['bs:choreo']).toBe('choreographyTask');
    expect(bo.$attrs[CHOREO_INITIATOR_ATTR]).toBe('Participant_2');
    expect(readChoreographyParticipants(bo).map((participant) => participant.id)).toEqual([
      'Participant_2',
      'Participant_1',
    ]);
  });

  it('не трогает context pad обычных элементов процесса', () => {
    const provider = new ChoreographyRestrictionsProvider(
      { registerProvider: () => undefined },
      { createShape: () => ({ businessObject: { $attrs: {} } }) },
      { append: () => undefined },
      { start: () => undefined },
    );
    const original = { 'append.append-task': {}, replace: {} };
    const entries = (
      provider.getContextPadEntries({ businessObject: { $attrs: {} } }) as (
        value: Record<string, unknown>,
      ) => Record<string, unknown>
    )(original);
    expect(entries).toBe(original);
  });
});
