import { describe, expect, it } from 'vitest';

import { MARKDOWN_FRAME_ATTR, renderAnnotationMarkdown } from './annotation-render';

const SVG_NS = 'http://www.w3.org/2000/svg';

function makeAnnotation(): { gfx: SVGGElement; bracket: SVGPathElement } {
  const gfx = document.createElementNS(SVG_NS, 'g') as SVGGElement;
  const visual = document.createElementNS(SVG_NS, 'g');
  visual.setAttribute('class', 'djs-visual');
  visual.append(document.createElementNS(SVG_NS, 'rect'), document.createElementNS(SVG_NS, 'path'));
  gfx.append(visual);
  return { gfx, bracket: visual.querySelector('path') as SVGPathElement };
}

const BOUNDS = { x: 10, y: 20, width: 200, height: 100 };

describe('renderAnnotationMarkdown', () => {
  it('рисует Markdown в сплошной скруглённой рамке вместо скобки комментария', () => {
    const { gfx, bracket } = makeAnnotation();

    renderAnnotationMarkdown(gfx, '**Важно**', BOUNDS);

    const frame = gfx.querySelector<SVGRectElement>(`[${MARKDOWN_FRAME_ATTR}]`);
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute('rx')).toBe('8');
    expect(frame?.getAttribute('width')).toBe('200');
    expect(frame?.getAttribute('height')).toBe('100');
    expect(bracket.style.display).toBe('none');
  });

  it('оставляет рамку заметки даже у пустой заметки', () => {
    const { gfx, bracket } = makeAnnotation();
    renderAnnotationMarkdown(gfx, 'Текст', BOUNDS);

    renderAnnotationMarkdown(gfx, '', BOUNDS);

    expect(gfx.querySelector(`[${MARKDOWN_FRAME_ATTR}]`)).not.toBeNull();
    expect(bracket.style.display).toBe('none');
  });

  it('без bounds возвращает штатный вид, чтобы не рисовать рамку поверх ничего', () => {
    const { gfx, bracket } = makeAnnotation();
    renderAnnotationMarkdown(gfx, 'Текст', BOUNDS);

    renderAnnotationMarkdown(gfx, 'Текст', undefined);

    expect(gfx.querySelector(`[${MARKDOWN_FRAME_ATTR}]`)).toBeNull();
    expect(bracket.style.display).toBe('');
  });
});
