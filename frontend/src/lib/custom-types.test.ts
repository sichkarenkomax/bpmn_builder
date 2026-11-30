import { beforeEach, describe, expect, it } from 'vitest';

import {
  CUSTOM_TYPE_ATTR,
  createCustomType,
  customPaletteGroup,
  customTypeById,
  customTypeIconUrl,
  loadCustomTypes,
  nextCustomTypeId,
  normalizeCustomTypes,
  parseCustomTypeSet,
  readCustomTypeId,
  saveCustomTypes,
  serializeCustomTypeSet,
  type CustomType,
} from './custom-types';
import { CustomPaletteProvider } from './custom-palette';

const TYPE: CustomType = {
  id: 'approval',
  name: 'Согласование',
  category: 'Свои элементы',
  baseType: 'bpmn:UserTask',
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>',
  template: {
    name: 'Согласовать',
    properties: [{ name: 'sla', value: '4h' }],
  },
};

describe('свои элементы (1.6.2)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('пропускает кривые типы и сохраняет корректные', () => {
    const result = normalizeCustomTypes([
      TYPE,
      { ...TYPE, id: 'Bad Id', name: 'Кривой id' },
      { ...TYPE, id: 'other', baseType: 'bpmn:Unknown' },
      { ...TYPE, id: 'approval', name: 'Дубль' },
      { ...TYPE, id: 'no-name', name: '   ' },
    ]);

    expect(result.types).toEqual([TYPE]);
    expect(result.warnings).toHaveLength(4);
  });

  it('достраивает шаблон и отбрасывает небезопасную иконку', () => {
    const result = normalizeCustomTypes([
      {
        id: 'short',
        name: 'Короткий',
        baseType: 'bpmn:Task',
        icon: '<script>alert(1)</script>',
        template: { properties: [{ name: ' owner ', value: ' ops ' }, { name: '' }] },
      },
    ]);

    expect(result.types[0]).toMatchObject({
      category: 'Свои элементы',
      icon: '',
      template: { name: 'Короткий', properties: [{ name: 'owner', value: 'ops' }] },
    });
  });

  it('читает старый формат-массив и версионированный набор', () => {
    expect(parseCustomTypeSet(JSON.stringify([TYPE])).types).toEqual([TYPE]);
    expect(parseCustomTypeSet(serializeCustomTypeSet([TYPE])).types).toEqual([TYPE]);
    expect(parseCustomTypeSet('{').warnings[0]).toContain('JSON');
    expect(parseCustomTypeSet('{"types":{}}').warnings[0]).toContain('types');
  });

  it('переживает сохранение и reload, не теряя шаблон', () => {
    saveCustomTypes([TYPE]);

    expect(loadCustomTypes()).toEqual([TYPE]);
    expect(JSON.parse(window.localStorage.getItem('bpmn-studio.custom-types') ?? '')).toMatchObject(
      {
        version: 1,
        types: [{ id: 'approval' }],
      },
    );
  });

  it('выдаёт уникальные id и находит тип по id', () => {
    expect(nextCustomTypeId([])).toBe('custom-type');
    expect(nextCustomTypeId([createCustomType([])])).toBe('custom-type-2');
    expect(customTypeById([TYPE], 'approval')?.name).toBe('Согласование');
    expect(customTypeById([TYPE], 'missing')).toBeUndefined();
  });

  it('читает bs:custom-type из $attrs и строит группы палитры', () => {
    expect(readCustomTypeId({ $attrs: { [CUSTOM_TYPE_ATTR]: 'approval' } })).toBe('approval');
    expect(readCustomTypeId({ $attrs: {} })).toBe('');
    expect(customPaletteGroup('Свои элементы')).toBe('custom-свои-элементы');
    expect(customPaletteGroup('***')).toBe('custom-other');
  });

  it('подставляет стандартную иконку и кодирует SVG в data-URL', () => {
    const url = customTypeIconUrl('');
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(url.split(',')[1] ?? '')).toContain('<svg');
    expect(customTypeIconUrl(TYPE.icon)).not.toBe(url);
  });

  it('создаёт из палитры стандартный узел с bs:custom-type и шаблоном', () => {
    saveCustomTypes([TYPE]);
    const started: {
      businessObject: {
        name?: string;
        $attrs?: Record<string, string>;
        extensionElements?: unknown;
      };
    }[] = [];
    const provider = new CustomPaletteProvider(
      { registerProvider: () => undefined },
      { start: (_event, shape) => started.push(shape as (typeof started)[number]) },
      {
        createShape: ({ type }) => ({
          businessObject: { $attrs: { 'bs:source': type } },
        }),
      },
      { create: (type, attrs) => ({ $type: type, ...attrs }) },
    );

    const entry = provider.getPaletteEntries()['create-custom-approval'];
    expect(entry).toBeDefined();
    if (!entry) {
      throw new Error('custom palette entry not found');
    }
    expect(entry).toMatchObject({
      group: 'custom-свои-элементы',
      title: 'Согласование',
    });
    entry.action.click(new Event('click'), false);

    expect(started[0]?.businessObject).toMatchObject({
      name: 'Согласовать',
      $attrs: { 'bs:source': 'bpmn:UserTask', [CUSTOM_TYPE_ATTR]: 'approval' },
      extensionElements: {
        $type: 'bpmn:ExtensionElements',
        values: [
          {
            $type: 'camunda:Properties',
            values: [{ $type: 'camunda:Property', name: 'sla', value: '4h' }],
          },
        ],
      },
    });
  });
});
