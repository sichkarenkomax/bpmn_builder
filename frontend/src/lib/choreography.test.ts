import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';

import bsModdle from './bs-moddle.json';

import {
  CHOREO_ATTR,
  CHOREO_MESSAGES_ATTR,
  CHOREO_PARTICIPANTS_ATTR,
  choreographyKind,
  isChoreographyXml,
  prepareForModeler,
  readChoreographyMessages,
  readChoreographyParticipants,
  serializeChoreography,
} from './choreography';
const CHOREOGRAPHY_XML = readFileSync(resolve('e2e/fixtures/choreography.bpmn'), 'utf8');

function buildChoreographyDiagram(): string {
  return CHOREOGRAPHY_XML;
}

const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';

function parse(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml');
}

function tasks(doc: Document): Element[] {
  return [...doc.getElementsByTagNameNS(BPMN_NS, 'task')];
}

describe('хореография (1.6.3)', () => {
  it('узнаёт хореографию и оставляет обычный процесс как есть', () => {
    expect(isChoreographyXml(buildChoreographyDiagram())).toBe(true);

    const plain = prepareForModeler(
      '<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="x"><bpmn:process id="P"/></bpmn:definitions>',
    );
    expect(plain.choreography).toBe(false);
    expect(plain.xml).toContain('<bpmn:process id="P"');
  });

  it('переводит хореографию в процесс с маркерами для bpmn-js', () => {
    const prepared = prepareForModeler(buildChoreographyDiagram());

    expect(prepared.choreography).toBe(true);
    const doc = parse(prepared.xml);
    expect(doc.getElementsByTagNameNS(BPMN_NS, 'choreography')).toHaveLength(0);
    expect(doc.getElementsByTagNameNS(BPMN_NS, 'process')).toHaveLength(1);

    const [first] = tasks(doc);
    expect(first?.getAttribute(CHOREO_ATTR)).toBe('choreographyTask');
    expect(first?.getAttribute('name')).toBe('Оформить заказ');
    const participants = readChoreographyParticipants({
      $attrs: { [CHOREO_PARTICIPANTS_ATTR]: first?.getAttribute(CHOREO_PARTICIPANTS_ATTR) ?? '' },
    });
    expect(participants.map((participant) => participant.name)).toEqual([
      'Покупатель',
      'Поставщик',
    ]);

    // Потоки между участниками не становятся связями процесса: их концы —
    // участники, а не фигуры, и bpmn-js потерял бы ссылки.
    const flows = [...doc.getElementsByTagNameNS(BPMN_NS, 'sequenceFlow')];
    expect(flows.map((flow) => flow.getAttribute('id'))).toEqual(['Flow_1']);
    expect(prepared.xml).toContain('bs:choreography-message-flows');
  });

  it('собирает обратно настоящую хореографию с участниками и геометрией', () => {
    const source = buildChoreographyDiagram();
    const restored = serializeChoreography(prepareForModeler(source).xml);
    const doc = parse(restored);

    expect(doc.getElementsByTagNameNS(BPMN_NS, 'choreography')).toHaveLength(1);
    expect(
      [...doc.getElementsByTagNameNS(BPMN_NS, 'participant')].map((node) =>
        node.getAttribute('name'),
      ),
    ).toEqual(['Покупатель', 'Поставщик']);
    const restoredTasks = [...doc.getElementsByTagNameNS(BPMN_NS, 'choreographyTask')];
    expect(restoredTasks).toHaveLength(2);
    expect(restoredTasks[0]?.getAttribute('initiatingParticipantRef')).toBe('Participant_1');
    expect(
      [...(restoredTasks[0]?.getElementsByTagNameNS(BPMN_NS, 'participantRef') ?? [])].map(
        (node) => node.textContent,
      ),
    ).toEqual(['Participant_1', 'Participant_2']);
    expect(
      [...(restoredTasks[0]?.getElementsByTagNameNS(BPMN_NS, 'messageFlowRef') ?? [])].map(
        (node) => node.textContent,
      ),
    ).toEqual(['MessageFlow_1']);

    const shape = [
      ...doc.getElementsByTagNameNS('http://www.omg.org/spec/BPMN/20100524/DI', 'BPMNShape'),
    ].find((node) => node.getAttribute('bpmnElement') === 'ChoreographyTask_1');
    expect(
      shape
        ?.getElementsByTagNameNS('http://www.omg.org/spec/DD/20100524/DC', 'Bounds')[0]
        ?.getAttribute('x'),
    ).toBe('160');
    expect(
      doc
        .getElementsByTagNameNS('http://www.omg.org/spec/BPMN/20100524/DI', 'BPMNPlane')[0]
        ?.getAttribute('bpmnElement'),
    ).toBe('Choreography_1');
  });

  it('читает и возвращает инициирующее сообщение и ответ', () => {
    const prepared = prepareForModeler(buildChoreographyDiagram());
    const doc = parse(prepared.xml);
    const first = tasks(doc)[0];
    const messages = readChoreographyMessages({
      $attrs: { [CHOREO_MESSAGES_ATTR]: first?.getAttribute(CHOREO_MESSAGES_ATTR) ?? '' },
    });
    expect(messages.map((message) => [message.kind, message.name])).toEqual([
      ['initiating', 'Заказ'],
    ]);

    const restored = parse(serializeChoreography(prepared.xml));
    expect(
      [...restored.getElementsByTagNameNS(BPMN_NS, 'message')].map((message) => [
        message.getAttribute('id'),
        message.getAttribute('name'),
      ]),
    ).toEqual([
      ['Message_1', 'Заказ'],
      ['Message_2', 'Подтверждение'],
    ]);
    const flow = [...restored.getElementsByTagNameNS(BPMN_NS, 'messageFlow')].find(
      (node) => node.getAttribute('id') === 'MessageFlow_1',
    );
    expect(flow?.getAttribute('messageRef')).toBe('Message_1');
  });

  it('ставит новое bpmn:message до BPMNDiagram, иначе XSD отклоняет файл', () => {
    const prepared = prepareForModeler(buildChoreographyDiagram());
    const doc = parse(prepared.xml);
    tasks(doc)[0]?.setAttribute(
      CHOREO_MESSAGES_ATTR,
      JSON.stringify([
        {
          flowId: 'MessageFlow_1',
          messageId: 'Message_new',
          name: 'Новое сообщение',
          kind: 'initiating',
        },
      ]),
    );

    const restored = parse(serializeChoreography(new XMLSerializer().serializeToString(doc)));
    const root = restored.documentElement;
    const children = [...root.children].map((child) => child.localName);
    expect(children.indexOf('message')).toBeLessThan(children.indexOf('BPMNDiagram'));
    const message = [...restored.getElementsByTagNameNS(BPMN_NS, 'message')].find(
      (node) => node.getAttribute('id') === 'Message_new',
    );
    expect(message?.getAttribute('name')).toBe('Новое сообщение');
  });

  it('синтезирует message flow для задачи без ссылки и не теряет её', () => {
    const prepared = prepareForModeler(buildChoreographyDiagram());
    const doc = parse(prepared.xml);
    const second = tasks(doc)[1];
    second?.removeAttribute('bs:message-flows');

    const restored = parse(serializeChoreography(new XMLSerializer().serializeToString(doc)));
    const task = [...restored.getElementsByTagNameNS(BPMN_NS, 'choreographyTask')][1];
    const refs = [...(task?.getElementsByTagNameNS(BPMN_NS, 'messageFlowRef') ?? [])];
    expect(refs).toHaveLength(1);
    const flowId = refs[0]?.textContent;
    const flow = [...restored.getElementsByTagNameNS(BPMN_NS, 'messageFlow')].find(
      (node) => node.getAttribute('id') === flowId,
    );
    expect(flow).not.toBeUndefined();
    // Сообщение уходит от инициатора второй задачи, а не от первого участника.
    expect(flow?.getAttribute('sourceRef')).toBe('Participant_2');
    expect(flow?.getAttribute('targetRef')).toBe('Participant_1');
  });

  it('сохраняет маркеры хореографии через bpmn-moddle, как это делает bpmn-js', async () => {
    const moddle = new BpmnModdle({ bs: bsModdle });
    const prepared = prepareForModeler(buildChoreographyDiagram());
    const { rootElement } = await moddle.fromXML(prepared.xml);

    const processElement = rootElement.rootElements.find(
      (element) => (element as { $type?: string }).$type === 'bpmn:Process',
    );
    const task = processElement?.flowElements.find(
      (element) => element.$attrs['bs:choreo'] === 'choreographyTask',
    );
    expect(task?.$attrs['bs:participants']).toContain('Покупатель');

    const { xml } = await moddle.toXML(rootElement, { format: true });
    expect(xml).toContain('bs:choreography="true"');
    expect(xml).toContain('bs:choreo="choreographyTask"');

    const restored = parse(serializeChoreography(xml));
    expect([...restored.getElementsByTagNameNS(BPMN_NS, 'choreographyTask')]).toHaveLength(2);
  });

  it('сохраняет подхореографию с вложенной задачей', () => {
    const source = buildChoreographyDiagram().replace(
      '</bpmn:choreography>',
      `  <bpmn:subChoreography id="Sub_1" name="Уточнение"
                             initiatingParticipantRef="Participant_1">
      <bpmn:participantRef>Participant_1</bpmn:participantRef>
      <bpmn:participantRef>Participant_2</bpmn:participantRef>
    </bpmn:subChoreography>
  </bpmn:choreography>`,
    );
    const restored = parse(serializeChoreography(prepareForModeler(source).xml));

    const sub = restored.getElementsByTagNameNS(BPMN_NS, 'subChoreography')[0];
    expect(sub?.getAttribute('id')).toBe('Sub_1');
    expect(
      [...(sub?.getElementsByTagNameNS(BPMN_NS, 'participantRef') ?? [])].map(
        (node) => node.textContent,
      ),
    ).toEqual(['Participant_1', 'Participant_2']);
  });

  it('определяет вид фигуры по businessObject', () => {
    expect(choreographyKind({ $attrs: { [CHOREO_ATTR]: 'choreographyTask' } })).toBe(
      'choreographyTask',
    );
    expect(choreographyKind({ $attrs: { [CHOREO_ATTR]: 'subChoreography' } })).toBe(
      'subChoreography',
    );
    expect(choreographyKind({ $attrs: {} })).toBeNull();
  });
});
