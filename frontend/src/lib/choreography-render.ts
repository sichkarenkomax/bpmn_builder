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

const BAND_FILL = '#f1f5f9';
const INITIATOR_FILL = '#ffffff';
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

  if (participants[0]) {
    drawBand(
      visual,
      0,
      width,
      band,
      participants[0],
      'top',
      participants[0].id === initiator ? INITIATOR_FILL : BAND_FILL,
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
      participants[1].id === initiator ? INITIATOR_FILL : BAND_FILL,
    );
  }

  const messages = readChoreographyMessages(carrier);
  if (kind === 'choreographyTask' && messages.length > 0 && width >= 120) {
    drawMessages(visual, width, band, messages);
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
): void {
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute(MARKER, side);
  rect.setAttribute('x', '0');
  rect.setAttribute('y', String(y));
  rect.setAttribute('width', String(width));
  rect.setAttribute('height', String(height));
  rect.setAttribute('fill', fill);
  rect.setAttribute('stroke', 'none');
  rect.style.pointerEvents = 'none';
  visual.appendChild(rect);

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
  text.setAttribute('fill', BAND_TEXT);
  text.setAttribute('xml:space', 'preserve');
  text.style.pointerEvents = 'none';
  text.textContent = truncate(participant.name, width);
  visual.appendChild(text);
}

function drawMessages(
  visual: SVGGElement,
  width: number,
  band: number,
  messages: ChoreographyMessage[],
): void {
  messages.forEach((message, index) => {
    const x = width - 10;
    const y = band + 14 + index * 15;

    const envelope = document.createElementNS(SVG_NS, 'rect');
    envelope.setAttribute(MARKER, 'message');
    envelope.setAttribute('x', String(x - 16));
    envelope.setAttribute('y', String(y - 9));
    envelope.setAttribute('width', '16');
    envelope.setAttribute('height', '11');
    envelope.setAttribute('fill', '#ffffff');
    envelope.setAttribute('stroke', BAND_TEXT);
    envelope.setAttribute('stroke-width', '0.8');
    envelope.style.pointerEvents = 'none';
    visual.appendChild(envelope);

    const flap = document.createElementNS(SVG_NS, 'path');
    flap.setAttribute(MARKER, 'message');
    flap.setAttribute('d', `M${x - 16},${y - 8} L${x - 8},${y - 3} L${x},${y - 8}`);
    flap.setAttribute('fill', 'none');
    flap.setAttribute('stroke', BAND_TEXT);
    flap.setAttribute('stroke-width', '0.8');
    flap.style.pointerEvents = 'none';
    visual.appendChild(flap);

    const label = document.createElementNS(SVG_NS, 'text');
    label.setAttribute(MARKER, 'message');
    label.setAttribute('x', String(x - 21));
    label.setAttribute('y', String(y + 2));
    label.setAttribute('text-anchor', 'end');
    label.setAttribute('font-size', '10');
    label.setAttribute('fill', BAND_TEXT);
    label.setAttribute('xml:space', 'preserve');
    label.style.pointerEvents = 'none';
    const prefix = message.kind === 'response' ? '↩ ' : '';
    label.textContent = `${prefix}${truncate(message.name || 'сообщение', width / 2)}`;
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
