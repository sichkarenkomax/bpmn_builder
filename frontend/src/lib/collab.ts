/**
 * Совместное редактирование диаграммы (4.4).
 *
 * Документ Yjs хранит BPMN XML деревом `Y.XmlFragment`: правки двух людей в
 * разных элементах сливаются, а изменения, сделанные без сети, досылаются
 * после переподключения. Локальный холст bpmn-js остаётся источником для
 * собственных правок: после каждой команды дерево обновляется минимальным
 * диффом, поэтому чужие изменения не перезаписываются целиком.
 *
 * Текст подписи хранится одним `Y.XmlText` и при одновременной правке
 * разрешается по принципу «последняя запись побеждает» — для подписей это
 * предсказуемее посимвольного смешивания.
 */

import * as Y from 'yjs';

import { API_BASE } from './api';

export const COLLAB_FRAGMENT = 'bpmn';
export const COLLAB_ROOM = 'main';
export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';

type YChild = Y.XmlElement | Y.XmlText;

interface DesiredChild {
  key: string;
  element?: Element;
  text?: string;
}

function parseXml(xml: string): Document | null {
  if (typeof DOMParser === 'undefined') {
    return null;
  }
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0 || !doc.documentElement) {
    return null;
  }
  return doc;
}

function childKey(node: Element): string {
  const id = node.getAttribute('id');
  return id ? `${node.nodeName}#${id}` : node.nodeName;
}

function yChildKey(child: YChild): string {
  if (child instanceof Y.XmlElement) {
    const id = child.getAttribute('id');
    return id ? `${child.nodeName}#${id}` : child.nodeName;
  }
  return '#text';
}

function desiredChildren(node: Node): DesiredChild[] {
  const result: DesiredChild[] = [];
  node.childNodes.forEach((child) => {
    if (child.nodeType === 1) {
      result.push({ key: childKey(child as Element), element: child as Element });
    } else if (child.nodeType === 3) {
      const text = child.textContent ?? '';
      // Отступы форматирования не часть модели: не раздуваем ими CRDT.
      if (text.trim()) {
        result.push({ key: '#text', text });
      }
    }
  });
  return result;
}

function buildElement(element: Element): Y.XmlElement {
  const node = new Y.XmlElement(element.nodeName);
  for (const attribute of Array.from(element.attributes)) {
    node.setAttribute(attribute.name, attribute.value);
  }
  const children = desiredChildren(element).map((child) =>
    child.element ? buildElement(child.element) : new Y.XmlText(child.text ?? ''),
  );
  if (children.length > 0) {
    node.insert(0, children);
  }
  return node;
}

function replaceAt(container: Y.XmlFragment | Y.XmlElement, index: number, child: YChild): void {
  container.delete(index, 1);
  container.insert(index, [child]);
}

function updateElement(node: Y.XmlElement, element: Element): void {
  const attributes = node.getAttributes();
  for (const name of Object.keys(attributes)) {
    if (!element.hasAttribute(name)) {
      node.removeAttribute(name);
    }
  }
  for (const attribute of Array.from(element.attributes)) {
    if (attributes[attribute.name] !== attribute.value) {
      node.setAttribute(attribute.name, attribute.value);
    }
  }
  syncChildren(node, desiredChildren(element));
}

function childrenOf(container: Y.XmlFragment | Y.XmlElement): YChild[] {
  return container.toArray() as YChild[];
}

function syncChildren(container: Y.XmlFragment | Y.XmlElement, desired: DesiredChild[]): void {
  for (let index = 0; index < desired.length; index += 1) {
    const want = desired[index];
    if (!want) {
      continue;
    }
    const current = childrenOf(container)[index];
    if (current && yChildKey(current) === want.key) {
      if (want.element && current instanceof Y.XmlElement) {
        updateElement(current, want.element);
      } else if (want.text !== undefined) {
        if (!(current instanceof Y.XmlText) || current.toString() !== want.text) {
          replaceAt(container, index, new Y.XmlText(want.text));
        }
      }
      continue;
    }

    // Порядок узлов мог поменяться: ищем тот же узел дальше и переносим его
    // на место, пересобрав из локального DOM (содержимое важнее идентичности).
    let found = -1;
    const siblings = childrenOf(container);
    for (let probe = index + 1; probe < siblings.length; probe += 1) {
      const sibling = siblings[probe];
      if (sibling && yChildKey(sibling) === want.key) {
        found = probe;
        break;
      }
    }
    if (found >= 0) {
      container.delete(found, 1);
    }
    container.insert(index, [
      want.element ? buildElement(want.element) : new Y.XmlText(want.text ?? ''),
    ]);
  }
  if (container.length > desired.length) {
    container.delete(desired.length, container.length - desired.length);
  }
}

/**
 * Семантическое равенство XML: форматирование, порядок атрибутов и
 * самозакрывающиеся теги не считаются правкой. Сервер сериализует BPMN
 * из CRDT иначе, чем bpmn-js, поэтому строкового сравнения недостаточно:
 * лишний реимпорт закрывает открытое меню и сбрасывает выделение.
 */
export function xmlEquivalent(left: string, right: string): boolean {
  const first = parseXml(left)?.documentElement;
  const second = parseXml(right)?.documentElement;
  if (!first || !second) {
    return false;
  }

  const same = (a: Element, b: Element): boolean => {
    if (a.nodeName !== b.nodeName || a.attributes.length !== b.attributes.length) {
      return false;
    }
    for (const attribute of Array.from(a.attributes)) {
      if (b.getAttribute(attribute.name) !== attribute.value) {
        return false;
      }
    }
    const children = (node: Element) =>
      Array.from(node.childNodes).filter(
        (child) =>
          child.nodeType === 1 || (child.nodeType === 3 && (child.textContent ?? '').trim()),
      );
    const aChildren = children(a);
    const bChildren = children(b);
    if (aChildren.length !== bChildren.length) {
      return false;
    }
    return aChildren.every((child, index) => {
      const other = bChildren[index];
      if (!other || child.nodeType !== other.nodeType) {
        return false;
      }
      if (child.nodeType === 3) {
        return child.textContent === other.textContent;
      }
      return same(child as Element, other as Element);
    });
  };

  return same(first, second);
}

/** Заполняет пустой общий документ текущей схемой (первый вошедший редактор). */
export function seedFragment(fragment: Y.XmlFragment, xml: string): boolean {
  const parsed = parseXml(xml);
  if (!parsed?.documentElement) {
    return false;
  }
  const node = buildElement(parsed.documentElement);
  fragment.delete(0, fragment.length);
  fragment.insert(0, [node]);
  return true;
}

/** Обновляет общий документ локальным XML, не трогая совпадающие узлы. */
export function syncFragment(fragment: Y.XmlFragment, xml: string): boolean {
  const parsed = parseXml(xml);
  if (!parsed?.documentElement) {
    return false;
  }
  syncChildren(fragment, [
    { key: childKey(parsed.documentElement), element: parsed.documentElement },
  ]);
  return true;
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;');
}

function render(node: YChild): string {
  if (node instanceof Y.XmlText) {
    return escapeText(node.toString());
  }
  const attributes = Object.entries(node.getAttributes())
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
    .join('');
  if (node.length === 0) {
    return `<${node.nodeName}${attributes}/>`;
  }
  const inner = childrenOf(node).map(render).join('');
  return `<${node.nodeName}${attributes}>${inner}</${node.nodeName}>`;
}

/** Собирает BPMN XML из общего документа; пустой документ — `null`. */
export function fragmentToXml(fragment: Y.XmlFragment): string | null {
  const children = childrenOf(fragment).filter(
    (child): child is Y.XmlElement => child instanceof Y.XmlElement,
  );
  if (children.length === 0) {
    return null;
  }
  return XML_DECLARATION + children.map(render).join('');
}

/**
 * Базовый адрес WebSocket совместного редактирования.
 *
 * Токен передаётся параметром провайдера (`?token=`), а не здесь: y-websocket
 * сам дописывает к адресу имя комнаты и query-строку.
 */
export function collabSocketUrl(
  diagramId: string,
  base: string = API_BASE,
  location: { protocol: string; host: string } = window.location,
): string {
  const origin = base.startsWith('http') ? new URL(base) : null;
  const secure = origin ? origin.protocol === 'https:' : location.protocol === 'https:';
  const protocol = secure ? 'wss:' : 'ws:';
  const prefix = origin ? origin.pathname.replace(/\/$/, '') : base.replace(/\/$/, '');
  const host = origin ? origin.host : location.host;
  return `${protocol}//${host}${prefix}/diagrams/${diagramId}/collab`;
}
