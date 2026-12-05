/**
 * Вписывание схемы в контейнер с увеличением.
 *
 * `canvas.zoom('fit-viewport')` в diagram-js намеренно не увеличивает масштаб
 * больше 1 (`Math.min(1, …)`), поэтому маленькая схема остаётся крошечной в
 * большом окне. Здесь считаем масштаб сами: диаграмма занимает контейнер с
 * небольшими полями, пропорции сохраняются, содержимое центрируется.
 */

export interface DiagramBox {
  inner: { x: number; y: number; width: number; height: number };
  outer: { width: number; height: number };
}

export interface ZoomableCanvas {
  resized: () => void;
  viewbox: {
    (): DiagramBox;
    (box: { x: number; y: number; width: number; height: number }): unknown;
  };
}

export function fitDiagramIntoViewport(canvas: ZoomableCanvas, margin = 0.06): void {
  canvas.resized();
  const { inner, outer } = canvas.viewbox();
  if (!inner.width || !inner.height || !outer.width || !outer.height) {
    return;
  }
  const width = inner.width * (1 + margin * 2);
  const height = inner.height * (1 + margin * 2);
  const outerAspect = outer.width / outer.height;
  const aspect = width / height;
  const target =
    aspect < outerAspect
      ? { width: height * outerAspect, height }
      : { width, height: width / outerAspect };
  canvas.viewbox({
    x: inner.x + inner.width / 2 - target.width / 2,
    y: inner.y + inner.height / 2 - target.height / 2,
    width: target.width,
    height: target.height,
  });
}
