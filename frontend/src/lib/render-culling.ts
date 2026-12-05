/** 6.2: простая видимость элементов для виртуализации больших схем. */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function intersects(box: Box, view: ViewBox, padding = 0): boolean {
  return !(
    box.x + box.width < view.x - padding ||
    box.x > view.x + view.width + padding ||
    box.y + box.height < view.y - padding ||
    box.y > view.y + view.height + padding
  );
}

export function boxOf(element: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  waypoints?: unknown[];
}): Box | null {
  const points = Array.isArray(element.waypoints)
    ? element.waypoints.filter(
        (point): point is { x: number; y: number } =>
          typeof point === 'object' &&
          point !== null &&
          typeof (point as { x?: unknown }).x === 'number' &&
          typeof (point as { y?: unknown }).y === 'number',
      )
    : [];
  if (points.length > 0) {
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  if (
    typeof element.x !== 'number' ||
    typeof element.y !== 'number' ||
    typeof element.width !== 'number' ||
    typeof element.height !== 'number'
  ) {
    return null;
  }
  return { x: element.x, y: element.y, width: element.width, height: element.height };
}
