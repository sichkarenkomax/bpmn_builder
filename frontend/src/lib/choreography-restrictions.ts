// Хореография — отдельный класс элементов: у неё нет смены типа на задачу
// процесса. Меню ПКМ и палитра типов уже отфильтрованы в редакторе, но
// context pad bpmn-js показывает свою кнопку «заменить» — убираем её здесь.

import { choreographyKind } from './choreography';

interface ContextPadLike {
  registerProvider: (provider: ChoreographyRestrictionsProvider) => void;
}

interface ContextPadEntries {
  [key: string]: unknown;
}

export class ChoreographyRestrictionsProvider {
  static $inject = ['contextPad'];

  constructor(contextPad: ContextPadLike) {
    contextPad.registerProvider(this);
  }

  getContextPadEntries(element: {
    businessObject?: { $attrs?: Record<string, string> };
  }): (entries: ContextPadEntries) => ContextPadEntries {
    return (entries) => {
      if (choreographyKind(element.businessObject)) {
        delete entries['replace'];
      }
      return entries;
    };
  }
}

export const choreographyRestrictionsModule = {
  __init__: ['choreographyRestrictions'],
  choreographyRestrictions: ['type', ChoreographyRestrictionsProvider],
};
