import { buildEmptyDiagram, escapeXml, TARGET_NAMESPACE } from './empty-diagram';

/** Что именно моделирует схема: процесс или обмен сообщениями участников. */
export type DiagramKind = 'process' | 'choreography';

export interface DiagramKindOption {
  id: DiagramKind;
  title: string;
  description: string;
}

export const DIAGRAM_KINDS: DiagramKindOption[] = [
  {
    id: 'process',
    title: 'Процесс',
    description: 'Последовательность задач, событий и шлюзов внутри организации',
  },
  {
    id: 'choreography',
    title: 'Хореография',
    description: 'Обмен сообщениями между участниками: у каждой задачи две дорожки',
  },
];

/**
 * Пустая хореография: только участники, без задач. Файл — настоящий
 * `bpmn:choreography`, поэтому открывается и вне BPMN Studio.
 */
export function buildEmptyChoreography(name = 'Новая хореография'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
                  id="Definitions_1"
                  targetNamespace="${TARGET_NAMESPACE}">
  <bpmn:choreography id="Choreography_1" name="${escapeXml(name)}">
    <bpmn:participant id="Participant_1" name="Участник 1" />
    <bpmn:participant id="Participant_2" name="Участник 2" />
  </bpmn:choreography>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Choreography_1" />
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

export function buildNewDiagram(kind: DiagramKind, name?: string): string {
  return kind === 'choreography'
    ? buildEmptyChoreography(name ?? 'Новая хореография')
    : buildEmptyDiagram(name ?? 'Новый процесс');
}

export function diagramKindTitle(kind: DiagramKind): string {
  return DIAGRAM_KINDS.find((item) => item.id === kind)?.title ?? kind;
}
