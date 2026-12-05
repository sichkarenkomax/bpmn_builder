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

/**
 * XML-комментарии bpmn-js не хранит в модели, поэтому в CRDT они лежат
 * отдельным узлом-маркером: текст комментария — вложенный `Y.XmlText`.
 */
export const COMMENT_TAG = '__bs_comment__';

type YChild = Y.XmlElement | Y.XmlText;

interface DesiredChild {
  key: string;
  element?: Element;
  text?: string;
  comment?: string;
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
    } else if (child.nodeType === 8) {
      result.push({ key: COMMENT_TAG, comment: child.textContent ?? '' });
    }
  });
  return result;
}

function buildComment(text: string): Y.XmlElement {
  const node = new Y.XmlElement(COMMENT_TAG);
  node.insert(0, [new Y.XmlText(text)]);
  return node;
}

function buildDesired(child: DesiredChild): YChild {
  if (child.element) {
    return buildElement(child.element);
  }
  if (child.comment !== undefined) {
    return buildComment(child.comment);
  }
  return new Y.XmlText(child.text ?? '');
}

function buildElement(element: Element): Y.XmlElement {
  const node = new Y.XmlElement(element.nodeName);
  for (const attribute of Array.from(element.attributes)) {
    node.setAttribute(attribute.name, attribute.value);
  }
  const children = desiredChildren(element).map(buildDesired);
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

function isComment(node: YChild | undefined): node is Y.XmlElement {
  return node instanceof Y.XmlElement && node.nodeName === COMMENT_TAG;
}

function commentText(node: Y.XmlElement): string {
  return childrenOf(node)
    .map((child) => (child instanceof Y.XmlText ? child.toString() : ''))
    .join('');
}

interface CommentAnchor {
  text: string;
  anchor: string | null;
}

/** Запоминает комментарии и соседа, после которого их нужно вернуть. */
function commentAnchors(container: Y.XmlFragment | Y.XmlElement): CommentAnchor[] {
  const result: CommentAnchor[] = [];
  let anchor: string | null = null;
  for (const child of childrenOf(container)) {
    if (isComment(child)) {
      result.push({ text: commentText(child), anchor });
    } else {
      anchor = yChildKey(child);
    }
  }
  return result;
}

/**
 * Возвращает комментарии на место после минимального диффа.
 *
 * `saveXML()` bpmn-js не содержит комментариев, поэтому при обычной правке
 * их нет в `desired`; без этого шага первый же дифф удалил бы их из CRDT.
 */
function restoreComments(container: Y.XmlFragment | Y.XmlElement, anchors: CommentAnchor[]): void {
  if (anchors.length === 0) {
    return;
  }
  const existing = childrenOf(container);
  for (let index = existing.length - 1; index >= 0; index -= 1) {
    if (isComment(existing[index])) {
      container.delete(index, 1);
    }
  }

  const inserted = new Map<string | null, number>();
  for (const comment of anchors) {
    const after = inserted.get(comment.anchor) ?? 0;
    let position: number;
    if (comment.anchor !== null) {
      const index = childrenOf(container).findIndex((child) => yChildKey(child) === comment.anchor);
      // Если якорь исчез (удалён элемент), комментарий встаёт в начало.
      position = index >= 0 ? index + 1 + after : after;
    } else {
      position = after;
    }
    container.insert(position, [buildComment(comment.text)]);
    inserted.set(comment.anchor, after + 1);
  }
}

function removeComments(container: Y.XmlFragment | Y.XmlElement): void {
  const children = childrenOf(container);
  for (let index = children.length - 1; index >= 0; index -= 1) {
    if (isComment(children[index])) {
      container.delete(index, 1);
    }
  }
}

function syncChildren(container: Y.XmlFragment | Y.XmlElement, desired: DesiredChild[]): void {
  // Если в источнике есть комментарии, синхронизируем их как обычные узлы.
  const preserved = desired.some((child) => child.comment !== undefined)
    ? []
    : commentAnchors(container);
  // Комментарии не должны сдвигать индексы: убираем их на время диффа.
  if (preserved.length > 0) {
    removeComments(container);
  }
  for (let index = 0; index < desired.length; index += 1) {
    const want = desired[index];
    if (!want) {
      continue;
    }
    const current = childrenOf(container)[index];
    if (current && yChildKey(current) === want.key) {
      if (want.element && current instanceof Y.XmlElement) {
        updateElement(current, want.element);
      } else if (want.comment !== undefined) {
        if (!isComment(current) || commentText(current) !== want.comment) {
          replaceAt(container, index, buildComment(want.comment));
        }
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
    container.insert(index, [buildDesired(want)]);
  }
  if (container.length > desired.length) {
    container.delete(desired.length, container.length - desired.length);
  }
  restoreComments(container, preserved);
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
  if (node.nodeName === COMMENT_TAG) {
    return `<!--${commentText(node)}-->`;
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
