// Хореография — отдельный класс элементов: у неё нет смены типа на задачу
// процесса. Меню ПКМ и палитра типов уже отфильтрованы в редакторе, но
// context pad bpmn-js показывает свои кнопки «заменить» и «добавить задачу
// процесса» — убираем их и добавляем создание следующего элемента хореографии.

import {
  CHOREO_ATTR,
  CHOREO_INITIATOR_ATTR,
  CHOREO_PARTICIPANTS_ATTR,
  choreographyKind,
  choreographyParticipants,
  readChoreographyParticipants,
  type ChoreographyElementKind,
} from './choreography';
import { t } from './i18n';

interface ContextPadLike {
  registerProvider: (provider: ChoreographyRestrictionsProvider) => void;
}

interface ContextPadEntries {
  [key: string]: unknown;
}

interface BusinessObjectLike {
  name?: string;
  $attrs?: Record<string, string>;
}

interface ElementLike {
  businessObject?: BusinessObjectLike;
}

interface CreatedShapeLike {
  businessObject: {
    name?: string;
    $attrs: Record<string, string>;
  };
}

interface ElementFactoryLike {
  createShape: (attrs: { type: string; isExpanded?: boolean }) => CreatedShapeLike;
}

interface AutoPlaceLike {
  append: (source: ElementLike, shape: CreatedShapeLike) => unknown;
}

interface CreateLike {
  start: (event: Event, shape: CreatedShapeLike, context?: { source?: ElementLike }) => void;
}

/** Обычную задачу/подпроцесс процесса в хореографии создавать нельзя. */
const PROCESS_APPEND_ENTRIES = [
  'append.append-task',
  'append.receive-task',
  'append.compensation-activity',
];

export class ChoreographyRestrictionsProvider {
  static $inject = ['contextPad', 'elementFactory', 'autoPlace', 'create'];

  private readonly elementFactory: ElementFactoryLike;
  private readonly autoPlace: AutoPlaceLike;
  private readonly create: CreateLike;

  constructor(
    contextPad: ContextPadLike,
    elementFactory: ElementFactoryLike,
    autoPlace: AutoPlaceLike,
    create: CreateLike,
  ) {
    this.elementFactory = elementFactory;
    this.autoPlace = autoPlace;
    this.create = create;
    contextPad.registerProvider(this);
  }

  getContextPadEntries(element: ElementLike): (entries: ContextPadEntries) => ContextPadEntries {
    return (entries) => {
      if (!choreographyKind(element.businessObject)) {
        return entries;
      }
      for (const key of PROCESS_APPEND_ENTRIES) {
        delete entries[key];
      }
      delete entries['replace'];
      return {
        ...entries,
        'append-choreography-task': this.appendEntry(
          element,
          'choreographyTask',
          'bpmn:Task',
          'bpmn-icon-task',
          t('Добавить задачу хореографии'),
          t('Задача хореографии'),
        ),
        'append-sub-choreography': this.appendEntry(
          element,
          'subChoreography',
          'bpmn:SubProcess',
          'bpmn-icon-subprocess-expanded',
          t('Добавить подхореографию'),
          t('Подхореография'),
        ),
      };
    };
  }

  private appendEntry(
    source: ElementLike,
    kind: ChoreographyElementKind,
    type: string,
    className: string,
    title: string,
    name: string,
  ) {
    const createShape = () => {
      const shape = this.elementFactory.createShape({
        type,
        ...(kind === 'subChoreography' ? { isExpanded: true } : {}),
      });
      const bo = shape.businessObject;
      // Новый элемент продолжает ту же пару участников, что и исходный:
      // иначе в хореографии оказалась бы задача без дорожек.
      const own = readChoreographyParticipants(source.businessObject);
      const participants = own.length >= 2 ? own : choreographyParticipants().slice(0, 2);
      bo.$attrs[CHOREO_ATTR] = kind;
      bo.$attrs[CHOREO_PARTICIPANTS_ATTR] = JSON.stringify(
        participants.map((participant) => ({ id: participant.id, name: participant.name })),
      );
      bo.$attrs[CHOREO_INITIATOR_ATTR] =
        source.businessObject?.$attrs?.[CHOREO_INITIATOR_ATTR] ?? participants[0]?.id ?? '';
      bo.name = name;
      return shape;
    };
    return {
      group: 'model',
      className,
      title,
      action: {
        dragstart: (event: Event) => this.create.start(event, createShape(), { source }),
        click: (_event: Event, element: ElementLike) =>
          this.autoPlace.append(element, createShape()),
      },
    };
  }
}

export const choreographyRestrictionsModule = {
  __init__: ['choreographyRestrictions'],
  choreographyRestrictions: ['type', ChoreographyRestrictionsProvider],
};
