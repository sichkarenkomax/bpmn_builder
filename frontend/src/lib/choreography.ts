import { t } from './i18n'; // Хореография в bpmn-js: библиотека не умеет рисовать `bpmn:Choreography` как
// корень плоскости, поэтому перед импортом документ переводится в обычный
// процесс с маркерами `bs:choreo`, а при сохранении собирается обратно в
// настоящий `bpmn:choreography` с участниками и message flow.
// Маркеры живут в `bs:*` — они не ломают XSD и не мешают Camunda Modeler
// открыть сохранённый файл, потому что в файл не попадают.

const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const BS_NS = 'https://bpmn-studio.dev/schema/1.0';

export const CHOREO_ATTR = 'bs:choreo';
export const CHOREO_PARTICIPANTS_ATTR = 'bs:participants';
export const CHOREO_INITIATOR_ATTR = 'bs:initiating';
export const CHOREO_MESSAGE_FLOWS_ATTR = 'bs:message-flows';
export const CHOREO_DIAGRAM_ATTR = 'bs:choreography';
export const CHOREO_REGISTRY_ATTR = 'bs:choreography-participants';
export const CHOREO_MESSAGE_REGISTRY_ATTR = 'bs:choreography-message-flows';
export const CHOREO_MESSAGES_ATTR = 'bs:messages';
export const CHOREO_MESSAGE_ROOT_REGISTRY_ATTR = 'bs:choreography-messages';

export type ChoreographyElementKind = 'choreographyTask' | 'subChoreography';

export interface ChoreographyParticipant {
  id: string;
  name: string;
}

export interface ChoreographyMessageFlow {
  id: string;
  sourceRef: string;
  targetRef: string;
  name?: string;
  messageRef?: string;
}

/** Сообщение, привязанное к задаче хореографии: запрос или ответ. */
export interface ChoreographyMessage {
  flowId: string;
  messageId: string;
  name: string;
  kind: 'initiating' | 'response';
}

export interface ChoreographyMessageRoot {
  id: string;
  name: string;
}

export interface ChoreographyPreparation {
  xml: string;
  choreography: boolean;
}

interface CarrierLike {
  $attrs?: Record<string, string>;
}

/** Участники, доступные палитре в текущем документе хореографии. */
let currentParticipants: ChoreographyParticipant[] = [];
let choreographyMode = false;

export function setChoreographyContext(
  active: boolean,
  participants: ChoreographyParticipant[] = [],
): void {
  choreographyMode = active;
  currentParticipants = participants;
}

export function isChoreographyMode(): boolean {
  return choreographyMode;
}

export function choreographyParticipants(): ChoreographyParticipant[] {
  return currentParticipants;
}

/** Готовит XML к импорту в bpmn-js; обычный процесс возвращается как есть. */
export function prepareForModeler(xml: string): ChoreographyPreparation {
  const doc = parseXml(xml);
  const definitions = doc?.documentElement;
  if (!doc || !definitions) {
    return { xml, choreography: false };
  }
  const choreography = directChild(definitions, 'choreography');
  if (!choreography) {
    return { xml, choreography: false };
  }

  const participants = choreographyParticipantsFrom(choreography);
  const names = new Map(participants.map((participant) => [participant.id, participant.name]));
  const participantIds = new Set(participants.map((participant) => participant.id));
  const messageFlows: ChoreographyMessageFlow[] = [];
  const allFlows = new Map<string, ChoreographyMessageFlow>();
  for (const child of choreographyChildrenByLocal(choreography, 'messageFlow')) {
    const flow = readFlowElement(child);
    if (flow) {
      allFlows.set(flow.id, flow);
    }
  }
  const messageRoots = choreographyMessageRoots(definitions);
  const messageNames = new Map(messageRoots.map((message) => [message.id, message.name]));

  const processEl = doc.createElementNS(BPMN_NS, 'bpmn:process');
  const choreographyId = choreography.getAttribute('id') || 'Choreography_1';
  processEl.setAttribute('id', choreographyId);
  const name = choreography.getAttribute('name');
  if (name) {
    processEl.setAttribute('name', name);
  }
  processEl.setAttribute('isExecutable', 'false');

  for (const child of [...choreography.children]) {
    if (
      child.localName === 'messageFlow' &&
      participantIds.has(child.getAttribute('sourceRef') ?? '') &&
      participantIds.has(child.getAttribute('targetRef') ?? '')
    ) {
      // Поток между участниками не связывает фигуры процесса: bpmn-js потерял
      // бы его концы. Храним его в атрибутах документа и возвращаем при записи.
      messageFlows.push({
        id: child.getAttribute('id') ?? '',
        sourceRef: child.getAttribute('sourceRef') ?? '',
        targetRef: child.getAttribute('targetRef') ?? '',
        ...(child.getAttribute('name') ? { name: child.getAttribute('name') ?? '' } : {}),
      });
      continue;
    }
    const converted = convertChoreographyChild(doc, child, names, allFlows, messageNames);
    if (converted) {
      processEl.appendChild(converted);
    }
  }

  definitions.replaceChild(processEl, choreography);
  definitions.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:bs', BS_NS);
  definitions.setAttribute(CHOREO_DIAGRAM_ATTR, 'true');
  definitions.setAttribute(CHOREO_REGISTRY_ATTR, JSON.stringify(participants));
  definitions.setAttribute(CHOREO_MESSAGE_REGISTRY_ATTR, JSON.stringify(messageFlows));
  definitions.setAttribute(CHOREO_MESSAGE_ROOT_REGISTRY_ATTR, JSON.stringify(messageRoots));
  updatePlane(doc, choreographyId);

  setChoreographyContext(true, participants);
  return { xml: new XMLSerializer().serializeToString(doc), choreography: true };
}

/** Собирает из модели bpmn-js настоящий XML хореографии. */
export function serializeChoreography(xml: string): string {
  const doc = parseXml(xml);
  const definitions = doc?.documentElement;
  if (!doc || !definitions || !isChoreographyDefinitions(definitions)) {
    return xml;
  }
  const processEl = directChild(definitions, 'process');
  if (!processEl) {
    return xml;
  }

  const participants = readRegistry(definitions) ?? participantsFromTasks(processEl);
  const choreographyId = processEl.getAttribute('id') || 'Choreography_1';
  const choreography = doc.createElementNS(BPMN_NS, 'bpmn:choreography');
  choreography.setAttribute('id', choreographyId);
  const name = processEl.getAttribute('name');
  if (name) {
    choreography.setAttribute('name', name);
  }
  for (const participant of participants) {
    const element = doc.createElementNS(BPMN_NS, 'bpmn:participant');
    element.setAttribute('id', participant.id);
    if (participant.name) {
      element.setAttribute('name', participant.name);
    }
    choreography.appendChild(element);
  }

  // Сообщения, которых нет в модели, синтезируем: по XSD у задачи хореографии
  // должен быть хотя бы один messageFlowRef.
  const state: SerializeState = {
    participants,
    flows: new Map(readMessageRegistry(definitions).map((flow) => [flow.id, flow])),
    messages: new Map(readMessageRootRegistry(definitions).map((message) => [message.id, message])),
  };

  const activities: Element[] = [];
  const trailing: Element[] = [];
  for (const child of [...processEl.children]) {
    const kind = child.getAttribute(CHOREO_ATTR);
    if (child.localName === 'sequenceFlow' && kind === 'messageFlow') {
      const converted = renameFlow(doc, child, 'bpmn:messageFlow');
      const id = converted.getAttribute('id');
      if (id && !state.flows.has(id)) {
        state.flows.set(id, readFlowElement(converted) ?? { id, sourceRef: '', targetRef: '' });
      }
    } else if (isChoreographyActivity(child)) {
      activities.push(convertActivityBack(doc, child, state));
    } else {
      trailing.push(doc.importNode(child, true));
    }
  }
  for (const flow of state.flows.values()) {
    const element = doc.createElementNS(BPMN_NS, 'bpmn:messageFlow');
    element.setAttribute('id', flow.id);
    element.setAttribute('sourceRef', flow.sourceRef);
    element.setAttribute('targetRef', flow.targetRef);
    if (flow.name) {
      element.setAttribute('name', flow.name);
    }
    if (flow.messageRef) {
      element.setAttribute('messageRef', flow.messageRef);
    }
    choreography.appendChild(element);
  }
  for (const message of state.messages.values()) {
    if (!message.id) {
      continue;
    }
    const existing = [...definitions.children].find(
      (child) => child.localName === 'message' && child.getAttribute('id') === message.id,
    );
    const element = existing ?? doc.createElementNS(BPMN_NS, 'bpmn:message');
    element.setAttribute('id', message.id);
    if (message.name) {
      element.setAttribute('name', message.name);
    } else {
      element.removeAttribute('name');
    }
    if (!existing) {
      // rootElement должны идти до BPMNDiagram: иначе XSD отклоняет файл.
      const firstDiagram = [...definitions.children].find(
        (child) => child.localName === 'BPMNDiagram',
      );
      definitions.insertBefore(element, firstDiagram ?? null);
    }
  }
  for (const activity of activities) {
    choreography.appendChild(activity);
  }
  for (const element of trailing) {
    choreography.appendChild(element);
  }

  definitions.replaceChild(choreography, processEl);
  definitions.removeAttribute(CHOREO_DIAGRAM_ATTR);
  definitions.removeAttribute(CHOREO_REGISTRY_ATTR);
  definitions.removeAttribute(CHOREO_MESSAGE_REGISTRY_ATTR);
  definitions.removeAttribute(CHOREO_MESSAGE_ROOT_REGISTRY_ATTR);
  updatePlane(doc, choreographyId);

  return new XMLSerializer().serializeToString(doc);
}

/** Какая хореографическая сущность скрыта за фигурой bpmn-js. */
export function choreographyKind(carrier: CarrierLike | undefined): ChoreographyElementKind | null {
  const raw = carrier?.$attrs?.[CHOREO_ATTR];
  return raw === 'choreographyTask' || raw === 'subChoreography' ? raw : null;
}

export function readChoreographyParticipants(
  carrier: CarrierLike | undefined,
): ChoreographyParticipant[] {
  const raw = carrier?.$attrs?.[CHOREO_PARTICIPANTS_ATTR];
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is ChoreographyParticipant =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as ChoreographyParticipant).id === 'string',
    );
  } catch {
    return [];
  }
}

export function readChoreographyMessages(carrier: CarrierLike | undefined): ChoreographyMessage[] {
  const raw = carrier?.$attrs?.[CHOREO_MESSAGES_ATTR];
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is ChoreographyMessage =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as ChoreographyMessage).flowId === 'string' &&
        ((item as ChoreographyMessage).kind === 'initiating' ||
          (item as ChoreographyMessage).kind === 'response'),
    );
  } catch {
    return [];
  }
}

export function readChoreographyParticipantRegistry(
  carrier: CarrierLike | undefined,
): ChoreographyParticipant[] {
  const raw = carrier?.$attrs?.[CHOREO_REGISTRY_ATTR];
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChoreographyParticipant[]) : [];
  } catch {
    return [];
  }
}

export function isChoreographyXml(xml: string): boolean {
  return /<bpmn:choreography[\s>]/.test(xml) || /<choreography[\s>]/.test(xml);
}

function isChoreographyDefinitions(definitions: Element): boolean {
  if (definitions.getAttribute(CHOREO_DIAGRAM_ATTR) === 'true') {
    return true;
  }
  // Маркер на definitions может не пережить чужой редактор: тогда смотрим
  // на сами фигуры хореографии.
  return [...definitions.getElementsByTagName('*')].some((element) =>
    element.hasAttribute(CHOREO_ATTR),
  );
}

interface SerializeState {
  participants: ChoreographyParticipant[];
  flows: Map<string, ChoreographyMessageFlow>;
  messages: Map<string, ChoreographyMessageRoot>;
}

function convertChoreographyChild(
  doc: Document,
  child: Element,
  names: Map<string, string>,
  flows: Map<string, ChoreographyMessageFlow>,
  messageNames: Map<string, string>,
): Element | null {
  const local = child.localName;
  if (local === 'participant') {
    return null;
  }
  if (local === 'messageFlow') {
    return renameFlow(doc, child, 'bpmn:sequenceFlow', 'messageFlow');
  }
  if (local === 'choreographyTask') {
    return convertActivityToModeler(
      doc,
      child,
      'bpmn:task',
      'choreographyTask',
      names,
      flows,
      messageNames,
    );
  }
  if (local === 'subChoreography') {
    return convertActivityToModeler(
      doc,
      child,
      'bpmn:subProcess',
      'subChoreography',
      names,
      flows,
      messageNames,
    );
  }
  return doc.importNode(child, true);
}

function convertActivityToModeler(
  doc: Document,
  source: Element,
  tag: string,
  kind: ChoreographyElementKind,
  names: Map<string, string>,
  flows: Map<string, ChoreographyMessageFlow>,
  messageNames: Map<string, string>,
): Element {
  const element = doc.createElementNS(BPMN_NS, tag);
  copyIdentity(source, element);
  element.setAttribute(CHOREO_ATTR, kind);

  const refs = [...source.children]
    .filter((child) => child.localName === 'participantRef')
    .map((child) => child.textContent?.trim() ?? '')
    .filter(Boolean);
  element.setAttribute(
    CHOREO_PARTICIPANTS_ATTR,
    JSON.stringify(refs.map((id) => ({ id, name: names.get(id) ?? id }))),
  );
  const initiator = source.getAttribute('initiatingParticipantRef');
  if (initiator) {
    element.setAttribute(CHOREO_INITIATOR_ATTR, initiator);
  }
  const messageFlowRefs = [...source.children]
    .filter((child) => child.localName === 'messageFlowRef')
    .map((child) => child.textContent?.trim() ?? '')
    .filter(Boolean);
  if (messageFlowRefs.length > 0) {
    element.setAttribute(CHOREO_MESSAGE_FLOWS_ATTR, messageFlowRefs.join(','));
  }
  if (kind === 'choreographyTask' && messageFlowRefs.length > 0) {
    const messages = messageFlowRefs.map((flowId, index): ChoreographyMessage => {
      const flow = flows.get(flowId);
      const messageId = flow?.messageRef ?? '';
      const fallbackKind: ChoreographyMessage['kind'] = index === 0 ? 'initiating' : 'response';
      const flowKind: ChoreographyMessage['kind'] =
        flow && initiator
          ? flow.sourceRef === initiator
            ? 'initiating'
            : flow.targetRef === initiator
              ? 'response'
              : fallbackKind
          : fallbackKind;
      return {
        flowId,
        messageId,
        name: messageId ? (messageNames.get(messageId) ?? flow?.name ?? '') : (flow?.name ?? ''),
        kind: flowKind,
      };
    });
    element.setAttribute(CHOREO_MESSAGES_ATTR, JSON.stringify(messages));
  }

  if (kind === 'subChoreography') {
    for (const child of [...source.children]) {
      const converted = convertChoreographyChild(doc, child, names, flows, messageNames);
      if (converted) {
        element.appendChild(converted);
      }
    }
  }
  return element;
}

function convertActivityBack(doc: Document, source: Element, state: SerializeState): Element {
  const participants = state.participants;
  const kind = source.getAttribute(CHOREO_ATTR);
  const tag = kind === 'subChoreography' ? 'bpmn:subChoreography' : 'bpmn:choreographyTask';
  const element = doc.createElementNS(BPMN_NS, tag);
  copyIdentity(source, element);

  const own = readParticipantsAttr(source);
  const refs = own.length >= 2 ? own : participants;
  const fallback = participants[0]?.id ?? refs[0]?.id ?? '';
  const initiator = source.getAttribute(CHOREO_INITIATOR_ATTR) || refs[0]?.id || fallback;
  if (initiator) {
    element.setAttribute('initiatingParticipantRef', initiator);
  }
  for (const participant of refs) {
    const ref = doc.createElementNS(BPMN_NS, 'bpmn:participantRef');
    ref.textContent = participant.id;
    element.appendChild(ref);
  }

  if (tag === 'bpmn:choreographyTask') {
    const taskId = source.getAttribute('id') || 'ChoreographyTask_1';
    const receiver = refs.find((participant) => participant.id !== initiator)?.id ?? initiator;
    const messages = readMessagesAttr(source);
    let flowRefs: string[];

    if (messages.length > 0) {
      flowRefs = messages.map((message, index) => {
        const flowId = message.flowId || `${taskId}_MessageFlow_${index + 1}`;
        const existing = state.flows.get(flowId);
        const flow: ChoreographyMessageFlow = existing ?? {
          id: flowId,
          sourceRef: '',
          targetRef: '',
        };
        // Инициатор мог измениться: направление потока всегда следует за ролью
        // сообщения, иначе запрос уйдёт не от того участника.
        flow.sourceRef = message.kind === 'response' ? receiver : initiator;
        flow.targetRef = message.kind === 'response' ? initiator : receiver;
        if (!existing) {
          state.flows.set(flowId, flow);
        }
        if (message.name.trim() || message.messageId) {
          const messageId = message.messageId || `Message_${flowId}`;
          flow.messageRef = messageId;
          state.messages.set(messageId, { id: messageId, name: message.name });
        }
        return flowId;
      });
    } else {
      flowRefs = (source.getAttribute(CHOREO_MESSAGE_FLOWS_ATTR) ?? '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      if (flowRefs.length === 0) {
        flowRefs = [`${taskId}_MessageFlow_1`];
      }
      for (const [index, flowId] of flowRefs.entries()) {
        if (!state.flows.has(flowId)) {
          state.flows.set(flowId, {
            id: flowId,
            sourceRef: initiator,
            targetRef: receiver,
            ...(index === 0 ? {} : { name: t('Ответ') }),
          });
        }
      }
    }
    for (const flowId of flowRefs) {
      const ref = doc.createElementNS(BPMN_NS, 'bpmn:messageFlowRef');
      ref.textContent = flowId;
      element.appendChild(ref);
    }
  } else {
    for (const child of [...source.children]) {
      const local = child.localName;
      if (local === 'sequenceFlow' || local === 'task') {
        const converted =
          local === 'task' && child.getAttribute(CHOREO_ATTR) === 'choreographyTask'
            ? convertActivityBack(doc, child, state)
            : doc.importNode(child, true);
        element.appendChild(converted);
      } else if (isChoreographyActivity(child)) {
        element.appendChild(convertActivityBack(doc, child, state));
      }
    }
  }
  return element;
}

function isChoreographyActivity(element: Element): boolean {
  const kind = element.getAttribute(CHOREO_ATTR);
  return (
    (element.localName === 'task' && kind === 'choreographyTask') ||
    (element.localName === 'subProcess' && kind === 'subChoreography')
  );
}

function renameFlow(doc: Document, source: Element, tag: string, kind?: string): Element {
  const element = doc.createElementNS(BPMN_NS, tag);
  copyIdentity(source, element);
  for (const attribute of ['sourceRef', 'targetRef']) {
    const value = source.getAttribute(attribute);
    if (value) {
      element.setAttribute(attribute, value);
    }
  }
  if (kind) {
    element.setAttribute(CHOREO_ATTR, kind);
  }
  return element;
}

function copyIdentity(source: Element, target: Element): void {
  for (const attribute of ['id', 'name']) {
    const value = source.getAttribute(attribute);
    if (value) {
      target.setAttribute(attribute, value);
    }
  }
}

function readMessagesAttr(element: Element): ChoreographyMessage[] {
  const raw = element.getAttribute(CHOREO_MESSAGES_ATTR);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChoreographyMessage[]) : [];
  } catch {
    return [];
  }
}

function readFlowElement(element: Element): ChoreographyMessageFlow | null {
  const id = element.getAttribute('id');
  if (!id) {
    return null;
  }
  return {
    id,
    sourceRef: element.getAttribute('sourceRef') ?? '',
    targetRef: element.getAttribute('targetRef') ?? '',
    ...(element.getAttribute('name') ? { name: element.getAttribute('name') ?? '' } : {}),
    ...(element.getAttribute('messageRef')
      ? { messageRef: element.getAttribute('messageRef') ?? '' }
      : {}),
  };
}

function choreographyChildrenByLocal(parent: Element, localName: string): Element[] {
  return [...parent.children].filter((child) => child.localName === localName);
}

function choreographyMessageRoots(definitions: Element): ChoreographyMessageRoot[] {
  return choreographyChildrenByLocal(definitions, 'message').map((message) => ({
    id: message.getAttribute('id') ?? '',
    name: message.getAttribute('name') ?? '',
  }));
}

function readMessageRootRegistry(definitions: Element): ChoreographyMessageRoot[] {
  const raw = definitions.getAttribute(CHOREO_MESSAGE_ROOT_REGISTRY_ATTR);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChoreographyMessageRoot[]) : [];
  } catch {
    return [];
  }
}

function readParticipantsAttr(element: Element): ChoreographyParticipant[] {
  const raw = element.getAttribute(CHOREO_PARTICIPANTS_ATTR);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChoreographyParticipant[]) : [];
  } catch {
    return [];
  }
}

function choreographyParticipantsFrom(choreography: Element): ChoreographyParticipant[] {
  return [...choreography.children]
    .filter((child) => child.localName === 'participant')
    .map((child) => ({
      id: child.getAttribute('id') || 'Participant_1',
      name: child.getAttribute('name') || child.getAttribute('id') || t('Участник'),
    }));
}

function readRegistry(definitions: Element): ChoreographyParticipant[] | null {
  const raw = definitions.getAttribute(CHOREO_REGISTRY_ATTR);
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChoreographyParticipant[]) : null;
  } catch {
    return null;
  }
}

function readMessageRegistry(definitions: Element): ChoreographyMessageFlow[] {
  const raw = definitions.getAttribute(CHOREO_MESSAGE_REGISTRY_ATTR);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChoreographyMessageFlow[]) : [];
  } catch {
    return [];
  }
}

function participantsFromTasks(processEl: Element): ChoreographyParticipant[] {
  for (const child of processEl.children) {
    const parsed = readParticipantsAttr(child);
    if (parsed.length > 0) {
      return parsed;
    }
  }
  return [];
}

function updatePlane(doc: Document, elementRef: string): void {
  for (const plane of doc.getElementsByTagNameNS(
    'http://www.omg.org/spec/BPMN/20100524/DI',
    'BPMNPlane',
  )) {
    plane.setAttribute('bpmnElement', elementRef);
  }
}

function directChild(parent: Element, localName: string): Element | null {
  return (
    [...parent.children].find(
      (child) => child.localName === localName && child.namespaceURI === BPMN_NS,
    ) ?? null
  );
}

function parseXml(xml: string): Document | null {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    return null;
  }
  return doc;
}
