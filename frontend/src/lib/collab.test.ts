import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import {
  COLLAB_FRAGMENT,
  collabSocketUrl,
  fragmentToXml,
  seedFragment,
  syncFragment,
} from './collab';

const BPMN = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn-studio.dev/schema">
  <bpmn:process id="Process_1" name="Продажи" isExecutable="false">
    <bpmn:startEvent id="StartEvent_1" name="Старт"/>
    <bpmn:task id="Task_1" name="Согласовать"/>
  </bpmn:process>
</bpmn:definitions>`;

function fresh(): { doc: Y.Doc; fragment: Y.XmlFragment } {
  const doc = new Y.Doc();
  return { doc, fragment: doc.get(COLLAB_FRAGMENT, Y.XmlFragment) };
}

function seeded() {
  const state = fresh();
  expect(seedFragment(state.fragment, BPMN)).toBe(true);
  return state;
}

function xmlOf(fragment: Y.XmlFragment): string {
  const xml = fragmentToXml(fragment);
  expect(xml).not.toBeNull();
  return xml ?? '';
}

describe('seedFragment', () => {
  it('переносит узлы, атрибуты и текст без отступов', () => {
    const { fragment } = seeded();
    const xml = xmlOf(fragment);
    expect(xml).toContain('<bpmn:task id="Task_1" name="Согласовать"/>');
    expect(xml).toContain('targetNamespace="http://bpmn-studio.dev/schema"');
    expect(xml).not.toContain('  <bpmn:process');
  });

  it('отклоняет битый XML и не портит документ', () => {
    const { fragment } = seeded();
    const before = xmlOf(fragment);
    expect(seedFragment(fragment, '<broken')).toBe(false);
    expect(xmlOf(fragment)).toBe(before);
  });
});

describe('syncFragment', () => {
  it('меняет атрибут и текст, не дублируя узлы', () => {
    const { fragment } = seeded();
    syncFragment(
      fragment,
      BPMN.replace('name="Согласовать"', 'name="Утвердить"').replace(
        'name="Старт"',
        'name="Начало"',
      ),
    );
    const xml = xmlOf(fragment);
    expect(xml).toContain('name="Утвердить"');
    expect(xml).toContain('name="Начало"');
    expect(xml.match(/bpmn:task/g)).toHaveLength(1);
  });

  it('добавляет и удаляет элементы', () => {
    const { fragment } = seeded();
    syncFragment(
      fragment,
      BPMN.replace(
        '<bpmn:task id="Task_1" name="Согласовать"/>',
        '<bpmn:endEvent id="EndEvent_1" name="Готово"/>',
      ),
    );
    const xml = xmlOf(fragment);
    expect(xml).toContain('id="EndEvent_1"');
    expect(xml).not.toContain('Task_1');
  });

  it('не теряет XML-комментарии при правке схемы', () => {
    const withComments = BPMN.replace(
      '  <bpmn:process',
      '  <!-- процесс продаж -->\n  <bpmn:process',
    ).replace('  </bpmn:process>', '    <!-- конец процесса -->\n  </bpmn:process>');
    const { fragment } = fresh();
    expect(seedFragment(fragment, withComments)).toBe(true);
    expect(xmlOf(fragment)).toContain('<!-- процесс продаж -->');
    expect(xmlOf(fragment)).toContain('<!-- конец процесса -->');

    syncFragment(fragment, BPMN.replace('name="Согласовать"', 'name="Утвердить"'));
    const xml = xmlOf(fragment);
    expect(xml).toContain('name="Утвердить"');
    expect(xml).toContain('<!-- процесс продаж -->');
    expect(xml).toContain('<!-- конец процесса -->');
    expect(xml.match(/процесс продаж/g)).toHaveLength(1);
  });

  it('сохраняет нетекстовые атрибуты и вложенные узлы', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:bs="http://bpmn-studio.dev/schema" id="D">
  <bpmn:process id="P">
    <bpmn:task id="T" camunda:assignee="anna" bs:type="string">
      <bpmn:documentation>Черновик</bpmn:documentation>
    </bpmn:task>
  </bpmn:process>
</bpmn:definitions>`;
    const { fragment } = fresh();
    seedFragment(fragment, xml);
    syncFragment(fragment, xml.replace('Черновик', 'Финал'));
    const result = xmlOf(fragment);
    expect(result).toContain('camunda:assignee="anna"');
    expect(result).toContain('bs:type="string"');
    expect(result).toContain('<bpmn:documentation>Финал</bpmn:documentation>');
  });
});

describe('concurrent edits', () => {
  it('сливает правки разных элементов из двух офлайн-документов', () => {
    const a = seeded();
    const b = fresh();
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));

    syncFragment(a.fragment, BPMN.replace('name="Продажи"', 'name="Закупки"'));
    syncFragment(
      b.fragment,
      BPMN.replace(
        '<bpmn:task id="Task_1" name="Согласовать"/>',
        '<bpmn:task id="Task_1" name="Согласовать"/><bpmn:task id="Task_2" name="Оплатить"/>',
      ),
    );

    Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc));
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));

    for (const side of [a, b]) {
      const xml = xmlOf(side.fragment);
      expect(xml).toContain('name="Закупки"');
      expect(xml).toContain('id="Task_2"');
      expect(xml.match(/id="Task_1"/g)).toHaveLength(1);
    }
  });
});

describe('collabSocketUrl', () => {
  it('строит адрес с префиксом API и комнатой', () => {
    expect(collabSocketUrl('d1', '/api/v1', { protocol: 'http:', host: 'localhost:5173' })).toBe(
      'ws://localhost:5173/api/v1/diagrams/d1/collab',
    );
  });

  it('переходит на wss за HTTPS и учитывает абсолютный адрес API', () => {
    expect(
      collabSocketUrl('d1', 'https://api.example.com/api/v1', {
        protocol: 'http:',
        host: 'localhost:5173',
      }),
    ).toBe('wss://api.example.com/api/v1/diagrams/d1/collab');
  });
});
