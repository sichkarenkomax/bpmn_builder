// Рисует хореографическую задачу как полосы участников: bpmn-js показывает её
// обычной задачей, а сверху и снизу добавляются дорожки с именами участников.
// Всё рисуется в SVG внутри `.djs-visual`, поэтому попадает в SVG/PNG/PDF.

import {
  choreographyKind,
  readChoreographyParticipants,
  type ChoreographyParticipant,
} from './choreography';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MARKER = 'data-bs-choreo';

interface ShapeLike {
  businessObject?: unknown;
  width?: number;
  height?: number;
}

const BAND_FILL = '#f1f5f9';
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

  const participants = readChoreographyParticipants(
    element.businessObject as { $attrs?: Record<string, string> },
  );
  const band = Math.min(24, Math.max(18, Math.round(height / 4)));

  if (participants[0]) {
    drawBand(visual, 0, width, band, participants[0], 'top');
  }
  if (participants[1]) {
    drawBand(visual, height - band, width, band, participants[1], 'bottom');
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
): void {
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute(MARKER, side);
  rect.setAttribute('x', '0');
  rect.setAttribute('y', String(y));
  rect.setAttribute('width', String(width));
  rect.setAttribute('height', String(height));
  rect.setAttribute('fill', BAND_FILL);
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
