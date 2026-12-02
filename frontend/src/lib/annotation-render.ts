// Рисует Markdown-заметку прямо в SVG bpmn-js: строки и инлайн-стили становятся
// `<tspan>`, поэтому форматирование попадает и в экспорт SVG/PNG/PDF.
// HTML-оверлеи не используются: foreignObject ломает PDF и PNG.

import { layoutAnnotationMarkdown, type AnnotationLine } from './annotation-markdown';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MARKDOWN_TEXT_ATTR = 'data-bs-markdown';
export const MARKDOWN_FRAME_ATTR = 'data-bs-markdown-frame';

export interface AnnotationRenderStyle {
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
}

/** Прячет штатный текст и рисует форматированный Markdown поверх заметки. */
export function renderAnnotationMarkdown(
  gfx: SVGGElement | undefined,
  markdown: string,
  bounds: { x: number; y: number; width: number; height: number } | undefined,
  style: AnnotationRenderStyle = {},
): void {
  const visual = gfx?.querySelector<SVGGElement>('.djs-visual');
  if (!visual) {
    return;
  }

  const previousFrame = visual.querySelector<SVGRectElement>(`[${MARKDOWN_FRAME_ATTR}]`);
  const frameFill = previousFrame?.style.fill || previousFrame?.getAttribute('fill') || '#f8fafc';
  const frameStroke =
    previousFrame?.style.stroke || previousFrame?.getAttribute('stroke') || '#000000';
  const defaults = [...visual.children].filter(
    (node) => !node.hasAttribute(MARKDOWN_TEXT_ATTR) && !node.hasAttribute(MARKDOWN_FRAME_ATTR),
  );
  visual
    .querySelectorAll<SVGElement>(`[${MARKDOWN_TEXT_ATTR}], [${MARKDOWN_FRAME_ATTR}]`)
    .forEach((node) => node.remove());

  if (!bounds) {
    for (const node of defaults) {
      (node as SVGElement).style.display = '';
    }
    return;
  }

  for (const node of defaults) {
    (node as SVGElement).style.display = 'none';
  }

  // Заметка — самостоятельный блок, а не комментарий нотации: вместо
  // раскрытой скобки bpmn-js рисуем сплошную скруглённую рамку. Рамка видна и у
  // пустой заметки, иначе только что добавленная заметка снова выглядит как
  // комментарий.
  const frame = document.createElementNS(SVG_NS, 'rect');
  frame.setAttribute(MARKDOWN_FRAME_ATTR, 'true');
  frame.setAttribute('x', '0');
  frame.setAttribute('y', '0');
  frame.setAttribute('width', String(bounds.width));
  frame.setAttribute('height', String(bounds.height));
  frame.setAttribute('rx', '8');
  frame.setAttribute('ry', '8');
  frame.setAttribute('fill', frameFill);
  frame.setAttribute('stroke', frameStroke);
  frame.setAttribute('stroke-width', '1');
  frame.style.pointerEvents = 'none';
  visual.insertBefore(frame, visual.firstChild);

  const fontSize = style.fontSize && style.fontSize > 0 ? style.fontSize : 11;
  const lineHeight = Math.round(fontSize * 1.35 * 100) / 100;
  const innerWidth = Math.max(24, bounds.width - 16);
  const lines = markdown.trim() ? layoutAnnotationMarkdown(markdown, innerWidth, fontSize) : [];
  if (lines.length === 0) {
    return;
  }
  const text = document.createElementNS(SVG_NS, 'text');
  text.setAttribute(MARKDOWN_TEXT_ATTR, 'true');
  // `.djs-visual` уже сдвинут в координаты элемента, поэтому текст задаётся
  // в локальных координатах. Абсолютные bounds.x/y дали бы двойной сдвиг.
  text.setAttribute('x', '8');
  text.setAttribute('y', String(8 + fontSize));
  text.setAttribute('font-size', String(fontSize));
  text.setAttribute('font-family', style.fontFamily || 'Arial, sans-serif');
  text.setAttribute('xml:space', 'preserve');
  text.style.pointerEvents = 'none';
  if (style.color) {
    text.setAttribute('fill', style.color);
  }
  if (style.bold) {
    text.setAttribute('font-weight', 'bold');
  }
  if (style.italic) {
    text.setAttribute('font-style', 'italic');
  }

  lines.forEach((line, index) => {
    const tspan = document.createElementNS(SVG_NS, 'tspan');
    tspan.setAttribute('x', '8');
    tspan.setAttribute('dy', index === 0 ? '0' : String(lineHeight));
    tspan.setAttribute('xml:space', 'preserve');
    appendRuns(tspan, line);
    text.appendChild(tspan);
  });

  visual.appendChild(text);
}

function appendRuns(tspan: SVGTSpanElement, line: AnnotationLine): void {
  for (const run of line.runs) {
    if (run.text === '') {
      continue;
    }
    const node = document.createElementNS(SVG_NS, 'tspan');
    node.textContent = run.text;
    if (line.heading || run.bold) {
      // Именно `bold`, а не 700: svglib иначе не находит DejaVu Sans-Bold
      // и рисует кириллицу квадратами.
      node.setAttribute('font-weight', 'bold');
    }
    if (run.italic) {
      node.setAttribute('font-style', 'italic');
    }
    if (run.code) {
      node.setAttribute('font-family', "'Courier New', monospace");
    }
    if (run.link) {
      node.setAttribute('text-decoration', 'underline');
      node.setAttribute('fill', '#1d4ed8');
    }
    tspan.appendChild(node);
  }
}
