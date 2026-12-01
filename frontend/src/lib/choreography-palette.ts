// Палитра хореографии: bpmn-js не знает `bpmn:ChoreographyTask`, поэтому
// создаём обычную задачу с маркером `bs:choreo`, а при сохранении она
// превращается в настоящий `bpmn:choreographyTask`.

import {
  CHOREO_ATTR,
  CHOREO_INITIATOR_ATTR,
  CHOREO_PARTICIPANTS_ATTR,
  choreographyParticipants,
  isChoreographyMode,
  type ChoreographyElementKind,
} from './choreography';

interface PaletteLike {
  registerProvider: (provider: ChoreographyPaletteProvider) => void;
}

interface CreateLike {
  start: (event: Event, shape: unknown) => void;
}

interface BusinessObjectLike {
  name?: string;
  $attrs: Record<string, string>;
}

interface ElementFactoryLike {
  createShape: (attrs: { type: string; isExpanded?: boolean }) => {
    businessObject: BusinessObjectLike;
  };
}

export interface PaletteEntry {
  group: string;
  title: string;
  imageUrl: string;
  action: {
    dragstart: (event: Event) => void;
    click: (event: Event, autoActivate: boolean) => void;
  };
}

const TASK_ICON =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
      '<rect x="1" y="3" width="14" height="10" rx="2" fill="none" stroke="#334155"/>' +
      '<path d="M1 6.5h14M1 9.5h14" stroke="#334155"/></svg>',
  );

const SUB_ICON =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
      '<rect x="1" y="2" width="14" height="12" rx="1" fill="none" stroke="#334155"/>' +
      '<rect x="5" y="6" width="6" height="4" rx="1" fill="none" stroke="#334155"/>' +
      '<path d="M8 10v4M6 12h4" stroke="#334155"/></svg>',
  );

export class ChoreographyPaletteProvider {
  static $inject = ['palette', 'create', 'elementFactory'];

  private readonly create: CreateLike;
  private readonly elementFactory: ElementFactoryLike;

  constructor(palette: PaletteLike, create: CreateLike, elementFactory: ElementFactoryLike) {
    this.create = create;
    this.elementFactory = elementFactory;
    palette.registerProvider(this);
  }

  getPaletteEntries(): Record<string, PaletteEntry> {
    const participants = choreographyParticipants();
    if (!isChoreographyMode() || participants.length < 2) {
      return {};
    }
    return {
      'create-choreography-task': this.entry({
        kind: 'choreographyTask',
        type: 'bpmn:Task',
        title: 'Задача хореографии',
        name: 'Задача хореографии',
        icon: TASK_ICON,
      }),
      'create-sub-choreography': this.entry({
        kind: 'subChoreography',
        type: 'bpmn:SubProcess',
        title: 'Подхореография',
        name: 'Подхореография',
        icon: SUB_ICON,
      }),
    };
  }

  private entry(options: {
    kind: ChoreographyElementKind;
    type: string;
    title: string;
    name: string;
    icon: string;
  }): PaletteEntry {
    const start = (event: Event) => {
      const shape = this.elementFactory.createShape({
        type: options.type,
        ...(options.kind === 'subChoreography' ? { isExpanded: true } : {}),
      });
      const bo = shape.businessObject;
      const participants = choreographyParticipants();
      bo.$attrs[CHOREO_ATTR] = options.kind;
      bo.$attrs[CHOREO_PARTICIPANTS_ATTR] = JSON.stringify(
        participants.slice(0, 2).map((participant) => ({
          id: participant.id,
          name: participant.name,
        })),
      );
      bo.$attrs[CHOREO_INITIATOR_ATTR] = participants[0]?.id ?? '';
      bo.name = options.name;
      this.create.start(event, shape);
    };
    return {
      group: 'choreography',
      title: options.title,
      imageUrl: options.icon,
      action: { dragstart: start, click: start },
    };
  }
}

export const choreographyModule = {
  __init__: ['choreographyPalette'],
  choreographyPalette: ['type', ChoreographyPaletteProvider],
};
