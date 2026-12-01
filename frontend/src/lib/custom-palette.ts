import { isChoreographyMode } from './choreography';
import {
  CUSTOM_TYPE_ATTR,
  customPaletteGroup,
  customTypeIconUrl,
  loadCustomTypes,
  type CustomType,
} from './custom-types';

interface PaletteLike {
  registerProvider: (provider: CustomPaletteProvider) => void;
}

interface CreateLike {
  start: (event: Event, shape: unknown) => void;
}

interface ElementFactoryLike {
  createShape: (attrs: { type: string }) => {
    businessObject: {
      name?: string;
      $attrs: Record<string, string>;
      extensionElements?: unknown;
    };
  };
}

interface ModdleLike {
  create: (type: string, attrs: Record<string, unknown>) => unknown;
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

/**
 * Добавляет пользовательские типы в штатную палитру bpmn-js. Каждый тип —
 * обычный BPMN-узел, поэтому Camunda Modeler открывает его без расширения;
 * принадлежность к своему типу хранится в `bs:custom-type`.
 */
export class CustomPaletteProvider {
  static $inject = ['palette', 'create', 'elementFactory', 'moddle'];

  private readonly create: CreateLike;
  private readonly elementFactory: ElementFactoryLike;
  private readonly moddle: ModdleLike;

  constructor(
    palette: PaletteLike,
    create: CreateLike,
    elementFactory: ElementFactoryLike,
    moddle: ModdleLike,
  ) {
    this.create = create;
    this.elementFactory = elementFactory;
    this.moddle = moddle;
    palette.registerProvider(this);
  }

  getPaletteEntries(): Record<string, PaletteEntry> {
    const entries: Record<string, PaletteEntry> = {};
    // В хореографии свои типы задач процесса не применяются.
    if (isChoreographyMode()) {
      return entries;
    }
    for (const type of loadCustomTypes()) {
      entries[`create-custom-${type.id}`] = this.entryFor(type);
    }
    return entries;
  }

  private entryFor(type: CustomType): PaletteEntry {
    const start = (event: Event) => {
      const shape = this.elementFactory.createShape({ type: type.baseType });
      const bo = shape.businessObject;
      // `$attrs` в bpmn-moddle — объект только для чтения: менять можно
      // содержимое, но не само свойство.
      bo.$attrs[CUSTOM_TYPE_ATTR] = type.id;
      const name = type.template.name || type.name;
      if (name) {
        bo.name = name;
      }
      if (type.template.properties.length > 0) {
        const values = type.template.properties.map((property) =>
          this.moddle.create('camunda:Property', {
            name: property.name,
            value: property.value,
          }),
        );
        bo.extensionElements = this.moddle.create('bpmn:ExtensionElements', {
          values: [
            this.moddle.create('camunda:Properties', {
              values,
            }),
          ],
        });
      }
      this.create.start(event, shape);
    };
    return {
      group: customPaletteGroup(type.category),
      title: type.name,
      imageUrl: customTypeIconUrl(type.icon),
      action: {
        dragstart: start,
        click: start,
      },
    };
  }
}

export const customTypesModule = {
  __init__: ['customPalette'],
  customPalette: ['type', CustomPaletteProvider],
};
