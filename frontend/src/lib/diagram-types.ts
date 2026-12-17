import { buildEmptyDiagram, escapeXml, TARGET_NAMESPACE } from './empty-diagram';
import { t } from './i18n';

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
    title: t('Процесс'),
    description: t('Последовательность задач, событий и шлюзов внутри организации'),
  },
  {
    id: 'choreography',
    title: t('Хореография'),
    description: t('Обмен сообщениями между участниками: у каждой задачи две дорожки'),
  },
];

/**
 * Пустая хореография: только участники, без задач. Файл — настоящий
 * `bpmn:choreography`, поэтому открывается и вне FLOC.
 */
export function buildEmptyChoreography(name = t('Новая хореография')): string {
  return t(
    '<?xml version="1.0" encoding="UTF-8"?>\n<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"\n                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"\n                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"\n                  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"\n                  id="Definitions_1"\n                  targetNamespace="{0}">\n  <bpmn:choreography id="Choreography_1" name="{1}">\n    <bpmn:participant id="Participant_1" name="Участник 1" />\n    <bpmn:participant id="Participant_2" name="Участник 2" />\n  </bpmn:choreography>\n  <bpmndi:BPMNDiagram id="BPMNDiagram_1">\n    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Choreography_1" />\n  </bpmndi:BPMNDiagram>\n</bpmn:definitions>',
    { 0: TARGET_NAMESPACE, 1: escapeXml(name) },
  );
}

export function buildNewDiagram(kind: DiagramKind, name?: string): string {
  return kind === 'choreography'
    ? buildEmptyChoreography(name ?? t('Новая хореография'))
    : buildEmptyDiagram(name ?? t('Новый процесс'));
}

export function diagramKindTitle(kind: DiagramKind): string {
  return DIAGRAM_KINDS.find((item) => item.id === kind)?.title ?? kind;
}
