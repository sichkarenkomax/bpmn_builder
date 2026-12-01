// Рисует хореографическую задачу как полосы участников: bpmn-js показывает её
// обычной задачей, а сверху и снизу добавляются дорожки с именами участников.
// Всё рисуется в SVG внутри `.djs-visual`, поэтому попадает в SVG/PNG/PDF.

import {
  CHOREO_INITIATOR_ATTR,
  choreographyKind,
  readChoreographyMessages,
  readChoreographyParticipants,
  type ChoreographyParticipant,
  type ChoreographyMessage,
} from './choreography';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MARKER = 'data-bs-choreo';

interface ShapeLike {
  businessObject?: unknown;
  width?: number;
  height?: number;
}

const RECEIVER_FILL = '#dbe3ec';
const INITIATOR_FILL = '#ffffff';
const INITIATOR_MARK = '#475569';
const BAND_LINE = '#94a3b8';
const BAND_TEXT = '#334155';

export function renderChoreographyShape(gfx: SVGGElement | undefined, element: ShapeLike): void {
  const visual = gfx?.querySelector<SVGGElement>('.djs-visual');
  if (!visual) {
    return;
  }
  visual.querySelectorAll(`[${MARKER}]`).forEach((node) => node.remove());

  const kind = choreographyKind(element.businessObject as { $attrs?: Record<string, string> });
  if (!kind) {
    return;
  }
  const width = element.width ?? 0;
  const height = element.height ?? 0;
  if (width < 40 || height < 30) {
    return;
  }

  const carrier = element.businessObject as { $attrs?: Record<string, string> };
  const participants = readChoreographyParticipants(carrier);
  const initiator = carrier.$attrs?.[CHOREO_INITIATOR_ATTR] ?? participants[0]?.id ?? '';
  const band = Math.min(24, Math.max(18, Math.round(height / 4)));

  const initiatorSide: 'top' | 'bottom' = participants[1]?.id === initiator ? 'bottom' : 'top';

  if (participants[0]) {
    drawBand(
      visual,
      0,
      width,
      band,
      participants[0],
      'top',
      participants[0].id === initiator ? INITIATOR_FILL : RECEIVER_FILL,
      participants[0].id === initiator,
    );
  }
  if (participants[1]) {
    drawBand(
      visual,
      height - band,
      width,
      band,
      participants[1],
      'bottom',
      participants[1].id === initiator ? INITIATOR_FILL : RECEIVER_FILL,
      participants[1].id === initiator,
    );
  }

  const messages = readChoreographyMessages(carrier);
  if (kind === 'choreographyTask' && messages.length > 0 && width >= 120) {
    drawMessages(visual, height, messages, initiatorSide);
  }

  if (kind === 'subChoreography') {
    drawCollapsedMarker(visual, width, height);
  }
}

/** Message flow в хореографии — пунктир, даже если это обычная связь модели. */
export function styleChoreographyConnection(
  gfx: SVGGElement | undefined,
  carrier: { $attrs?: Record<string, string> } | undefined,
): void {
  if (carrier?.$attrs?.['bs:choreo'] !== 'messageFlow') {
    return;
  }
  const visual = gfx?.querySelector<SVGGElement>('.djs-visual');
  const path = visual?.querySelector('path');
  path?.setAttribute('stroke-dasharray', '6 4');
}

function drawBand(
  visual: SVGGElement,
  y: number,
  width: number,
  height: number,
  participant: ChoreographyParticipant,
  side: 'top' | 'bottom',
  fill: string,
  isInitiator: boolean,
): void {
  // Скруглённые внешние углы повторяют контур задачи bpmn-js: обычный rect
  // срезал бы скругления и делал фигуру визуально квадратной.
  const radius = 10;
  const pathData =
    side === 'top'
      ? `M0,${y + height} V${y + radius} Q0,${y} ${radius},${y} H${
          width - radius
        } Q${width},${y} ${width},${y + radius} V${y + height} Z`
      : `M0,${y} H${width} V${y + height - radius} Q${width},${y + height} ${
          width - radius
        },${y + height} H${radius} Q0,${y + height} 0,${y + height - radius} Z`;
  const fillPath = document.createElementNS(SVG_NS, 'path');
  fillPath.setAttribute(MARKER, side);
  fillPath.setAttribute('data-bs-band-fill', side);
  fillPath.setAttribute('d', pathData);
  fillPath.setAttribute('fill', fill);
  fillPath.setAttribute('stroke', 'none');
  fillPath.style.pointerEvents = 'none';
  visual.appendChild(fillPath);

  const line = document.createElementNS(SVG_NS, 'path');
  line.setAttribute(MARKER, side);
  line.setAttribute('d', `M0,${side === 'top' ? y + height : y} H${width}`);
  line.setAttribute('stroke', BAND_LINE);
  line.setAttribute('stroke-width', '1');
  line.setAttribute('fill', 'none');
  line.style.pointerEvents = 'none';
  visual.appendChild(line);

  const text = document.createElementNS(SVG_NS, 'text');
  text.setAttribute(MARKER, side);
  text.setAttribute('x', '8');
  text.setAttribute('y', String(y + height / 2 + 4));
  text.setAttribute('font-size', '11');
  text.setAttribute('font-weight', isInitiator ? '600' : '400');
  text.setAttribute('fill', BAND_TEXT);
  text.setAttribute('xml:space', 'preserve');
  text.style.pointerEvents = 'none';
  const showBadge = isInitiator && width >= 150;
  text.textContent = `${isInitiator ? '▶ ' : ''}${truncate(
    participant.name,
    isInitiator ? width - (showBadge ? 78 : 24) : width,
  )}`;
  visual.appendChild(text);

  if (showBadge) {
    const badge = document.createElementNS(SVG_NS, 'text');
    badge.setAttribute(MARKER, 'initiator-badge');
    badge.setAttribute('x', String(width - 8));
    badge.setAttribute('y', String(y + height / 2 + 3));
    badge.setAttribute('text-anchor', 'end');
    badge.setAttribute('font-size', '8.5');
    badge.setAttribute('letter-spacing', '0.3');
    badge.setAttribute('fill', INITIATOR_MARK);
    badge.style.pointerEvents = 'none';
    badge.textContent = 'инициатор';
    visual.appendChild(badge);
  }

  // Прозрачная зона для двойного клика: переименование участника прямо на схеме.
  const hit = document.createElementNS(SVG_NS, 'rect');
  hit.setAttribute(MARKER, 'band-hit');
  hit.setAttribute('data-bs-participant-id', participant.id);
  hit.setAttribute('x', '0');
  hit.setAttribute('y', String(y));
  hit.setAttribute('width', String(width));
  hit.setAttribute('height', String(height));
  hit.setAttribute('fill', 'transparent');
  hit.style.pointerEvents = 'all';
  hit.style.cursor = 'pointer';
  visual.appendChild(hit);
}

function drawMessages(
  visual: SVGGElement,
  height: number,
  messages: ChoreographyMessage[],
  initiatorSide: 'top' | 'bottom',
): void {
  const envelopeWidth = 22;
  const envelopeHeight = 15;

  messages.forEach((message) => {
    const side =
      message.kind === 'initiating' ? initiatorSide : initiatorSide === 'top' ? 'bottom' : 'top';
    const x = 12;
    const y = side === 'top' ? -envelopeHeight - 9 : height + 9;
    const bandEdge = side === 'top' ? 0 : height;
    const anchor = side === 'top' ? y + envelopeHeight : y;

    // Пунктирная ассоциация от дорожки участника к конверту, как в BPMN.
    const link = document.createElementNS(SVG_NS, 'path');
    link.setAttribute(MARKER, `message-link-${message.kind}`);
    link.setAttribute(
      'd',
      `M${x + envelopeWidth / 2},${bandEdge} L${x + envelopeWidth / 2},${anchor}`,
    );
    link.setAttribute('stroke', BAND_TEXT);
    link.setAttribute('stroke-width', '0.9');
    link.setAttribute('stroke-dasharray', '2 3');
    link.setAttribute('fill', 'none');
    link.style.pointerEvents = 'none';
    visual.appendChild(link);

    const envelope = document.createElementNS(SVG_NS, 'rect');
    envelope.setAttribute(MARKER, 'message');
    envelope.setAttribute('data-bs-message-kind', message.kind);
    envelope.setAttribute('x', String(x));
    envelope.setAttribute('y', String(y));
    envelope.setAttribute('width', String(envelopeWidth));
    envelope.setAttribute('height', String(envelopeHeight));
    envelope.setAttribute('fill', '#ffffff');
    envelope.setAttribute('stroke', BAND_TEXT);
    envelope.setAttribute('stroke-width', '0.9');
    envelope.style.pointerEvents = 'none';
    visual.appendChild(envelope);

    const flap = document.createElementNS(SVG_NS, 'path');
    flap.setAttribute(MARKER, 'message');
    flap.setAttribute(
      'd',
      `M${x},${y + 1} L${x + envelopeWidth / 2},${y + envelopeHeight - 4} L${x + envelopeWidth},${y + 1}`,
    );
    flap.setAttribute('fill', 'none');
    flap.setAttribute('stroke', BAND_TEXT);
    flap.setAttribute('stroke-width', '0.9');
    flap.style.pointerEvents = 'none';
    visual.appendChild(flap);

    const label = document.createElementNS(SVG_NS, 'text');
    label.setAttribute(MARKER, 'message');
    label.setAttribute('data-bs-message-kind', message.kind);
    label.setAttribute('x', String(x + envelopeWidth + 7));
    label.setAttribute('y', String(y + 11));
    label.setAttribute('font-size', '10');
    label.setAttribute('fill', BAND_TEXT);
    label.setAttribute('xml:space', 'preserve');
    label.style.pointerEvents = 'none';
    const prefix = message.kind === 'response' ? '↩ ' : '';
    label.textContent = message.name ? `${prefix}${truncate(message.name, 210)}` : '';
    visual.appendChild(label);
  });
}

function drawCollapsedMarker(visual: SVGGElement, width: number, height: number): void {
  const size = 12;
  const x = width - size - 5;
  const y = height / 2 - size / 2;
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute(MARKER, 'marker');
  rect.setAttribute('x', String(x));
  rect.setAttribute('y', String(y));
  rect.setAttribute('width', String(size));
  rect.setAttribute('height', String(size));
  rect.setAttribute('fill', '#ffffff');
  rect.setAttribute('stroke', BAND_LINE);
  rect.style.pointerEvents = 'none';
  visual.appendChild(rect);

  const text = document.createElementNS(SVG_NS, 'text');
  text.setAttribute(MARKER, 'marker');
  text.setAttribute('x', String(x + size / 2));
  text.setAttribute('y', String(y + size - 3));
  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('font-size', '11');
  text.setAttribute('fill', BAND_TEXT);
  text.style.pointerEvents = 'none';
  text.textContent = '+';
  visual.appendChild(text);
}

function truncate(value: string, width: number): string {
  const maxChars = Math.max(4, Math.floor((width - 16) / 6.4));
  return value.length > maxChars ? `${value.slice(0, maxChars - 1)}…` : value;
}
